const {syncBrief}=require('./xhs-brief');
const invitationTemplate=require('../../public/templates/xiaohongshu/invitation');
const {impact}=require('../../public/templates/xiaohongshu/plan-impact');
const {randomUUID}=require('node:crypto');
const {parse}=require('./xhs-prompts');
const {toMarkdown,fromMarkdown}=require('./ip-profile');
const {searchHot}=require('./xhs-hot');
const {reviewFingerprint,currentReview,reviewIssues,publicationMetrics,normalizeReview}=require('./xhs-review');
const {splitDraft}=require('./xhs-pages');
const originals=require('./xhs-originals');
const visualStyle=require('../../public/templates/xiaohongshu/styles');
const buildImageRequest=require('./xhs-image-request');
const visualExamples=require('./xhs-visual-examples.json');
const fail=message=>Object.assign(new Error(message),{status:400});
function createXhs({db,tools,billing,publisher,browserPublisher,memoryAdvisor}){
 db.exec('CREATE TABLE IF NOT EXISTS xhs_records(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,kind TEXT NOT NULL,payload TEXT NOT NULL)');
 const operations=require('../admin-operations');
 operations.backfill(db,'xhs_records','xiaohongshu');
 const active=new Set();
 const publishing=new Map(), accountQueue=new Map();
 const save=(r,settingsChange=false)=>{if(!settingsChange&&active.has(r.id)){const existing=db.prepare('SELECT payload FROM xhs_records WHERE id=?').get(r.id);if(existing){const saved=JSON.parse(existing.payload);if(saved.posterFont)r.posterFont=saved.posterFont;}}if(r.kind==='task')syncBrief(r);r.updatedAt=new Date().toISOString();db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(r.id,r.userId,r.kind,JSON.stringify(r));if(['task','profile'].includes(r.kind))operations.observe(db,r,'xiaohongshu');return r;};
 const record=(u,id,kind)=>{const row=db.prepare('SELECT payload FROM xhs_records WHERE id=? AND user_id=?').get(id,u);if(!row)throw fail('记录不存在');const r=JSON.parse(row.payload);if(kind&&r.kind!==kind)throw fail('记录类型不匹配');return r;};
 const owned=(u,id,kind)=>{const r=record(u,id,kind);if(r.deletedAt)throw fail('记录不存在');if(r.creationMode==='poster'&&!['photo','invitation'].includes(r.posterLayout))r.posterLayout='photo';return normalizeReview(r);};
 const cleanup=r=>{for(const image of [...(r.originalPhotos||[]),...Object.values(r.images||{}),...(r.imageHistory||[]).map(x=>x.image),...Object.values(r.publishPages||{}),...Object.values(r.posterAssets||{})]){try{require('node:fs').rmSync(tools.assetPath(image),{force:true});}catch{}}};
 const purgeExpired=u=>{const cutoff=Date.now()-30*24*60*60*1000;for(const row of db.prepare('SELECT payload FROM xhs_records WHERE user_id=? AND kind=?').all(u,'task')){const r=JSON.parse(row.payload);if(r.deletedAt&&Date.parse(r.deletedAt)<cutoff){cleanup(r);db.prepare('DELETE FROM xhs_records WHERE id=? AND user_id=?').run(r.id,u);}}};
 const list=(u,kind,trashed=false)=>{if(kind==='task')purgeExpired(u);return db.prepare('SELECT payload FROM xhs_records WHERE user_id=? AND kind=? ORDER BY rowid DESC').all(u,kind).map(r=>JSON.parse(r.payload)).filter(r=>Boolean(r.deletedAt)===trashed);};
 const check=user=>{if(user.isGuest)throw fail('请登录正式账户后创建 IP 档案和小红书任务');};
 const bounded=(v,n,label)=>{if(typeof v!=='string'||!v.trim()||v.length>n)throw fail(label+'不能为空或过长');return v.trim();};
 for(const row of db.prepare('SELECT payload FROM xhs_records').all()){
  const r=JSON.parse(row.payload);if(['running','queued'].includes(r.publishAttempt?.status)){r.publishAttempt.status='unknown';for(const e of r.events||[])if(e.status==='running'){e.status='interrupted';e.error='服务重启，发布结果待确认，请先检查小红书';}save(r);}if(r.status==='running'){for(const e of r.events)if(e.status==='running')e.status='interrupted';r.status='failed';r.error='服务已重启，已完成结果保留，可重试未完成步骤';save(r);}
 }
 async function paid(user,r,cost,label,work){
  if(r.kind==='task'&&r.spent+cost>r.budget)throw fail('任务预算不足，请增加预算后继续');
  const feature=label.includes('审核发布专员')?'xhs_publisher':label.includes('笔记文案师')?'xhs_writer':label.includes('配图专家')?'xhs_designer':label.includes('数据分析师')?'xhs_analyst':label.includes('IP 孵化教练')?'xhs_coach':'agent_xhs';
  const reservation=billing.reserveCredits(user.id,cost,feature);
  const event={label,status:'running',at:new Date().toISOString(),cost,reservation,activity:[{message:'开始执行工具 · '+label,at:new Date().toISOString()}],knowledgeSources:[]};r.events.push(event);save(r);
  try{const execute=()=>tools.withProgress?tools.withProgress(message=>{event.activity.push({message,at:new Date().toISOString()});save(r);},work):work();const withKnowledge=()=>tools.withKnowledge?tools.withKnowledge(sources=>{event.knowledgeSources=sources;save(r);},execute):execute();const out=await tools.withUser(user,withKnowledge);event.activity.push({message:'工具执行完成 · '+label,at:new Date().toISOString()});billing.settleCredits(reservation,true);r.spent+=cost;event.status='done';event.completedAt=new Date().toISOString();event.durationMs=Date.parse(event.completedAt)-Date.parse(event.at);event.result=/生图$/.test(label)?{message:'本页图片已生成，请在交付预览中查看。'}:structuredClone(out);save(r);return out;}
  catch(e){event.activity.push({message:'工具执行失败 · '+label,at:new Date().toISOString()});billing.settleCredits(reservation,false);event.status='failed';event.completedAt=new Date().toISOString();event.durationMs=Date.parse(event.completedAt)-Date.parse(event.at);event.error=e.message;save(r);throw e;}
 }
 function run(user,r,work){
  if(active.has(r.id)||r.status==='running')throw fail('当前操作尚未完成');
  active.add(r.id);r.status='running';r.error='';delete r.errorCode;save(r);
  void Promise.resolve().then(work).catch(e=>{r.status=e.code==='XHS_PAGE_CAPACITY'?'awaiting_capacity':'failed';r.error=e.message;r.errorCode=e.code||'';}).finally(()=>{active.delete(r.id);save(r);});
  return owned(user.id,r.id);
 }
 const text=(role,input)=>tools.text(role,{...input,knowledgeIds:null});
 function setCreationType(r,type){
  if(type==='poster'){
   r.creationMode='poster';r.posterLayout=r.posterLayout||(r.intake?.scene==='invitation'?'invitation':'photo');r.posterFont=r.posterFont||(r.posterLayout==='invitation'?'wenkai':'system');
   r.productionType='mixed';r.imageTextMode='full';r.materialSource='none';r.useHot=false;
  }else if(r.creationMode==='poster'){
   r.creationMode='idea';delete r.posterLayout;r.productionType=null;r.imageTextMode=null;r.materialSource=null;
  }
 }
 const wantsExternal=(value)=>/(联网|网上|网络|外部|网页|搜索|查找|查一查|参考案例|参考资料|行业趋势)/.test(String(value||''));
 async function pageTitles(user,r,imagePages){
  return paid(user,r,1,'笔记文案师 · 按固定分页生成页标题',async()=>{
   const out=parse('xhs_page_titles',await text('xhs_page_titles',{imagePages:imagePages.map((p,index)=>({index,body:p.body})),brief:r.brief}),{imagePages});
   return imagePages.map((p,i)=>({heading:out.titles.find(x=>x.index===i).heading,body:p.body}));
  });
 }
 async function reference(user,r,expert,field,query,label,needed=wantsExternal(r.brief)){
  if(r[field]||r[field+'Attempted']||!needed||!tools.skillEnabled?.(user.id,expert,`${expert}--tavily`))return;
  r[field+'Attempted']=true;save(r);
  try{r[field]=await paid(user,r,1,label,()=>tools.search(query));}
  catch(error){r[field+'Warning']=error.message;}
  save(r);
 }
 async function professionalResearch(user,r,{feedback='',expert='xhs_writer',forcedQuery=''}={}){
  const request=r.selectedBrief||r.brief,key=JSON.stringify([request,feedback,forcedQuery,expert]);r.factResearchCache=r.factResearchCache||{};
  if(r.factResearchCache[key]?.completed&&!(r.factResearchCache[key].warning&&tools.skillEnabled?.(user.id,expert,expert+'--tavily'))){r.factResearch=r.factResearchCache[key];return;}
  const decision=r.factResearchCache[key]?.decision||(forcedQuery?{needsSearch:true,query:forcedQuery,reason:'审核提出补查',focus:[]}:await paid(user,r,1,(expert==='xhs_coach'?'IP 孵化教练 · 制定背景检索计划':'笔记文案师 · 判断具体事实补查需求'),async()=>parse('xhs_fact_plan',await text(expert==='xhs_coach'?'xhs_fact_plan':'xhs_writer_fact_plan',{researchRole:expert,brief:request,feedback,sharedSources:r.writerReferences||[],previousResearch:r.factResearch,note:r.note,sourceNote:r.sourceNote}))));
  const record={key,decision,at:new Date().toISOString(),sources:[],completed:false};r.factResearchCache[key]=record;save(r);
  if(decision.needsSearch){
   const research=require('./xhs-research'),queries=research.requests(decision,expert);r.factQueryCache=r.factQueryCache||{};
   const pending=queries.some(q=>!research.cached(r.factQueryCache,q));
   if(pending&&(!tools.skillEnabled?.(user.id,expert,expert+'--tavily')||typeof tools.search!=='function'))record.warning='专业内容需要核实，但联网技能未启用或服务不可用，不能视为已核实。';
   else try{
    const work=async()=>{const result=await research.execute(queries,r.factQueryCache,(q,options)=>tools.search(q,options));Object.assign(record,{queries,searched:result.searched,reused:result.reused});const event=r.events.at(-1);if(event?.status==='running')event.activity.push({message:`实际搜索 ${result.searched} 次，复用 ${result.reused} 个查询，保留 ${result.sources.length} 条资料，其中网页正文 ${result.sources.filter(x=>x.contentType==='page_text').length} 条；资料仍需结合内容判断。`,at:new Date().toISOString()});if(result.warnings.length)record.warning='部分专业检索失败：'+result.warnings.join('；');if(!result.sources.length)throw Error(record.warning||'未检索到资料，事实仍待核实');return result.sources;};
    record.sources=pending?await paid(user,r,1,(expert==='xhs_coach'?'IP 孵化教练 · 检索背景与官方案例':'笔记文案师 · 定向补查具体事实'),work):await work();
   }catch(error){if(error.message.includes('预算不足')||error.message.includes('积分不足'))throw error;record.warning='专业检索失败：'+error.message;}
  }
  record.completed=true;r.factResearch=record;r.factResearchCache[key]=record;r.writerReferences=[...new Map([...(r.writerReferences||[]),...(record.sources||[])].map(x=>[x.url||JSON.stringify(x),x])).values()];
  if(record.warning)r.writerReferencesWarning=record.warning;else if(record.sources?.length)delete r.writerReferencesWarning;save(r);
 }
 async function writerReference(user,r){if(r.factResearch&&!r.revision&&!r.briefAdjustments?.length)return;await professionalResearch(user,r,{feedback:r.revision?.feedback||r.briefAdjustments?.at(-1)||''});}
 async function ensureBrief(user,r){
  if(r.briefConfirmed)return true;
  if(!r.coachBrief){await professionalResearch(user,r,{expert:'xhs_coach',feedback:r.briefCorrection?.join('；')||''});r.coachBrief=await paid(user,r,1,'IP 孵化教练 · 整理创作简报',async()=>{const creationType=r.creationMode==='poster'?'poster':'note',result=parse('xhs_brief',await text('xhs_brief',{brief:r.selectedBrief||r.brief,creationType,externalReferences:r.writerReferences||[],referenceWarning:r.writerReferencesWarning||'',briefCorrection:r.briefCorrection,profileMarkdown:r.profileMarkdown,intake:r.intake,imageTextMode:r.imageTextMode,sourceNote:r.sourceNote,photoCount:r.originalPhotos?.length,photoObservations:r.photoObservations}),{creationType});if(result.creationType!==creationType)throw new Error('简报交付形式与已识别需求不一致，请重新整理');return result;});save(r);}
  r.status='awaiting_brief';save(r);return false;
 }
 async function correctBrief(user,r){
  if(!r.review?.briefIssues?.length)return false;
  r.briefHistory=(r.briefHistory||[]).concat({brief:r.coachBrief?.brief,note:r.note,review:r.review,at:new Date().toISOString()});r.briefCorrection=r.review.briefIssues;
  r.briefConfirmed=false;delete r.coachBrief;delete r.copyConfirmed;delete r.note;r.design=null;r.confirmedPlan=false;
  r.imageHistory=(r.imageHistory||[]).concat(Object.entries(r.images||{}).map(([index,image])=>({index:Number(index),image,at:new Date().toISOString()})));r.images={};r.publishPages={};delete r.review;delete r.revision;save(r);await ensureBrief(user,r);return true;
 }
 function sourcePending(r){if(r.workflowVersion!==3||r.materialSource)return false;r.status='awaiting_materials';save(r);return true;}
 function copyPending(r){if(r.copyConfirmed===JSON.stringify(r.note))return false;r.status='awaiting_copy';save(r);return true;}
 async function planPhotos(user,r){
  if(!await ensureBrief(user,r)||sourcePending(r))return;
  if(!r.photoObservations){
   const photoCount=r.originalPhotos.length;
   // Recover an already-paid single-image result from the previous count bug.
   const previous=[...r.events].reverse().find(e=>e.label==='笔记文案师 · 理解用户图片'&&e.status==='done');
   const recoverable=photoCount===1&&!previous?.photoCountRecovered&&previous?.result?.observations?.length>1;
   const read=recoverable?parse('xhs_photo_read',previous.result,{photoCount}):await paid(user,r,1,'笔记文案师 · 理解用户图片',async()=>parse('xhs_photo_read',await text('xhs_photo_read',{brief:r.brief,photoCount,visionImages:originals.imageInput(r.originalPhotos,tools.assetPath)}),{photoCount}));
   if(recoverable)previous.photoCountRecovered=true;
   r.photoObservations=read.observations;r.intake={question:read.question};save(r);
   if(read.question){r.status='awaiting_input';save(r);return;}
  }
  if(!r.note){const note=await paid(user,r,1,'笔记文案师 · 根据原图创作文案',()=>text('xhs_photo_note',{creationBrief:syncBrief(r),externalReferences:r.writerReferences||[],referenceWarning:r.writerReferencesWarning||'',brief:r.brief,photoObservations:r.photoObservations,profileMarkdown:r.profileMarkdown}));r.note={...note,pages:r.originalPhotos.map((_,i)=>({heading:'原图 '+(i+1),body:'使用用户原图'}))};}
  r.mode='original';r.imageTextMode='none';r.images=Object.fromEntries(r.photoOrder.map((index,i)=>[i,r.originalPhotos[index]]));
  r.design={reason:'使用用户原图，保留原始比例，不叠加文字',pages:r.note.pages.map(()=>({layout:'full-bleed',prompt:'用户原图'}))};
  await audit(user,r);if(!r.review.approved&&await correctBrief(user,r))return;if(r.review.approved&&copyPending(r))return;r.confirmedPlan=true;r.publishPages={...r.images};r.status=r.review.approved?'done':'awaiting_revision';save(r);
 }
 async function generatePage(user,r,index,prompt){
  const {finalPrompt,options}=buildImageRequest(r,index,prompt);
  r.generationPrompts={...(r.generationPrompts||{}),[index]:{prompt:finalPrompt,mode:r.mode,posterVisualMode:'visual',at:new Date().toISOString(),anchor:null}};save(r);
  const image=await tools.image(finalPrompt,r.id,user.id,'r'+Date.now()+'_a'+index,null,options);
  if(r.creationMode==='poster'&&r.posterLayout==='invitation')image.posterVisualMode='invitation-card';
  return image;
 }
 async function preparePageLayout(user,r,authorized=false){
  if(r.mode==='ai-full'||r.imageTextMode==='none'||r.creationMode==='photos'||r.creationMode==='poster')return;
  let layout;try{layout=require('./xhs-layout-preflight').prepare(r);}catch(error){if(error.code==='XHS_PAGE_CAPACITY'){const key=JSON.stringify({pages:r.note.pages,design:r.design.pages,mode:r.mode});if(r.layoutHandoff?.key!==key){r.layoutHandoff={key,attempts:0};r.events.push({label:'配图专家 · 退回笔记文案师调整分页',status:'done',cost:0,at:new Date().toISOString(),result:{message:'当前版面无法完整展示文字，原文保留，等待选择分页处理方式。'}});}}throw error;}if(!layout.changed.length)return;
  if(layout.retitle.length){
   const key=JSON.stringify({pages:r.note.pages,design:r.design.pages,mode:r.mode});
   if(!authorized){
    const message='第'+[...new Set(layout.retitle.map(i=>layout.sources[i]+1))].join('、')+'页文字放不下，需交给笔记文案师重新分页，再由配图专家调整提示词。';
    if(r.layoutHandoff?.key!==key){r.layoutHandoff={key,attempts:0};r.events.push({label:'配图专家 · 退回笔记文案师调整分页',status:'done',cost:0,at:new Date().toISOString(),result:{message}});}
    throw Object.assign(new Error(message+' 请确认调整积分后继续。'),{code:'XHS_PAGE_CAPACITY'});
   }
   if(r.layoutHandoff?.key===key&&r.layoutHandoff.attempts>=1)throw Object.assign(new Error('本轮自动调整仍未解决，请选择精简、仅文字或自行修改后继续。'),{code:'XHS_PAGE_CAPACITY'});
   r.layoutHandoff={key,attempts:1};save(r);
   const imagePages=layout.retitle.map(i=>layout.pages[i]);
   const titled=await pageTitles(user,r,imagePages);
   layout.retitle.forEach((i,k)=>{layout.pages[i].heading=titled[k].heading;layout.designs[i].coreMessage=titled[k].heading;});
   if(layout.pages.some((page,i)=>!require('./xhs-layout-preflight').fits(r,page,layout.designs[i])))throw Object.assign(new Error('调整后仍有文字放不下，请选择其他处理方式，原文已保留。'),{code:'XHS_PAGE_CAPACITY'});
   if(r.productionType!=='text'){
    const note={...r.note,pages:layout.retitle.map(i=>layout.pages[i])};
    const result=await paid(user,r,1,'配图专家 · 按新分页重写提示词',async()=>parse('xhs_prompt_rewrite',await text('xhs_prompt_rewrite',{note,brief:r.brief,productionType:r.productionType,style:visualStyle.styles[r.templateStyle||'notion'],palette:visualStyle.palettes[r.palette||'default'],design:{pages:layout.retitle.map(i=>layout.designs[i])}}),{note}));
    layout.retitle.forEach((i,k)=>{layout.designs[i].prompt=visualStyle.apply(visualStyle.withLayout(result.pages[k].prompt,layout.designs[i].layout),r.templateStyle);});
   }
  }
  const images={};for(const [index,source] of layout.sources.entries())if(!layout.changed.includes(source)&&r.images?.[source])images[index]=r.images[source];
  r.imageHistory=[...(r.imageHistory||[]),...layout.changed.filter(i=>r.images?.[i]).map(index=>({index,image:r.images[index],at:new Date().toISOString()}))];
  const oldCount=r.note.pages.length;r.note.pages=layout.pages;r.design.pages=layout.designs;r.images=images;r.publishPages={};r.confirmedPlan=false;
  if(oldCount!==layout.pages.length){r.briefAdjustments=[...(r.briefAdjustments||[]),'为完整展示内容，改为'+layout.pages.length+'页，保留全文与完整段落，待用户确认。'];r.design.reason+=' 已根据版面容量整理为'+layout.pages.length+'页，完整保留段落，请确认。';}
  else r.design.reason+=' 已根据文字量调整为可读的排版，请确认。';
  r.copyConfirmed=JSON.stringify(r.note);r.copyPreparation='已在制作前检查文字容量，保留全文和完整段落，并按各页内容整理标题。';await audit(user,r);save(r);
 }
 async function plan(user,r){
  if(r.creationMode==='photos')return planPhotos(user,r);
  if(!await ensureBrief(user,r)||sourcePending(r))return;
  if(!r.imageTextMode)r.imageTextMode='full';
  if(!r.note){await writerReference(user,r);r.note=await paid(user,r,1,'笔记文案师 · 创作笔记',()=>text('xhs_note',{creationBrief:syncBrief(r),scene:r.intake?.scene||'general',creationMode:r.creationMode,posterLayout:r.posterLayout,externalReferences:r.writerReferences||[],referenceWarning:r.writerReferencesWarning||'',brief:r.selectedBrief||r.brief,imageTextMode:r.imageTextMode,profileMarkdown:r.profileMarkdown,profile:r.profile,coachGuidance:r.intake?.guidance,research:r.research?.data||null,researchWarning:r.researchWarning||''}));}save(r);
  await audit(user,r);if(!r.review.approved){if(await correctBrief(user,r))return;r.status='awaiting_revision';save(r);return;}
  if(copyPending(r))return;
  if(!r.productionType&&!r.design){r.status='awaiting_image_text';save(r);return;}
  if(await require('./xhs-image-copy').arrange(r,source=>paid(user,r,1,'笔记文案师 · 整理纯图笔记完整正文',async()=>{const result=parse('xhs_draft_summary',await text('xhs_draft_summary',{purpose:'image_only_full_copy',sourceNote:{title:r.note.title,body:source.body,tags:r.note.tags},bodyLimit:source.limit,pages:source.pages}));return result.body;}))){await audit(user,r);save(r);}
  if(!r.design&&r.creationMode==='poster'&&r.posterLayout==='invitation'){
   r.design={reason:'使用邀请函模板，填写邀约背景、主标题与视觉风格后生成。',recommendedMode:'ai',templateStyle:r.templateStyle||'notion',pages:r.note.pages.map(()=>({layout:'balanced',prompt:'使用邀请函模板变量'}))};
  }
  if(!r.design){await reference(user,r,'xhs_designer','designReferences',`${r.note.title||r.brief} 图文设计 视觉案例 排版参考`,'配图专家 · Tavily 视觉参考');r.design=await paid(user,r,1,'配图专家 · 制定逐页方案与推荐风格',async()=>{const out=parse('xhs_design',await text('xhs_design',{creationBrief:syncBrief(r),scene:r.intake?.scene||'general',creationMode:r.creationMode,posterLayout:r.posterLayout,brief:r.brief,imageTextMode:r.imageTextMode,productionType:r.productionType,visualExamples,regionRules:visualStyle.regionPlan(r.note.pages[0]),profileMarkdown:r.profileMarkdown,profile:r.profile,note:r.note,externalReferences:r.designReferences||[],referenceWarning:r.designReferencesWarning||''}),r);if(r.creationBrief.pageCount&&out.pages.length!==r.creationBrief.pageCount)throw fail('配图方案页数须符合用户确认的页数要求');
    if(r.productionType!=='text' && out.pages.length===r.note.pages.length){
     await require('./xhs-distinct-scenes').repair(out.pages,async indices=>{
      const note={...r.note,pages:indices.map(i=>r.note.pages[i])};
      const input={note,brief:r.brief,productionType:r.productionType,style:out.templateStyle,palette:out.palette,design:{pages:indices.map(i=>out.pages[i])},avoidScenes:out.pages.filter((_,i)=>!indices.includes(i)).map(p=>p.prompt)};
      return parse('xhs_prompt_rewrite',await text('xhs_prompt_rewrite',input),{note}).pages;
     },r.note.pages);
    }
    return out;});}
  if(r.productionType==='text')r.design.pages=r.design.pages.map((p,i)=>({...p,...(r.note.pages[i]?.body.length>180?{layout:'dense',density:'dense'}:{})}));
  if(r.design.pages.length!==r.note.pages.length){r.visualProposal=r.design;r.design=null;r.status='awaiting_visual_pages';save(r);return;}
  if(r.pendingVisualRevision){const old=r.pendingVisualRevision;if(old.design.pages.length===r.design.pages.length){r.design.pages=r.design.pages.map((page,i)=>old.affected.includes(i)?page:old.design.pages[i]);}r.design.recommendedMode=old.mode;r.design.palette=old.palette;r.templateStyle=old.templateStyle;delete r.pendingVisualRevision;}
  r.visualVersion=2;r.mode=r.productionType==='text'?'template':r.creationMode==='poster'||r.imageTextMode==='none'?'ai':r.mode||'ai-full';r.templateStyle=r.templateStyle||r.design.templateStyle||'notion';r.palette=r.palette||r.design.palette||'default';r.styleRecommendation={templateStyle:r.templateStyle,reason:r.design.styleReason||r.design.reason,mode:r.mode,modeReason:r.design.modeReason||visualStyle.recommend(r.templateStyle,r.note.pages,r.imageTextMode).reason};
  await preparePageLayout(user,r);
  // The approval covers note and page copy, not the visual prompts or finished images.
  r.review.fingerprint=reviewFingerprint(r);r.status='awaiting_plan';save(r);
 }
 async function planDraft(user,r){
  if(!await ensureBrief(user,r)||sourcePending(r))return;
  if(!r.productionType){r.status='awaiting_image_text';save(r);return;}
  if(!r.imageTextMode)r.imageTextMode='full';
  if(r.productionType==='text'&&!r.textPaginationPrepared){
   const pagination=require('./xhs-text-pagination');
   const body=r.note?.pages?.map(p=>p.body).join('')||r.sourceNote.body;
   const units=pagination.blocks(body);
   r.draftPages=await paid(user,r,1,'笔记文案师 · 整理仅文字分页与标题',async()=>pagination.resolve(await text('xhs_text_pagination',{blocks:pagination.describe(units),brief:r.brief}),units));
   if(r.note){r.note.pages=r.draftPages;r.copyConfirmed=JSON.stringify(r.note);}
   r.textPaginationPrepared=true;save(r);
  }
  if(!r.note){
   let imagePages;
   try{imagePages=r.draftPages||splitDraft(require('./xhs-copy-format').clean(r.sourceNote.body),'full');}catch(error){if(!r.productionType){r.status='awaiting_image_text';save(r);return;}throw error;}
   if(imagePages.length>9)throw fail('原文完整排版超过9页，请选择分成多篇笔记；系统不会删减原文');
   if(!r.draftPages){r.draftPages=await pageTitles(user,r,imagePages);save(r);}
   if(!r.publishCopy){
    r.publishCopy=[...r.sourceNote.title].length<=20&&r.sourceNote.title&&[...r.sourceNote.body].length<=1000?r.sourceNote:await paid(user,r,1,'笔记文案师 · 整理发布标题和正文',()=>text('xhs_draft_summary',{sourceNote:r.sourceNote,brief:r.brief}));save(r);
   }
   r.note={...r.publishCopy,pages:r.draftPages};r.copyPreparation='原文完整入图；发布简介与图片正文独立保存，系统已分页，请确认。';save(r);
  }
  await plan(user,r);
 }
 async function audit(user,r,final=false){
  if(!final){const checks=reviewIssues(r.note,syncBrief(r));r.review={kind:'preflight',approved:checks.length===0,summary:checks.length?'请先修正程序检查发现的问题':'文字格式检查完成，制作完成后审核成品',blockingIssues:checks,suggestions:[],fingerprint:reviewFingerprint(r),at:new Date().toISOString()};save(r);return r.review;}
  if(!r.confirmedPlan)throw fail('请先确认图文方案，再审核文字');
  r.note.tags=[...new Set((r.note.tags||[]).map(t=>t.replace(/^#+/,'').trim()).filter(Boolean))];syncBrief(r);
  if(currentReview(r)&&r.review.kind==='final'&&!r.review.verificationNeeded)return r.review;
  const checks=reviewIssues(r.note,r.creationBrief);
  const input=()=>({creationBrief:syncBrief(r),programChecks:checks,publicationMetrics:publicationMetrics(r.note),externalReferences:r.writerReferences||[],referenceWarning:r.writerReferencesWarning||'',brief:r.selectedBrief||r.brief,imageTextMode:r.imageTextMode,profileMarkdown:r.profileMarkdown,note:r.note,photoObservations:r.creationMode==='photos'?r.photoOrder.map(i=>r.photoObservations?.[i]):undefined,design:r.design,research:r.research?.data||null});
  const finish=result=>{result.blockingIssues=[...new Set([...checks,...result.blockingIssues,...result.briefIssues.map(x=>'创作简报需要纠正：'+x)])];result.approved=result.blockingIssues.length===0&&!result.verificationNeeded;return normalizeReview({...r,review:{...result,programChecks:checks,fingerprint:reviewFingerprint(r,true),at:new Date().toISOString(),kind:'final',scope:'发布文案与逐页文字'}}).review;};
  if(!currentReview(r)||r.review.kind!=='final')r.review=await paid(user,r,1,'审核发布专员 · 审核发布文案与逐页文字',async()=>finish(parse('xhs_review',await text('xhs_review',input()))));save(r);
  if(r.review.verificationNeeded){
   await professionalResearch(user,r,{forcedQuery:r.review.verificationQuery,feedback:'审核补查'});
   r.review=await paid(user,r,1,'审核发布专员 · 补查后复核专业内容',async()=>{const result=parse('xhs_review',await text('xhs_review',{...input(),verificationAttempted:true}));if(result.verificationNeeded||r.factResearch.warning&&!r.factResearch.sources.length)result.blockingIssues.push('专业事实补查后仍缺乏依据，请补充可靠资料或修改内容。');result.verificationNeeded=false;return finish(result);});
  }
  save(r);return r.review;
 }
 async function prepare(user,r){
  if(r.revision)return revisePlan(user,r);
  if(r.creationMode==='photos')return planPhotos(user,r);
  if(r.creationMode==='draft')return planDraft(user,r);
  if(r.selectedBrief||r.note)return plan(user,r);
  if(r.creationMode==='poster'){
   r.intake={route:'direct',keyword:r.brief,needsResearch:false};
   r.productionType='mixed';r.imageTextMode='full';r.materialSource='none';r.useHot=false;
   save(r);return plan(user,r);
  }
  if(!r.intake){r.intake=await paid(user,r,1,'IP 孵化教练 · 理解创作需求',async()=>{const result=parse('xhs_intake',await text('xhs_intake',{brief:r.brief,profileMarkdown:r.profileMarkdown}));if(result.route==='draft'&&!r.brief.includes(result.sourceNote.body))throw new Error('识别的正文与用户原文不一致，请保留原文');return result;});save(r);}
  if(r.intake.route==='clarify'){r.status='awaiting_input';return;}
  if(r.intake.creationType==='poster'){setCreationType(r,'poster');r.intake.route='direct';save(r);return plan(user,r);}
  if(r.intake.route==='draft'){r.creationMode='draft';r.sourceNote=r.intake.sourceNote;save(r);return planDraft(user,r);}
  if(r.creationMode==='auto')r.creationMode='idea';save(r);
  await reference(user,r,'xhs_coach','coachReferences',`${r.intake.keyword||r.brief} 行业 受众 定位 资料`,'IP 孵化教练 · Tavily 定位资料');
  const explicitlyAsked=/(找热门|搜索热门|查热门|热门图文|热门笔记|对标账号|对标笔记|找对标|搜索对标)/.test(r.brief);
  const needResearch=explicitlyAsked||(r.intake.route==='direct'?r.intake.needsResearch:r.useHot!==false);
  if(needResearch&&!r.researchAttempted){
   if(r.spent+1>r.budget)throw fail('任务预算不足，请增加预算后继续');
   const useTikhub=explicitlyAsked&&tools.skillEnabled?.(user.id,'xhs_analyst','xhs_analyst--tikhub')&&tools.skillReadiness(user).tikhub_search;
   try{r.research=await paid(user,r,1,useTikhub?'数据分析师 · TikHub 公开研究':'数据分析师 · 小红书 MCP 搜索近期热门',async()=>{if(!r.intake.keyword)throw fail('缺少明确搜索关键词，本次不引用热门数据');let found;if(useTikhub){const bloggers=/对标账号|搜索对标账号/.test(r.brief);const result=await tools.tikhubSearch(bloggers?{keyword:r.intake.keyword,sort:'粉丝最多',limit:10}:{keyword:r.intake.keyword,sort:'最多点赞',days:7,limit:10},bloggers?'tikhub_blogger':'tikhub_hot');found={data:result,scope:{source:result.source,keyword:result.keyword,collectedAt:result.collectedAt,returnedCount:result.returnedCount,limitation:result.limitation}};}else{if(!publisher?.configured())throw Object.assign(fail('小红书 MCP 尚未连接，请先连接分析账号后重试'),{code:'XHS_CONNECTION_REQUIRED'});found=await searchHot(publisher,{keyword:r.intake.keyword});}
    try{const analysis=await text('xhs_report',{query:`为创作需求「${r.brief}」分析已检索的热门样本。检索已完成，按技能解释数据并提出选题建议。`,profileMarkdown:r.profileMarkdown,data:found.data});found.data.analystReport=analysis.report;}
    catch{found.data.analysisWarning='热门样本已获取，模型解读暂不可用，后续仅参考原始数据。';}
    return found;});}
   catch(error){r.researchWarning=error.message;if(!useTikhub&&error.code==='XHS_CONNECTION_REQUIRED')throw error;}
   if(r.research)delete r.researchWarning;r.researchAttempted=true;save(r);
  }
  if(r.intake.route==='explore'){
   if(!r.topicSuggestions){r.topicSuggestions=await paid(user,r,1,'IP 孵化教练 · 推荐选题',()=>text('xhs_topics',{brief:r.brief,profileMarkdown:r.profileMarkdown,intake:r.intake,research:r.research?{data:r.research.data,scope:r.research.scope}:null,researchWarning:r.researchWarning||(!needResearch?'未启用热门参考，只提供原创建议':''),externalReferences:r.coachReferences||[],referenceWarning:r.coachReferencesWarning||''}));save(r);}
   r.status='awaiting_topic';return;
  }
  return plan(user,r);
 }
 async function revisePlan(user,r){
  const revision=r.revision;
  if(r.creationMode==='photos'){
   if(!revision.applied){const note=await paid(user,r,1,'笔记文案师 · 按审核建议修改原图文案',()=>text('xhs_photo_note',{creationBrief:syncBrief(r),brief:r.brief,photoObservations:r.photoOrder.map(i=>r.photoObservations[i]),profileMarkdown:r.profileMarkdown,note:r.note,review:revision.review,feedback:revision.feedback,editedNote:revision.editedNote}));r.note={...note,...revision.editedNote,pages:r.note.pages};delete r.review;revision.applied=true;save(r);}
   await planPhotos(user,r);delete r.revision;save(r);return;
  }
  if(r.creationMode==='draft'&&r.productionType==='text'&&!revision.applied){
   const feedback=revision.feedback||revision.review?.blockingIssues?.join('；')||'',scope=require('./xhs-local-edit').scope(feedback,r.note.pages.length);
   if(!revision.feedback&&scope.kind==='unknown')scope.kind='body';
   if(scope.kind!=='body'){
    if(scope.kind==='unknown')throw fail('请说明要调整哪一页的标题、分页，还是修改正文内容。');
    const before=structuredClone(r.note);
    if(scope.kind==='pagination'){
     const pagination=require('./xhs-text-pagination'),units=pagination.blocks(before.pages.map(p=>p.body).join(''));
     r.note.pages=await paid(user,r,1,'笔记文案师 · 仅调整分页与页标题',async()=>pagination.resolve(await text('xhs_text_pagination',{blocks:pagination.describe(units),brief:r.brief,feedback}),units));
     r.design=null;
    }else{
     const selected=scope.indices.map(index=>({index,body:before.pages[index].body,heading:before.pages[index].heading}));
     const result=await paid(user,r,1,'笔记文案师 · 仅调整标题',async()=>parse('xhs_local_titles',await text('xhs_local_titles',{title:before.title,pages:selected,publication:scope.publication,feedback}),{pages:selected,publication:scope.publication}));
     if(scope.publication)r.note.title=result.title;
     for(const item of result.pages)r.note.pages[item.index].heading=item.heading;
    }
    if(r.note.pages.map(p=>p.body).join('')!==before.pages.map(p=>p.body).join(''))throw fail('整理未完整保留原文，请重试。');
    r.publishPages={};delete r.review;delete r.published;delete r.publishAttempt;r.confirmedPlan=false;
    r.copyConfirmed=JSON.stringify(r.note);r.revisions=(r.revisions||[]).concat({at:new Date().toISOString(),feedback,scope:scope.kind});delete r.revision;save(r);await plan(user,r);return;
   }
  }
  if(!revision.note){await writerReference(user,r);revision.note=await paid(user,r,1,'笔记文案师 · 按已确认的审核意见修改',async()=>{const out=parse('xhs_revision',await text('xhs_revision',{creationBrief:syncBrief(r),externalReferences:r.writerReferences||[],referenceWarning:r.writerReferencesWarning||'',creationMode:r.creationMode,brief:r.selectedBrief||r.brief,note:r.note,review:revision.review,feedback:revision.feedback,editedNote:revision.editedNote,imageTextMode:r.imageTextMode,profileMarkdown:r.profileMarkdown}),{...r,allowOversizedTitle:true});if(revision.editedNote)Object.assign(out,revision.editedNote);return out;});save(r);}
  // Page copy is independent of the publication summary; never paginate note.body here.
  if(r.creationMode==='draft'&&/正文不用修改|正文不改|只改标题|仅.*标题/.test(revision.feedback||''))revision.note.pages=structuredClone(r.note.pages);
  if(!revision.applied){
   const changed=(r.note.pages||[]).map((p,i)=>JSON.stringify(p)!==JSON.stringify(revision.note.pages[i])?i:-1).filter(i=>i>=0);
   const countChanged=r.note.pages.length!==revision.note.pages.length;
   const affected=countChanged?Object.keys(r.images||{}).map(Number):changed;
   if(r.design&&(changed.length||countChanged)){r.pendingVisualRevision={design:structuredClone(r.design),affected:countChanged?revision.note.pages.map((_,i)=>i):changed,mode:r.mode,palette:r.palette,templateStyle:r.templateStyle};r.design=null;}
   r.imageHistory=r.imageHistory||[];for(const i of affected){if(r.images?.[i]){r.imageHistory.push({index:i,image:r.images[i],at:new Date().toISOString()});delete r.images[i];}}
   r.note=revision.note;r.confirmedPlan=false;r.publishPages={};delete r.review;delete r.published;delete r.publishAttempt;revision.applied=true;save(r);
  }
  await plan(user,r);if(r.status==='awaiting_brief')return;r.revisions=(r.revisions||[]).concat({at:new Date().toISOString(),feedback:revision.feedback,review:revision.review});delete r.revision;save(r);
 }
 return {owned,list,
  selectMaterials(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_materials'||input.confirmed!==true||!['none','copy','photos','both'].includes(input.source))throw fail('请选择已有素材');
   const hasCopy=['copy','both'].includes(input.source),hasPhotos=['photos','both'].includes(input.source);
   let note;if(hasCopy){const n=input.note||r.sourceNote||{};note={title:bounded(n.title,50,'笔记标题'),body:bounded(n.body,3000,'笔记正文'),tags:Array.isArray(n.tags)?n.tags.slice(0,10).map(t=>bounded(t,30,'话题')):[]};}
   const decoded=hasPhotos&&input.photos?.length?originals.decodePhotos(input.photos):null;
   if(hasPhotos&&!decoded&&!r.originalPhotos?.length)throw fail('请上传1–9张图片');
   if(decoded){r.originalPhotos=originals.savePhotos(r.id,decoded,tools.assetPath,user.id);r.photoOrder=decoded.map((_,i)=>i);}
   if(!hasPhotos){r.images={};r.publishPages={};delete r.mode;}
   r.materialSource=input.source;r.sourceNote=note||null;r.imageTextMode=hasPhotos?'none':'full';r.creationMode=hasPhotos?'photos':hasCopy?'draft':'idea';
   if(hasPhotos){r.mode='original';r.images=Object.fromEntries(r.photoOrder.map((index,i)=>[i,r.originalPhotos[index]]));if(hasCopy)r.note={...note,pages:r.photoOrder.map((_,i)=>({heading:'原图 '+(i+1),body:'使用用户原图'}))};}
   save(r);return run(user,r,()=>r.creationMode==='draft'?planDraft(user,r):plan(user,r));
  },
  confirmBrief(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_brief'||input.confirmed!==true||!r.coachBrief)throw fail('请先确认创作简报');r.briefConfirmed=true;save(r);return run(user,r,()=>r.creationMode==='draft'?planDraft(user,r):plan(user,r));},
  adjustBrief(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_brief')throw fail('当前不在简报确认阶段');const feedback=bounded(input.feedback,2000,'调整要求');return run(user,r,async()=>{await professionalResearch(user,r,{feedback,expert:'xhs_coach'});r.coachBrief=await paid(user,r,1,'IP 孵化教练 · 按你的要求调整简报',async()=>parse('xhs_brief',await text('xhs_brief',{brief:r.selectedBrief||r.brief,creationType:r.creationMode==='poster'?'poster':'note',previousBrief:r.coachBrief.brief,previousQuestion:r.coachBrief.question||'',feedback,externalReferences:r.writerReferences||[],referenceWarning:r.writerReferencesWarning||'',sourceNote:r.sourceNote,profileMarkdown:r.profileMarkdown}),{creationType:r.creationMode==='poster'?'poster':'note'}));setCreationType(r,r.coachBrief.creationType);r.briefAdjustments=(r.briefAdjustments||[]).concat(feedback);r.briefConfirmed=false;r.status='awaiting_brief';save(r);});},
  confirmVisualPages(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_visual_pages'||input.confirmed!==true||!r.visualProposal)throw fail('请先确认配图专家的分页建议');r.revision={feedback:'改为'+r.visualProposal.pages.length+'页，按配图专家建议重新分页，保留所有已确认的真实内容。',review:structuredClone(r.review)};delete r.visualProposal;save(r);return run(user,r,()=>revisePlan(user,r));},
  confirmCopy(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_copy'||input.confirmed!==true||!currentReview(r)||!r.review.approved)throw fail('请先检查并确认文案');r.copyConfirmed=JSON.stringify(r.note);save(r);return run(user,r,()=>plan(user,r));},
  adjustCopy(user,id,input){check(user);const r=owned(user.id,id,'task');if(!['awaiting_copy','awaiting_plan','awaiting_visual_pages'].includes(r.status)||!r.note)throw fail('当前不在文案确认阶段');const feedback=bounded(input.feedback,2000,'文案调整要求');r.revision={feedback,review:structuredClone(r.review)};save(r);return run(user,r,()=>revisePlan(user,r));},
  confirmImageText(user,id,input){check(user);const r=owned(user.id,id,'task');if(!['awaiting_image_text','awaiting_pagination'].includes(r.status)||input.confirmed!==true)throw fail('请确认制作方式');
   if(r.status==='awaiting_pagination'){r.sourceNote.body=bounded(input.body,3000,'调整后的正文');delete r.paginationCount;save(r);return run(user,r,()=>planDraft(user,r));}
   const type=input.productionType||({full:'mixed',summary:'mixed',none:'images'}[input.imageTextMode]);if(!['text','images','mixed'].includes(type))throw fail('请选择仅文字、仅图片或文字配图');
   r.productionType=type;r.imageTextMode=type==='images'?'none':'full';r.mode=type==='text'?'template':type==='mixed'&&r.creationMode!=='poster'?'ai-full':'ai';save(r);return run(user,r,()=>r.creationMode==='draft'?planDraft(user,r):plan(user,r));
  },
  revise(user,id,input){check(user);const r=owned(user.id,id,'task');if(input.confirmed!==true||!['awaiting_revision','awaiting_plan','done','awaiting_images'].includes(r.status)||publishing.has(id)||r.publishAttempt?.status==='unknown'||!currentReview(r)||input.fingerprint!==r.review.fingerprint)throw fail('请查看当前审核意见并确认修改');if(!r.review.blockingIssues.length&&!r.review.suggestions.length)throw fail('当前没有待处理的审核建议');const feedback=input.feedback?bounded(input.feedback,2000,'补充修改要求'):'';let editedNote;if(input.editedNote){const n=input.editedNote;const parsed=parse(r.creationMode==='photos'?'xhs_photo_note':'xhs_note',{...n,pages:r.note.pages},r);editedNote={title:parsed.title,body:parsed.body,tags:parsed.tags};}r.revision={review:structuredClone(r.review),feedback,editedNote};if(!feedback)r.revision.review.suggestions=[];save(r);return run(user,r,()=>revisePlan(user,r));},
  reflow(user,id,input){check(user);const r=owned(user.id,id,'task');if(publishing.has(id)||r.creationMode==='photos'||r.creationMode==='poster'||!r.note||!r.design||!['awaiting_plan','awaiting_images','done','failed'].includes(r.status))throw fail('请先完成当前操作，再调整分页');
   const target=input.target&&['text','mixed'].includes(r.productionType)?input.target:{layout:'dense',density:'dense',placement:r.design.pages[input.index]?.placement||'top'};if(!Object.hasOwn(require('../../public/templates/xiaohongshu/renderer').activeLayouts,target.layout)||!['sparse','standard','dense'].includes(target.density))throw fail('请选择有效的布局和文字密度');
   const index=input.index,parts=input.parts;const free=Array.isArray(parts)&&parts.length===1;
   if(free&&input.confirmedCost!==0)throw fail('仅调整布局无需积分，请刷新后重试');
   const reflowCost=r.productionType==='text'?1:2;
   if((!free&&input.confirmedCost!==reflowCost)||!Number.isInteger(index)||index<0||index>=r.note.pages.length||!Array.isArray(parts)||parts.length<1||parts.some(p=>typeof p!=='string'||!p.trim())||parts.join('')!==r.note.pages[index].body)throw fail('自动分页未完整保留原文，请重试');
   const boundaries=new Set();let offset=0;for(const part of r.note.pages[index].body.match(/[\s\S]*?(?:\r?\n[ \t]*\r?\n|$)/g).filter(Boolean)){offset+=part.length;boundaries.add(offset);}if(['text','mixed'].includes(r.productionType)){let end=0;for(const sentence of require('../../public/templates/xiaohongshu/reflow').sentences(r.note.pages[index].body)){end+=sentence.length;boundaries.add(end);}}offset=0;for(const part of parts){offset+=part.length;if(!boundaries.has(offset))throw fail('自动分页必须保留完整段落，请重试');}
   const total=r.note.pages.length+parts.length-1;if(total>9)throw fail('这篇内容需要超过9页。请确认精简内容或分成多篇笔记，原文已保留。');
   if(free){
    const page=r.note.pages[index],design={...r.design.pages[index],...target,placement:['top','bottom','side','left','overlay','auto'].includes(target.placement)?target.placement:'top'};
    if(!require('./xhs-layout-preflight').fits(r,page,design))throw fail('这一页仍需重新分页，请刷新后重试。');
    r.design.pages[index]=design;r.publishPages={};delete r.review;delete r.published;delete r.publishAttempt;r.confirmedPlan=false;r.status='awaiting_plan';r.error='';r.design.reason='已免费调整本页文字布局，正文与标题保留，请确认。';return save(r);
   }
   if(r.spent+reflowCost>r.budget)throw fail('调整分页预算不足，请先增加预算');
   return run(user,r,async()=>{const imagePages=parts.map(body=>({body}));const titled=await pageTitles(user,r,imagePages);const result={pages:titled.map(page=>({...page,prompt:r.design.pages[index].prompt}))};if(r.productionType!=='text'){const note={...r.note,pages:titled};const visual=await paid(user,r,1,'配图专家 · 按新分页重写提示词',async()=>parse('xhs_prompt_rewrite',await text('xhs_prompt_rewrite',{note,brief:r.brief,productionType:r.productionType,style:visualStyle.styles[r.templateStyle||'notion'],palette:visualStyle.palettes[r.palette||'default'],design:{pages:titled.map(()=>({...r.design.pages[index],...target}))}}),{note}));result.pages.forEach((page,i)=>page.prompt=visual.pages[i].prompt);}
    const original=r.design.pages[index],added=parts.map((body,i)=>({heading:result.pages[i].heading,body}));const design=parts.map((_,i)=>({...original,...target,placement:['top','bottom','side','left','overlay','auto'].includes(target.placement)?target.placement:'top',coreMessage:result.pages[i].heading,prompt:visualStyle.apply(result.pages[i].prompt,r.templateStyle||'notion')}));
    if(added.some((page,i)=>!require('./xhs-layout-preflight').fits(r,page,design[i])))throw fail('当前布局容纳不下完整内容，请选择更紧凑的密度或布局后再整理，原文已保留');
    const images={};for(const [key,image] of Object.entries(r.images||{})){const i=Number(key);if(i===index){r.imageHistory=[...(r.imageHistory||[]),{index:i,image,at:new Date().toISOString()}];}else images[i>index?i+parts.length-1:i]=image;}
    r.note.pages.splice(index,1,...added);r.design.pages.splice(index,1,...design);r.design.reason='第'+(index+1)+'页内容较多，已按完整段落重新安排，请确认新方案。';r.images=images;r.publishPages={};delete r.review;delete r.published;delete r.publishAttempt;r.confirmedPlan=false;r.status='awaiting_plan';r.briefAdjustments=[...(r.briefAdjustments||[]),'为完整展示内容，改为'+total+'页，保留全文与完整段落，待用户确认。'];save(r);
   });
  },
  skipReview(user,id,input){
   check(user);const r=owned(user.id,id,'task');
   if(active.has(id)||publishing.has(id)||!['done','failed','awaiting_images'].includes(r.status)||r.publishAttempt?.status==='unknown'||r.published)throw fail('请等待当前操作完成并确认发布状态');
   if(input.confirmed!==true||!r.confirmedPlan||r.review?.kind!=='final'||!currentReview(r)||input.fingerprint!==r.review.fingerprint)throw fail('内容已变化，请重新审核后确认');
   const checks=reviewIssues(r.note,syncBrief(r));if(checks.length)throw fail('这些格式问题需要先处理：'+checks.join('；'));
   if(!r.review.approved){r.review.skippedIssues=[...r.review.blockingIssues];r.review.userAcceptedAt=new Date().toISOString();r.review.blockingIssues=[];r.review.verificationNeeded=false;r.review.approved=true;r.review.summary='已按你的选择保留当前内容，发布前仍需最终确认。';r.events.push({label:'审核发布专员 · 用户跳过修改',status:'done',at:r.review.userAcceptedAt,cost:0,result:{summary:r.review.summary,skippedIssues:r.review.skippedIssues}});}
   r.status=r.mode==='template'||r.creationMode==='photos'||r.note.pages.every((_,i)=>r.images?.[i])?'done':'awaiting_images';r.error='';return save(r);
  },
  audit(user,id,input){check(user);const r=owned(user.id,id,'task');if(publishing.has(id)||!r.note||!r.confirmedPlan||!['done','failed','awaiting_images'].includes(r.status))throw fail('请先确认图文方案，当前操作完成后再审核文字');if(input.confirmedCost!==1)throw fail('请确认文字审核1积分');return run(user,r,async()=>{await audit(user,r,true);r.status='done';});},
  trash(user,id){const r=record(user.id,id,'task');if(['running'].includes(r.status)||active.has(r.id)||publishing.has(r.id))throw fail('请等待任务完成后再删除');r.deletedAt=new Date().toISOString();return save(r);},
  restore(user,id){const r=record(user.id,id,'task');delete r.deletedAt;return save(r);},
  remove(user,id,input){if(input.confirmed!==true)throw fail('请确认永久删除');const r=record(user.id,id,'task');if(!r.deletedAt)throw fail('只能永久删除回收站中的任务');cleanup(r);db.prepare('DELETE FROM xhs_records WHERE id=? AND user_id=?').run(id,user.id);return {id};},
  createProfile(user){check(user);if(list(user.id,'profile').length>=30)throw fail('最多保存30个 IP 档案');return save({id:randomUUID(),userId:user.id,kind:'profile',createdAt:new Date().toISOString(),status:'idle',name:'新的 IP 对话',messages:[],versions:[],events:[],spent:0});},
  talk(user,id,input){check(user);const r=owned(user.id,id,'profile');const message=bounded(input.message,6000,'消息');if(input.confirmedCost!==1)throw fail('请确认本轮1积分');if(r.messages.length>=100)throw fail('本次定位对话过长，请创建新的对话');
   return run(user,r,async()=>{r.messages.push({role:'user',text:message});save(r);
    if(memoryAdvisor)void memoryAdvisor.consider(user,{text:message,platform:'xiaohongshu',expert:'xhs_coach',source:'IP 教练对话',sourceRef:`profile:${r.id}:message:${r.messages.length}`}).catch(error=>console.warn('[记忆判断失败]',error.message));
    const result=await paid(user,r,1,'IP 孵化教练 · 沟通定位',()=>text('xhs_profile',{conversation:r.messages,profileMarkdown:r.profileMarkdown||null,profile:r.card||null,previousDraft:r.draft||null}));
    r.messages.push({role:'coach',text:result.reply});r.draft=result.card;r.status=result.ready?'awaiting_confirmation':'idle';});
  },
  confirmProfile(user,id,input){check(user);const r=owned(user.id,id,'profile');if(!['awaiting_confirmation','failed'].includes(r.status)||!r.draft||input.confirmed!==true)throw fail('请先与教练沟通并确认定位卡草稿');
   const checked=parse('xhs_profile',{reply:'确认',ready:true,card:input.markdown?fromMarkdown(input.markdown):(input.card||r.draft)});
   if(!checked.ready||!checked.card)throw fail(checked.reply);
   const card=checked.card;
   const version=r.versions.length+1;const at=new Date().toISOString();
   r.card=card;r.profileMarkdown=toMarkdown(card,{version,updatedAt:at});r.name=card.name;r.versions.push({version,at,card:structuredClone(card),markdown:r.profileMarkdown});r.status='confirmed';r.error='';r.draft=null;return save(r);
  },
  createTask(user,input){check(user);const photos=input.photos?originals.decodePhotos(input.photos):null;if(input.creationMode==='poster'&&photos)throw fail('海报素材请在确认简报后上传');const creationMode=photos?'photos':input.creationMode==='poster'?'poster':input.creationMode==='draft'?'draft':input.creationMode==='idea'?'idea':'auto';let profile=null;if(input.profileId){profile=owned(user.id,input.profileId,'profile');if(!profile.card)throw fail('请先确认 IP 定位卡');}
   let sourceNote=null,brief;if(creationMode==='draft'){const n=input.note||{};const title=bounded(n.title,50,'笔记标题');bounded(n.body,3000,'笔记正文');if(!Array.isArray(n.tags)||n.tags.length>10)throw fail('话题最多填写10个');sourceNote={title:n.title,body:n.body,tags:n.tags.map(t=>bounded(t,30,'话题标签'))};brief=`用户已有文案：${title}`;}else brief=bounded(input.brief||(photos?'请根据这些图片写一篇小红书分享笔记，无法确认的事实请省略。':''),6000,'创作需求');
   const minBudget=creationMode==='draft'?2:3;if(!Number.isInteger(input.budget)||input.budget<minBudget||input.budget>100||input.confirmed!==true)throw fail(`请确认${minBudget}–100积分的任务预算`);
   if(list(user.id,'task').length>=100)throw fail('小红书任务已达100个');
   const profileMarkdown=profile?(profile.profileMarkdown||toMarkdown(profile.card,{version:profile.versions.length})):null;
   if(creationMode==='poster'&&input.posterLayout!==undefined&&!['photo','invitation'].includes(input.posterLayout))throw fail('海报版式无效');
   const r={id:randomUUID(),userId:user.id,kind:'task',createdAt:new Date().toISOString(),platform:'xiaohongshu',workflowVersion:3,creationMode,posterLayout:creationMode==='poster'?input.posterLayout||'photo':undefined,posterFont:creationMode==='poster'?(input.posterLayout==='invitation'?'wenkai':'system'):undefined,profileId:profile?.id||null,profile:profile?structuredClone(profile.card):null,profileMarkdown,profileVersion:profile?.versions.length||0,sourceNote,brief,budget:input.budget,spent:0,status:'idle',events:[],images:{},publishPages:{}};
   if(photos){r.originalPhotos=originals.savePhotos(r.id,photos,tools.assetPath,user.id);r.photoOrder=photos.map((_,i)=>i);r.mode='original';r.images=Object.fromEntries(r.originalPhotos.map((image,i)=>[i,image]));}
   r.useHot=input.useHot!==false;save(r);return run(user,r,()=>creationMode==='draft'?planDraft(user,r):prepare(user,r));
  },
  updateBudget(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status==='running'||active.has(id)||publishing.has(id))throw fail('请等待当前操作完成后调整预算');if(input.confirmed!==true||!Number.isInteger(input.budget)||input.budget<Math.max(3,r.spent)||input.budget>100)throw fail('任务总预算须为已用积分至100之间的整数，且不少于3积分');r.budget=input.budget;return save(r);},
  resume(user,id,input){const r=owned(user.id,id,'task');if(r.status!=='failed')throw fail('当前任务无需恢复');if(input.budget!==undefined){if(!Number.isInteger(input.budget)||input.budget<r.spent||input.budget>100)throw fail('预算无效');r.budget=input.budget;}
   if(r.revision)return run(user,r,()=>revisePlan(user,r));if(r.confirmedPlan&&r.creationMode!=='photos'){r.status=r.mode==='template'||r.note.pages.every((_,i)=>r.images?.[i])?'done':'awaiting_images';r.error='';delete r.errorCode;return save(r);}return run(user,r,()=>prepare(user,r));
  },
  confirmTopic(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_topic'||input.confirmed!==true)throw fail('请先查看并确认选题建议');const topic=r.topicSuggestions?.topics?.[input.index];const custom=input.brief?bounded(input.brief,6000,'选题要求'):'';if(!custom&&(!Number.isInteger(input.index)||!topic))throw fail('请选择选题或填写自己的选题');r.selectedBrief=[r.brief,'用户已确认的创作方向：',custom||`${topic.title}\n${topic.angle}\n需遵循的素材要求：${topic.materials}`].join('\n');save(r);return run(user,r,()=>plan(user,r));},
  answerBrief(user,id,input){check(user);const r=owned(user.id,id,'task');if(r.status!=='awaiting_input'||input.confirmed!==true)throw fail('当前无需补充信息');const answer=bounded(input.answer,2000,'补充信息');if(r.brief.length+answer.length>8000)throw fail('补充信息过长，请精简');r.brief+='\n用户补充：'+answer;delete r.intake;if(r.creationMode==='photos')delete r.photoObservations;save(r);if(memoryAdvisor)void memoryAdvisor.consider(user,{text:answer,platform:'xiaohongshu',source:'小红书任务补充',sourceRef:`task:${r.id}:answer:${r.updatedAt}`}).catch(error=>console.warn('[记忆判断失败]',error.message));return run(user,r,()=>prepare(user,r));},
  resolveCapacity(user,id,input){check(user);const r=owned(user.id,id,'task');if(!r.note||!r.design||!(r.status==='awaiting_capacity'||r.status==='failed'&&(/超过9页|这一段内容较长/.test(r.error||'')||r.events?.at(-1)?.label==='笔记文案师 · 精简入图文字'))||publishing.has(id)||r.publishAttempt?.status==='unknown')throw fail('当前任务无需调整分页');
   if(!['retry','text','edit','shorten'].includes(input.action)||input.confirmed!==true)throw fail('请选择处理方式');
   if(input.maxCost!==(input.action==='shorten'?3:input.action==='text'?1:2))throw fail('请确认本次调整的最高积分');
   const body=input.action==='edit'?bounded(input.body,12000,'修改后的文案'):null;
   return run(user,r,async()=>{
    const original={note:structuredClone(r.note),design:structuredClone(r.design),mode:r.mode,productionType:r.productionType};r.capacityOriginal=r.capacityOriginal||original;
    try{
     if(input.action==='text'){r.productionType='text';r.mode='template';}
     if(input.action==='edit'){r.note.pages=[{heading:r.note.title,body}];r.design.pages=[{...r.design.pages[0],layout:'dense',density:'dense'}];}
     if(input.action==='shorten'){if(input.confirmedCost!==1)throw fail('请确认精简文字1积分');const result=await paid(user,r,1,'笔记文案师 · 精简入图文字',async()=>parse('xhs_capacity_copy',await text('xhs_capacity_copy',{pages:r.note.pages,brief:r.brief,productionType:r.productionType}),r));r.note.pages=result.pages;r.design.pages=result.pages.map((_,i)=>({...original.design.pages[Math.min(i,original.design.pages.length-1)],layout:'dense',density:'dense'}));}
     await preparePageLayout(user,r,true);if(input.action!=='retry'){r.imageHistory=[...(r.imageHistory||[]),...Object.entries(r.images||{}).map(([index,image])=>({index:Number(index),image,at:new Date().toISOString()}))];r.images={};}r.confirmedPlan=false;r.publishPages={};delete r.review;r.status='awaiting_plan';r.error='';delete r.errorCode;save(r);
    }catch(error){Object.assign(r,original);if(input.action==='shorten'&&!error.code)error.code='XHS_PAGE_CAPACITY';throw error;}
   });
  },
  rewritePrompts(user,id,input){check(user);const r=owned(user.id,id,'task');if(input.confirmedCost!==1||!r.note||!r.design||r.creationMode==='photos'||r.productionType==='text'||!['awaiting_plan','awaiting_images','done','failed'].includes(r.status)||publishing.has(id)||r.publishAttempt?.status==='unknown')throw fail('请先完成当前操作并确认1积分');
   const index=Number(input.index);if(!Number.isInteger(index)||index<0||index>=r.note.pages.length)throw fail('请选择要重新生成提示词的页面');
   return run(user,r,async()=>{
    const note={...r.note,pages:[r.note.pages[index]]};
    const result=await paid(user,r,1,'配图专家 · 第'+(index+1)+'页重写提示词',async()=>parse('xhs_prompt_rewrite',await text('xhs_prompt_rewrite',{note,allPages:r.note.pages,pageNumbers:[index+1],mode:r.mode,brief:r.brief,productionType:r.productionType,style:visualStyle.styles[r.templateStyle||'notion'],palette:visualStyle.palettes[r.palette||'default'],design:{pages:[r.design.pages[index]]}}),{note}));
    r.imageHistory=r.imageHistory||[];if(r.images[index])r.imageHistory.push({index,image:r.images[index],at:new Date().toISOString()});delete r.images[index];r.publishPages={};delete r.review;delete r.published;delete r.publishAttempt;
    r.design.pages[index]={...r.design.pages[index],prompt:visualStyle.apply(visualStyle.withLayout(result.pages[0].prompt,r.design.pages[index].layout),r.templateStyle||'notion')};
    r.design.reason='已按当前风格、配色和图文分区重写提示词，文案与分页保留。请确认后生成图片；原图片保留在历史记录中。';r.confirmedPlan=false;r.status='awaiting_plan';save(r);
   });
  },
  confirmPlan(user,id,input){if(publishing.has(id))throw fail('发布期间不能修改内容');const r=owned(user.id,id,'task');if(r.publishAttempt?.status==='unknown')throw fail('请先确认上次发布结果，再修改内容');if(!['awaiting_revision','awaiting_plan','done','awaiting_images'].includes(r.status)||input.confirmed!==true||(r.status==='awaiting_revision'&&!input.note))throw fail('请先完成并确认图文方案');
   if(r.creationMode==='photos'){
    const note=parse('xhs_photo_note',input.note||r.note),order=input.photoOrder||r.photoOrder;
    if(!Array.isArray(order)||!order.length||order.length>9||new Set(order).size!==order.length||order.some(i=>!Number.isInteger(i)||!r.originalPhotos[i]))throw fail('原图顺序无效，请至少保留一张');
    const changed=JSON.stringify([note.title,note.body,note.tags,order])!==JSON.stringify([r.note.title,r.note.body,r.note.tags,r.photoOrder]);
    r.photoOrder=order;r.note={...note,pages:order.map(i=>({heading:'原图 '+(i+1),body:'使用用户原图'}))};r.images=Object.fromEntries(order.map((index,i)=>[i,r.originalPhotos[index]]));r.publishPages={...r.images};r.design={reason:'使用用户原图，保留原始比例，不叠加文字',pages:order.map(()=>({layout:'full-bleed',prompt:'用户原图'}))};
    if(changed){delete r.review;delete r.published;delete r.publishAttempt;}r.confirmedPlan=true;r.status='done';return save(r);
   }
   if(!r.design)throw fail('请先修改文案并通过审核，再确认配图方案');if(!['ai-full','ai',...(r.productionType==='text'?['template']:[])].includes(input.mode))throw fail('请选择有效的制作方式');if(r.creationMode==='poster'&&input.mode!=='ai')throw fail('海报使用 AI 主视觉与程序排字');if(r.productionType==='text'&&input.mode!=='template'||r.productionType==='images'&&input.mode!=='ai')throw fail('制作方式与确认的画面类型不一致');
   if((r.imageTextMode==='none'||(Array.isArray(input.layouts)?input.layouts:r.design.pages.map(p=>p.layout)).includes('full-bleed')&&r.productionType!=='mixed')&&input.mode!=='ai')throw fail('仅配图模式请使用 AI 视觉素材');
   const note=parse('xhs_note',input.note||r.note,r);if(note.pages.length!==r.design.pages.length)throw fail('当前支持逐页修改，页数须与方案一致');
   if(input.templateStyle!==undefined&&!Object.hasOwn(visualStyle.styles,input.templateStyle))throw fail('图片风格无效');
   const reviewed=currentReview(r)&&JSON.stringify(note)===JSON.stringify(r.note);
   if(input.prompts!==undefined&&(!Array.isArray(input.prompts)||input.prompts.length!==note.pages.length))throw fail('请确认每页视觉提示词');
   if(input.layouts!==undefined&&(!Array.isArray(input.layouts)||input.layouts.length!==note.pages.length||input.layouts.some(x=>!Object.hasOwn(visualStyle.layoutHints,x))))throw fail('页面布局无效');
   const nextStyle=input.templateStyle||r.templateStyle||'notion';
   if(!Object.hasOwn(visualStyle.activeStyles,nextStyle))throw fail('请选择新的图片风格');
   for(const [key,allowed] of [['densities',['sparse','standard','dense']],['placements',['auto','top','bottom','side','left','overlay']],['overlayPositions',['auto','top','middle','bottom']]])if(input[key]&&(!Array.isArray(input[key])||input[key].length!==note.pages.length||input[key].some(x=>!allowed.includes(x))))throw fail('文字密度或图文分区无效');
   if(input.bodyFrames!==undefined&&(!Array.isArray(input.bodyFrames)||input.bodyFrames.length!==note.pages.length||input.bodyFrames.some(v=>typeof v!=='boolean')))throw fail('正文边框设置无效');
   if(input.textColors&&(!Array.isArray(input.textColors)||input.textColors.length!==note.pages.length||input.textColors.some(c=>typeof c!=='string'||(c!==''&&!/^#[0-9a-f]{6}$/i.test(c)))))throw fail('文字颜色无效');
   const nextPalette=input.palette||r.palette||'default';if(!Object.hasOwn(visualStyle.palettes,nextPalette))throw fail('配色方案无效');
   if(active.has(id))throw fail('当前操作尚未完成');
   if(input.invitationVariables!==undefined){
    if(r.creationMode!=='poster'||r.posterLayout!=='invitation'||!input.invitationVariables)throw fail('请选择插画邀请函版式');
    input.invitationVariables=Object.fromEntries(invitationTemplate.fields.map(([key,label,max])=>{
     const value=input.invitationVariables[key];
     return [key,key==='visual_style'&&value===''?'':bounded(value,max,label)];
    }));
   }
   for(const [key,valid] of [
    ['fontFamilies',v=>Object.hasOwn(require('../../public/templates/xiaohongshu/font-options'),v)],
    ['fontSizes',v=>v===0||Number.isInteger(v)&&v>=24&&v<=64]
   ])if(input[key]!==undefined&&(!Array.isArray(input[key])||input[key].length!==note.pages.length||input[key].some(v=>!valid(v))))throw fail('字体或字号无效');
   const previousPages=r.design.pages;
   const restyle=nextStyle!==r.templateStyle||nextPalette!==(r.palette||'default');
   const affected=[];
   if(r.productionType!=='text'&&r.creationMode!=='poster'){
    previousPages.forEach((page,i)=>{
     const manual=input.prompts && visualStyle.base(bounded(input.prompts[i],4000,'视觉提示词'))!==visualStyle.base(page.prompt);
     const contentChanged=JSON.stringify(note.pages[i])!==JSON.stringify(r.note.pages[i]);
     const layoutChanged=(input.layouts && input.layouts[i]!==page.layout) || (input.placements && (input.placements[i]==='auto'?'top':input.placements[i])!==(page.placement==='auto'||!page.placement?'top':page.placement));
     if(!manual && (restyle||contentChanged||layoutChanged))affected.push(i);
    });
   }
   const finish=()=>{
    const changes=impact(r,{...input,note,templateStyle:nextStyle,palette:nextPalette});
    if(input.invitationVariables)r.invitationVariables=input.invitationVariables;
    r.lastChangeImpact={pages:changes.generated.map(i=>i+1),estimatedCost:changes.cost,at:new Date().toISOString()};
    r.imageHistory=r.imageHistory||[];
    for(const i of changes.generated){r.imageHistory.push({index:i,image:r.images[i],at:new Date().toISOString()});delete r.images[i];}
    r.visualVersion=2;r.templateStyle=nextStyle;r.palette=nextPalette;r.note=note;r.mode=input.mode;
    r.design.pages=r.design.pages.map((p,i)=>({...p,bodyFrame:false,...(input.fontFamilies?{fontFamily:input.fontFamilies[i]}:{}),...(input.fontSizes?{fontSize:input.fontSizes[i]}:{}),...(input.overlayPositions?{textPosition:input.overlayPositions[i]}:{}),...(input.textColors?{customTextColor:input.textColors[i]}:{}),density:input.densities?.[i]||p.density||'standard',placement:input.placements?.[i]||p.placement||'auto',layout:input.layouts?.[i]||p.layout||'balanced',prompt:visualStyle.apply(visualStyle.withLayout(input.prompts?bounded(input.prompts[i],4000,'视觉提示词'):p.prompt,input.layouts?.[i]||p.layout||'balanced'),r.templateStyle)}));
    r.confirmedPlan=true;delete r.review;r.publishPages={};delete r.published;delete r.publishAttempt;r.status=input.mode==='template'||r.note.pages.every((_,i)=>r.images[i])?'done':'awaiting_images';return save(r);
   };
   if(!affected.length)return finish();
   const selectedNote={...note,pages:affected.map(i=>note.pages[i])};
   const design={pages:affected.map(i=>({...previousPages[i],layout:input.layouts?.[i]||previousPages[i].layout,placement:input.placements?.[i]||previousPages[i].placement}))};
   const rewriteInput={note:selectedNote,allPages:note.pages,pageNumbers:affected.map(i=>i+1),design,brief:r.brief,scene:r.intake?.scene||'general',productionType:r.productionType,style:visualStyle.styles[nextStyle],palette:{colors:visualStyle.palettes[nextPalette]?.colors||visualStyle.styles[nextStyle].palette}};
   active.add(id);
   return Promise.resolve().then(()=>tools.withUser(user,()=>text('xhs_prompt_rewrite',rewriteInput))).then(raw=>{
    const revised=parse('xhs_prompt_rewrite',raw,{note:selectedNote}).pages;
    const latest=owned(user.id,id,'task');
    if(JSON.stringify(latest)!==JSON.stringify(r))throw fail('方案已更新，请刷新后再确认');
    input={...input,prompts:[...(input.prompts||previousPages.map(p=>p.prompt))]};
    affected.forEach((page,i)=>{input.prompts[page]=revised[i].prompt;});
    return finish();
   }).finally(()=>active.delete(id));
  },
  generate(user,id,input){if(publishing.has(id))throw fail('发布期间不能修改图片');const r=owned(user.id,id,'task');if(reviewIssues(r.note,r.creationBrief).length)throw fail('请先修正文字格式问题');if(!r.confirmedPlan||!['ai','ai-full'].includes(r.mode)||!['awaiting_images','done','failed'].includes(r.status))throw fail('请先确认 AI 图文方案');
   const index=input.index;if(!Number.isInteger(index)||index<0||index>=r.note.pages.length||input.confirmedCost!==3)throw fail('请选择有效页面并确认3积分');
   const prompt=visualStyle.apply(input.prompt===undefined?r.design.pages[index].prompt:bounded(input.prompt,3500,'画面描述'),r.templateStyle||'notion');
   return run(user,r,async()=>{
    const image=await paid(user,r,3,`配图专家 · 第${index+1}页生图`,()=>generatePage(user,r,index,prompt));
    r.images[index]=image;r.design.pages[index].prompt=prompt;r.publishPages={};delete r.review;r.status=r.note.pages.every((_,i)=>r.images[i])?'done':'awaiting_images';
   });
  },
  generateAll(user,id,input){if(publishing.has(id))throw fail('发布期间不能修改图片');const r=owned(user.id,id,'task');if(reviewIssues(r.note,r.creationBrief).length||!r.confirmedPlan||!['ai','ai-full'].includes(r.mode)||!['awaiting_images','done','failed'].includes(r.status))throw fail('请先审核并确认 AI 图文方案');
   const indices=r.note.pages.map((_,i)=>i).filter(i=>!r.images[i]),cost=indices.length*3;
   if(!cost)throw fail('所有页面已生成，可逐页重新生成');if(input.confirmedCost!==cost)throw fail('请确认缺失页面的总积分');if(r.spent+cost>r.budget)throw fail('任务预算不足，请增加预算后再批量生成');
   return run(user,r,async()=>{
    async function generateMissing(index){
     const page=r.design.pages[index];
     const prompt=visualStyle.apply(page.prompt,r.templateStyle||'notion');
     const image=await paid(user,r,3,`配图专家 · 第${index+1}页生图`,()=>generatePage(user,r,index,prompt));
     r.images[index]=image;
     page.prompt=prompt;
     r.publishPages={};
     delete r.review;
     save(r);
    }
    const results=await Promise.allSettled(indices.map(generateMissing));
    const failed=results.find(result=>result.status==='rejected');
    if(failed)throw failed.reason;
    r.status='done';
   });
  },
  review(user,id,input){const r=owned(user.id,id,'profile');if(!r.card||r.status!=='confirmed')throw fail('请先确认当前 IP 定位');const data=bounded(input.data,40000,'复盘数据');if(input.confirmedCost!==1)throw fail('请确认复盘1积分');
   return run(user,r,async()=>{const result=await paid(user,r,1,'数据分析师 · 数据复盘',()=>text('xhs_report',{profileMarkdown:r.profileMarkdown||toMarkdown(r.card,{version:r.versions.length}),profile:r.card,data}));r.reports=[...(r.reports||[]),{at:new Date().toISOString(),data,report:result.report}].slice(-30);r.status='confirmed';});
  },
  image(user,id,index){const r=owned(user.id,id,'task'),cover=r.images[index];if(!cover)throw fail('图片尚未生成');return {path:tools.assetPath(cover),mime:cover.mime};},
  posterSettings(user,id,input){check(user);const r=owned(user.id,id,'task');if(publishing.has(id))throw fail('正在发布，请等待发布结束后再调整字体或排版');if(r.creationMode==='poster'&&input.layout!==r.posterLayout&&(active.has(id)||r.status==='running'))throw fail('正在生成图片，请完成后再切换海报版式');if(!['photo','invitation'].includes(input.layout)||!['system','sans','serif','wenkai','alibaba','smiley','youshe','tangyuan','kuaile','mashan','huangyou'].includes(input.font))throw fail('海报版式或字体无效');if(input.assetPositions!==undefined){if(!input.assetPositions||typeof input.assetPositions!=='object'||Array.isArray(input.assetPositions)||Object.entries(input.assetPositions).some(([kind,value])=>!['logo','qr'].includes(kind)||!['default','top-left','top-center','top-right','middle-left','middle-center','middle-right','bottom-left','bottom-center','bottom-right'].includes(value)))throw fail('素材位置无效');if(active.has(id)||r.status==='running')throw fail('请等待当前操作完成后调整素材位置');}if(r.posterLayout===input.layout&&(r.posterFont||'system')===input.font&&input.assetPositions===undefined)return r;if(input.assetPositions)r.posterAssetPositions={...r.posterAssetPositions,...input.assetPositions};if(r.creationMode==='poster')r.posterLayout=input.layout;r.posterFont=input.font;r.publishPages={};delete r.published;delete r.publishAttempt;return save(r,true);},
  posterAsset(user,id,kind){const r=owned(user.id,id,'task');if(r.creationMode!=='poster'||!['logo','qr'].includes(kind)||!r.posterAssets?.[kind])throw fail('海报素材不存在');const asset=r.posterAssets[kind];return {path:tools.assetPath(asset),mime:asset.mime};},
  removePosterAsset(user,id,kind){check(user);const r=owned(user.id,id,'task');if(r.creationMode!=='poster'||!['logo','qr'].includes(kind)||publishing.has(id)||active.has(id))throw fail('当前无法删除海报素材');const old=r.posterAssets?.[kind];if(!old)return r;delete r.posterAssets[kind];try{require('node:fs').rmSync(tools.assetPath(old),{force:true});}catch{}r.publishPages={};delete r.published;delete r.publishAttempt;return save(r);},
  uploadPosterAsset(user,id,kind,buffer,mime){check(user);const r=owned(user.id,id,'task');if(r.creationMode!=='poster'||!['logo','qr'].includes(kind)||publishing.has(id)||active.has(id)||r.status==='running')throw fail('当前无法上传海报素材');if(!Buffer.isBuffer(buffer)||buffer.length<16||buffer.length>3*1024*1024)throw fail('请选择3MB以内的图片');const png=mime==='image/png'&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));const jpg=mime==='image/jpeg'&&buffer[0]===255&&buffer[1]===216&&buffer.at(-2)===255&&buffer.at(-1)===217;if(!png&&!jpg)throw fail('请选择有效的 PNG 或 JPG 图片');const image={name:`${r.id}_r${Date.now()}_a${kind==='logo'?90:91}.${png?'png':'jpg'}`,mime,ownerId:user.id};require('node:fs').writeFileSync(tools.assetPath(image),buffer);const old=r.posterAssets?.[kind];r.posterAssets={...(r.posterAssets||{}),[kind]:image};if(old){try{require('node:fs').rmSync(tools.assetPath(old),{force:true});}catch{}}r.publishPages={};delete r.published;delete r.publishAttempt;return save(r);},
  publisherStatus(user){check(user);const browser=browserPublisher?.status(user.id);return {configured:Boolean(browser?.connected),mode:'browser-extension',browser};},
  analysisStatus(user){check(user);return tools.withUser(user,async()=>{try{return {configured:Boolean(publisher?.configured()),...(publisher?.configured()?await publisher.status():{})};}catch{throw Object.assign(new Error('小红书 MCP 分析服务未连接，请在服务设置中检查数据分析服务并连接分析账号'),{status:409,code:'XHS_CONNECTION_REQUIRED'});}});},
  analysisLoginProgress(user){check(user);return tools.withUser(user,()=>publisher.loginProgress());},
  analysisQrcode(user){check(user);return tools.withUser(user,()=>{if(!publisher?.configured())throw fail('请先配置小红书数据分析服务');return publisher.qrcode();});},
  analysisLogout(user,input){check(user);if(input?.confirmed!==true)throw fail('请确认退出当前小红书分析账号');return tools.withUser(user,async()=>{if(!publisher?.configured())throw fail('请先配置小红书数据分析服务');await publisher.logout();return {loggedOut:true};});},
  uploadPage(user,id,index,buffer){check(user);if(publishing.has(id))throw fail('发布期间不能替换图片');const r=owned(user.id,id,'task');if(!r.confirmedPlan||r.status!=='done')throw fail('请先完成并确认全部图文内容');index=Number(index);if(!Number.isInteger(index)||index<0||index>=r.note.pages.length)throw fail('页面序号无效');if(!Buffer.isBuffer(buffer)||buffer.length<8||buffer.length>12*1024*1024||!buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw fail('请上传12MB以内的PNG页面');const old=r.publishPages?.[index];if(old&&require('node:fs').existsSync(tools.assetPath(old))&&require('node:fs').readFileSync(tools.assetPath(old)).equals(buffer))return r;if(r.review?.scope!=='发布文案与逐页文字')delete r.review;const image={name:`${r.id}_r${Date.now()}_a${index}.png`,mime:'image/png',ownerId:user.id};require('node:fs').writeFileSync(tools.assetPath(image),buffer);if(old){try{require('node:fs').rmSync(tools.assetPath(old),{force:true});}catch{}}r.publishPages={...(r.publishPages||{}),[index]:image};return save(r);},
  resolvePublish(user,id,input){
   check(user);const r=owned(user.id,id,'task');
   if(publishing.has(id)||r.publishAttempt?.status!=='unknown'||input.confirmed!==true||typeof input.published!=='boolean')throw fail('请先检查小红书并确认上次发布结果');
   const at=new Date().toISOString();r.publishAttempt={status:input.published?'done':'failed',at};
   if(input.published)r.published={at,result:{message:'用户已在小红书确认发布成功'}};
   r.events.push({label:'小红书发布 · 人工核对',status:'done',at,cost:0,result:{message:input.published?'已确认笔记存在':'已确认未发布，可以重新提交'}});return save(r);
  },
  async publish(user,id,input){
   check(user);owned(user.id,id,'task');
   if(publishing.has(id))return publishing.get(id);
   const execute=async()=>{
    const r=owned(user.id,id,'task');
    const uncertain=list(user.id,'task').find(item=>item.id!==id&&item.publishAttempt?.status==='unknown');
    if(uncertain)throw fail('该账号有发布结果待确认的任务，请先检查小红书并处理该任务');
    const browserConnected=Boolean(browserPublisher?.status(user.id).connected);
    if(!browserConnected)throw fail('浏览器助手未连接，请打开已配对的浏览器后重试');
    if(r.published&&input.republishConfirmed!==true)return r;
    if(!r.confirmedPlan||r.status!=='done'||input.confirmed!==true)throw fail('请先完成图文并确认本次发布');
    if(r.creationMode==='poster'&&/待补充|待确认|请填写|TBD/i.test([r.note.title,r.note.body,...r.note.pages.map(p=>p.heading+' '+p.body)].join('\n')))throw fail('海报仍有待补充信息，请填写真实内容并重新审核后发布');
    if([...r.note.title].length>20||[...r.note.body].length>1000)throw fail('标题不能超过20字，正文不能超过1000字');
    if(r.publishAttempt?.status==='unknown'&&input.retryConfirmed!==true)throw fail('上次发布结果不确定，请先在小红书检查；确认未发布后再重试');
    if(!currentReview(r)||r.review.kind!=='final')throw fail('当前成品尚未审核或修改后审核已失效，请先重新审核');
    if(!r.review.approved||r.review.blockingIssues.length)throw fail('审核发现必须修改的问题，请按审核意见修改后重新审核');
    const pages=r.note.pages.map((_,i)=>r.publishPages?.[i]);
    const fs=require('node:fs');
    if(pages.some(p=>!p||!fs.existsSync(tools.assetPath(p))))throw fail('发布图片缺失，请重新准备图片');
    const event={label:'审核发布专员 · 浏览器自动化发布',status:'running',at:new Date().toISOString(),cost:0,activity:[{message:'发布前检查通过：当前文案审核通过，图片齐全，浏览器助手已连接，用户已确认。',at:new Date().toISOString()}]};
    r.events.push(event);r.publishAttempt={status:'running',at:event.at};save(r);
    const progress=message=>{event.activity.push({message,at:new Date().toISOString()});save(r);};
    
    try{
     const result=await browserPublisher.publish(user.id,r.id,{title:r.note.title,body:r.note.body,tags:r.note.tags.map(tag=>tag.replace(/^#/,'')),images:pages.map((p,index)=>({path:tools.assetPath(p),name:`page-${index+1}.${p.name.split('.').pop()}`,type:p.mime||'image/png'}))},{onProgress:progress});
     event.status='done';event.result={message:'已收到发布成功确认'};
     r.published={at:new Date().toISOString(),result};r.publishAttempt={status:'done',at:r.published.at};
    }catch(error){
     event.status='failed';event.error=error.message;
     const uncertain=error.unknown!==false;
     r.publishAttempt={status:uncertain?'unknown':'failed',at:new Date().toISOString(),error:error.message};
     throw Object.assign(new Error(uncertain?'发布结果未能确认，请先在小红书检查，避免重复发布。'+error.message:error.message),{status:502});
    }finally{
     event.completedAt=new Date().toISOString();event.durationMs=Date.parse(event.completedAt)-Date.parse(event.at);save(r);
    }
    return r;
   };
   if(accountQueue.has(user.id)){
    const queued=owned(user.id,id,'task');
    queued.events.push({label:'小红书发布 · 等待同账号前一任务完成',status:'done',at:new Date().toISOString(),cost:0});save(queued);
   }
   const previous=accountQueue.get(user.id)||Promise.resolve();
   const operation=previous.catch(()=>{}).then(execute);
   publishing.set(id,operation);accountQueue.set(user.id,operation);
   try{return await operation;}finally{publishing.delete(id);if(accountQueue.get(user.id)===operation)accountQueue.delete(user.id);}
  }
 };
}
function mountXhs(app,{service,route}){
 const express=require('express');
 app.get('/api/xhs/profiles',route(req=>service.list(req.authUser.id,'profile')));
 app.post('/api/xhs/profiles',route(req=>service.createProfile(req.authUser)));
 app.get('/api/xhs/profiles/:id',route(req=>service.owned(req.authUser.id,req.params.id,'profile')));
 for(const [action,method] of [['talk','talk'],['confirm','confirmProfile'],['review','review']])app.post('/api/xhs/profiles/:id/'+action,route(req=>service[method](req.authUser,req.params.id,req.body||{})));
 app.get('/api/xhs/tasks',route(req=>service.list(req.authUser.id,'task',req.query.trash==='true')));
  app.post('/api/xhs/tasks',route(req=>service.createTask(req.authUser,req.body||{})));
 app.post('/api/xhs/tasks/:id/trash',route(req=>service.trash(req.authUser,req.params.id)));
 app.post('/api/xhs/tasks/:id/restore',route(req=>service.restore(req.authUser,req.params.id)));
 app.post('/api/xhs/tasks/:id/delete',route(req=>service.remove(req.authUser,req.params.id,req.body||{})));
 app.get('/api/xhs/tasks/:id',route(req=>service.owned(req.authUser.id,req.params.id,'task')));
 for(const [action,method] of [['capacity','resolveCapacity'],['rewrite-prompts','rewritePrompts'],['materials','selectMaterials'],['brief-confirm','confirmBrief'],['brief-adjust','adjustBrief'],['visual-pages-confirm','confirmVisualPages'],['copy-confirm','confirmCopy'],['copy-adjust','adjustCopy'],['budget','updateBudget'],['resume','resume'],['topic','confirmTopic'],['answer','answerBrief'],['image-text','confirmImageText'],['revise','revise'],['confirm','confirmPlan'],['image','generate'],['images','generateAll'],['reflow','reflow'],['audit','audit'],['review-skip','skipReview']])app.post('/api/xhs/tasks/:id/'+action,route(req=>service[method](req.authUser,req.params.id,req.body||{})));
 app.get('/api/xhs/tasks/:id/images/:index',(req,res)=>{try{const a=service.image(req.authUser,req.params.id,req.params.index);res.type(a.mime).sendFile(a.path);}catch{res.status(404).send('图片不存在');}});
 app.get('/api/xhs/tasks/:id/poster-assets/:kind',(req,res)=>{try{const a=service.posterAsset(req.authUser,req.params.id,req.params.kind);res.type(a.mime).sendFile(a.path);}catch{res.status(404).send('图片不存在');}});
 app.post('/api/xhs/tasks/:id/poster-settings',route(req=>service.posterSettings(req.authUser,req.params.id,req.body||{})));
 app.delete('/api/xhs/tasks/:id/poster-assets/:kind',route(req=>service.removePosterAsset(req.authUser,req.params.id,req.params.kind)));
 app.post('/api/xhs/tasks/:id/poster-assets/:kind',express.raw({type:['image/png','image/jpeg'],limit:'3mb'}),route(req=>service.uploadPosterAsset(req.authUser,req.params.id,req.params.kind,req.body,req.headers['content-type'])));
 app.get('/api/xhs/publisher/status',route(req=>service.publisherStatus(req.authUser)));
 app.get('/api/xhs/analysis/status',route(req=>service.analysisStatus(req.authUser)));
 app.get('/api/xhs/analysis/login-progress',route(req=>service.analysisLoginProgress(req.authUser)));
 app.get('/api/xhs/analysis/qrcode',route(req=>service.analysisQrcode(req.authUser)));
 app.post('/api/xhs/analysis/logout',route(req=>service.analysisLogout(req.authUser,req.body||{})));
 app.post('/api/xhs/tasks/:id/pages/:index',express.raw({type:'image/png',limit:'12mb'}),route(req=>service.uploadPage(req.authUser,req.params.id,req.params.index,req.body)));
 app.post('/api/xhs/tasks/:id/publish',route(req=>service.publish(req.authUser,req.params.id,req.body||{})));
 app.post('/api/xhs/tasks/:id/publish/resolve',route(req=>service.resolvePublish(req.authUser,req.params.id,req.body||{})));
}
module.exports={createXhs,mountXhs};
