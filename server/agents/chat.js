const chatTools=require('./chat-tools');
const {TIKHUB_TOOLS}=require('./tikhub');
const {simpleReply}=require('./chat-intent');
const {randomUUID}=require('crypto');
const {EXPERT_TOOLS}=require('./registry');
const fail=message=>Object.assign(new Error(message),{status:400});
function createChat({db,billing,tools,knowledge,engine,publisher,memoryAdvisor,memory}){
  db.exec('CREATE TABLE IF NOT EXISTS agent_chats(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,updated_at TEXT NOT NULL,payload TEXT NOT NULL)');
  const active=new Map();
  const save=chat=>{chat.updatedAt=new Date().toISOString();db.prepare('INSERT INTO agent_chats VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload').run(chat.id,chat.userId,chat.updatedAt,JSON.stringify(chat));return chat;};
  const owned=(userId,id)=>{const row=db.prepare('SELECT payload FROM agent_chats WHERE id=? AND user_id=?').get(id,userId);if(!row)throw fail('会话不存在');return JSON.parse(row.payload);};
  for(const row of db.prepare('SELECT payload FROM agent_chats').all()){const c=JSON.parse(row.payload);let changed=false;if(c.status==='running'){c.status='idle';for(const m of c.messages)if(['queued','running'].includes(m.status)){m.status='failed';m.error='服务重启，未完成回复已停止，预留积分已退回';}changed=true;}if(c.knowledgeIds!==null){c.knowledgeIds=null;changed=true;}if(changed)db.prepare('UPDATE agent_chats SET payload=? WHERE id=?').run(JSON.stringify(c),c.id);}
  const append=(chat,expert,body)=>{const message={id:randomUUID(),expert,at:new Date().toISOString(),...body};chat.messages.push(message);save(chat);return message;};
  async function run(user,chat,input,reservations,controller){
    const signal=controller.signal;
    let used=0,extraSpent=0,tikhubCalls=0,imageCalls=0;
    const tikhubLimit=3,tikhubQueries=new Set();
    const peerReplies=[];
    try{
      const leader=chat.platform==='xiaohongshu'?'xhs_coach':'chief';
      const queue=input.experts.length?[...input.experts]:[leader];
      for(let i=0;i<queue.length;i++){
        if(signal.aborted)break;
        const expert=queue[i],reservation=reservations[used++];let initialSettled=false;
        const message=append(chat,expert,{status:'running',text:'',activity:[],sources:[],cost:0});
        try{
          const recent=chat.messages.filter(m=>m.text&&m.status!=='failed').slice(-24).map(m=>({expert:m.expert,text:m.text.slice(0,4000)}));
          const directReply=simpleReply(input.text);
          const previousToolActivity=directReply?chat.messages.filter(m=>m.expert!=='user'&&m.id!==message.id).slice(-4).map(m=>({expert:m.expert,at:m.at,activity:(m.activity||[]).filter(a=>/执行中|已完成|失败：|请求次数/.test(a.message)).slice(-20)})):[];
          const context={query:input.text,directReply,previousToolActivity,conversation:recent,peerReplies:[...peerReplies],knowledgeIds:chat.knowledgeIds,allowInvite:!directReply&&input.experts.length===0&&expert===leader,toolResults:[]};
          const within=work=>tools.withUser(user,()=>tools.withKnowledge(sources=>{message.sources=[...new Map([...(message.sources||[]),...sources].map(s=>[s.documentId+':'+s.chunk,s])).values()];save(chat);},()=>tools.withProgress(activity=>{message.activity.push({message:activity,at:new Date().toISOString()});save(chat);},()=>tools.withCancellation?tools.withCancellation(signal,work):work())));
          const activity=(name,status)=>{message.activity.push({message:name+' · '+status,at:new Date().toISOString()});save(chat);};
          const paid=async(cost,work)=>{
            const r=cost?billing.reserveCredits(user.id,cost,'agent_chat_tool'):null;
            try{const result=await work();if(r)billing.settleCredits(r,true);extraSpent+=cost;message.cost+=cost;save(chat);return result;}
            catch(e){if(r)billing.settleCredits(r,false);throw e;}
          };
          let answer,finishTools=directReply;
          for(let round=0;round<=20;round++){
            signal.throwIfAborted();
            const readiness=tools.skillReadiness?.(user)||{};
            const availableTools=round<20&&!finishTools?chatTools.allowed(expert,input.toolOptions).filter(tool=>readiness[tool]!==false&&(!['image','body_image'].includes(tool)||imageCalls===0)&&(!TIKHUB_TOOLS.includes(tool)||tikhubCalls<tikhubLimit)&&(
              TIKHUB_TOOLS.includes(tool)?tools.skillEnabled?.(user.id,expert,'xhs_analyst--tikhub')!==false:
              ['trending_insight','trending_report','body_image'].includes(tool)?tools.skillEnabled?.(user.id,expert,({trending_insight:'research--trending-insight',trending_report:'research--report',body_image:'visual--body'}[tool]))!==false:
              tool==='poster_plan'?(tools.skillEnabled?.(user.id,expert,'visual--activity-poster')!==false||tools.skillEnabled?.(user.id,expert,'visual--product-poster')!==false):
              tool==='search'&&['xhs_coach','xhs_designer'].includes(expert)?tools.skillEnabled?.(user.id,expert,`${expert}--tavily`)!==false:true
            )):[];
            const catalog=availableTools.some(t=>['image','format'].includes(t))?tools.catalog():{};
            const request={...context,availableTools,imageBudget:{limit:1,used:imageCalls,remaining:1-imageCalls},tikhubBudget:{limit:tikhubLimit,used:tikhubCalls,remaining:tikhubLimit-tikhubCalls},coverStyles:catalog.covers,layoutStyles:catalog.layouts};
            const generate=()=>within(()=>tools.text('chat_'+expert,request));
            answer=await (round===0?generate():paid(1,generate));
            if(round===0){billing.settleCredits(reservation,true);initialSettled=true;message.cost+=1;save(chat);}
            signal.throwIfAborted();
            if(!answer.toolCall){const required=chatTools.required(expert,input.text,availableTools,round);if(required)answer={...answer,toolCall:required};}
            if(!answer.toolCall)break;
            if(!availableTools.includes(answer.toolCall.name)){answer={reply:'当前请求的工具不在本轮允许范围内，请调整授权或转为创作任务。',invite:[],brief:''};break;}
            const call=answer.toolCall,label=chatTools.LABEL[call.name],isImage=['image','body_image'].includes(call.name);
            let imageNotice='';
            try{
              const args=chatTools.validate(expert,call,input.toolOptions);
              if(call.name==='poster_plan'&&tools.skillEnabled?.(user.id,expert,args.category==='产品分享'?'visual--product-poster':'visual--activity-poster')===false)throw new Error('对应海报技能已停用');
              if(['trending_insight','trending_report','poster_plan'].includes(call.name)&&context.toolResults.some(r=>r.name===call.name)){finishTools=true;throw new Error('本轮已调用该工具，请先使用已有结果或说明失败原因');}
              const cost=chatTools.cost(call.name,args);
              if(TIKHUB_TOOLS.includes(call.name)&&!/(热门|爆款|高赞|高收藏|对标|TikHub|搜索.{0,12}(笔记|账号|博主)|找.{0,12}(笔记|账号|博主)|账号详情|笔记详情|拆解.{0,8}笔记)/.test(input.text))throw new Error('仅在用户明确要求公开热点、对标或指定详情时调用 TikHub');
              if(TIKHUB_TOOLS.includes(call.name)){
                const key=JSON.stringify([call.name,args.kind,args.keyword?.toLocaleLowerCase().replace(/\s+/g,' '),args.sort,args.days,args.userId,args.noteId]);
                if(tikhubQueries.has(key)){finishTools=true;throw new Error('本轮已搜索相同条件，不再重复请求 TikHub。请根据已有结果回答并说明缺失数据');}
                tikhubQueries.add(key);tikhubCalls++;
                activity('TikHub 请求次数',`${tikhubCalls}/${tikhubLimit}`);
              }
              if(isImage){
                if(imageCalls>=1)throw new Error('本条消息最多生成一张图片，请发新消息继续');
                imageCalls++;
                const introduction=String(answer.reply||'').trim();
                imageNotice=introduction&&!/已(?:经)?生成|生成完成/.test(introduction)?introduction+'\n本次只生成 1 张图片。':`我会按以下风格与画面描述生成 1 张${call.name==='body_image'?'正文配图':'图片'}：${args.prompt}`;
                message.text=imageNotice;save(chat);
              }
              if(call.name.startsWith('xhs_')&&publisher?.ensureConnected){activity(label,'检查分析账号连接状态');await within(()=>publisher.ensureConnected());}
              activity(label,'执行中');
              const result=await paid(cost,()=>within(()=>chatTools.execute({tools,knowledge,publisher,user,chat,expert,call,args})));
              let feedback=result;
              if(call.name==='search')message.webSources=[...(message.webSources||[]),...result];
              if(call.name==='knowledge')message.sources=result;
              if(result.kind){
                const {data,summary,...artifact}=result;const asset={...artifact,id:randomUUID()};asset.url='/api/chats/'+chat.id+'/artifacts/'+asset.id;
                message.artifacts=[...(message.artifacts||[]),asset];feedback={kind:asset.kind,url:asset.url,styleId:asset.styleId,data,summary};
              }
              context.toolResults.push({name:call.name,status:'done',result:feedback});activity(label,'已完成');
              if(isImage){answer={reply:imageNotice+'\n\n已生成 1 张图片。需要调整或再生成一张，请发送新的要求。',invite:[],brief:''};break;}
              if(TIKHUB_TOOLS.includes(call.name)&&tikhubCalls>=tikhubLimit){finishTools=true;activity('TikHub','已达到本轮 3 次上限，使用已有结果总结');}
            }catch(error){if(error.code==='XHS_CONNECTION_REQUIRED'){activity(label,'需要连接：'+error.message);answer={reply:error.message,invite:[],brief:''};finishTools=true;break;}if(TIKHUB_TOOLS.includes(call.name)||(call.name==='xhs_profile'&&/参数无效/.test(error.message)))finishTools=true;context.toolResults.push({name:call.name,status:'failed',error:error.message});activity(label,'失败：'+error.message);if(isImage){answer={reply:(imageNotice?imageNotice+'\n\n':'')+'本次图片未生成：'+error.message+'。本轮不会自动重试，请调整要求后重新发送。',invite:[],brief:''};break;}} 
          }
          const hasChart=message.artifacts?.some(asset=>asset.kind==='chart');
          signal.throwIfAborted();
          message.text=hasChart&&/```(?:html|css|javascript|js)?[\s\S]*?```/i.test(answer.reply)?'已根据本次实时读取到的公开数据生成 HTML 图表，请在下方直接查看。未在公开接口返回的指标不会补造。':answer.reply;message.status='done';
          peerReplies.push({expert,text:answer.reply});
          if(expert==='chief'&&answer.brief)message.brief=answer.brief;
          if(!directReply&&input.experts.length===0&&expert===leader)queue.push(...answer.invite.filter(e=>Object.hasOwn(EXPERT_TOOLS,e)&&e.startsWith('xhs_')===(chat.platform==='xiaohongshu')&&!queue.includes(e)).slice(0,2));
        }catch(error){if(!initialSettled)billing.settleCredits(reservation,false);message.status=signal.aborted?'stopped':'failed';message.error=signal.aborted?'已停止回复':error.message;}
        save(chat);
      }
    }finally{
      for(const r of reservations.slice(used))billing.settleCredits(r,false);
      chat.status='idle';save(chat);active.delete(user.id);
    }
  }
  return {owned,
    undoMemory(user,id,messageId){const chat=owned(user.id,id),message=chat.messages.find(m=>m.id===messageId&&m.expert==='user');if(!message?.memory||message.memory.action!=='saved'||!memory)throw fail('这条消息没有可撤销的新记忆');const item=memory.list(user.id).find(m=>m.id===message.memory.id);if(item&&item.sourceRef!==`chat:${chat.id}:message:${message.id}`)throw fail('这条记忆已被修改，请在记忆页面管理');if(item)memory.remove(user.id,item.id);delete message.memory;return save(chat);},
    stop(user,id){const chat=owned(user.id,id),current=active.get(user.id);if(current?.id===id)current.controller.abort();return owned(user.id,id);},
    artifact(user,id,assetId){const c=owned(user.id,id);const a=c.messages.flatMap(m=>m.artifacts||[]).find(a=>a.id===assetId);if(!a)throw fail('交付文件不存在');return a.kind==='image'?{...a,path:tools.assetPath(a)}:a;},
    list(userId,query=''){const needle=String(query||'').trim().toLocaleLowerCase().slice(0,100);return db.prepare('SELECT payload FROM agent_chats WHERE user_id=? ORDER BY updated_at DESC').all(userId).map(r=>{const c=JSON.parse(r.payload),last=[...c.messages].reverse().find(m=>m.text),match=needle?[...c.messages].reverse().find(m=>String(m.text||'').toLocaleLowerCase().includes(needle)):null;if(needle&&!c.name.toLocaleLowerCase().includes(needle)&&!match)return null;return {id:c.id,name:c.name,status:c.status,platform:c.platform||'wechat',updatedAt:c.updatedAt,preview:(match||last)?.text?.slice(0,80)||'还没有消息',matchMessageId:match?.id||null};}).filter(Boolean);},
    create(userId,input={}){if(this.list(userId).length>=100)throw fail('最多保留 100 个会话，请删除不需要的会话');return save({id:randomUUID(),userId,platform:input.platform==='xiaohongshu'?'xiaohongshu':'wechat',name:input.platform==='xiaohongshu'?'小红书工作群聊':'新的工作群聊',status:'idle',knowledgeIds:null,messages:[]});},
    update(userId,id,input){const chat=owned(userId,id);if(chat.status==='running')throw fail('请等待本轮回复完成');if(input.name!==undefined){const name=String(input.name).trim();if(!name)throw fail('会话名称不能为空');chat.name=name.slice(0,80);chat.autoTitle=false;}return save(chat);},
    remove(userId,id){const chat=owned(userId,id);if(chat.status==='running')throw fail('请等待本轮回复完成');db.prepare('DELETE FROM agent_chats WHERE id=? AND user_id=?').run(id,userId);},
    send(user,id,input){const chat=owned(user.id,id);const requestId=String(input.requestId||'');if(!/^[\w-]{8,80}$/.test(requestId))throw fail('发送标识无效');if(chat.messages.some(m=>m.requestId===requestId))return chat;
      if(active.has(user.id)||chat.status==='running')throw fail('请等待本轮群聊回复完成');
      const text=String(input.text||'').trim();if(!text||text.length>6000)throw fail('请输入 1–6000 字消息');
      if(!Array.isArray(input.experts)||input.experts.some(e=>!Object.hasOwn(EXPERT_TOOLS,e)||e.startsWith('xhs_')!==(chat.platform==='xiaohongshu')))throw fail('请选择有效专家');
      const experts=[...new Set(input.experts)];const count=experts.length||3;
      const toolOptions={enabled:true,images:true};
      if(chat.messages.length>500)throw fail('会话已满，请新建会话继续');
      const reservations=[];try{for(let i=0;i<count;i++)reservations.push(billing.reserveCredits(user.id,1,'agent_chat'));}catch(error){for(const r of reservations)billing.settleCredits(r,false);throw error;}
      chat.status='running';if(!chat.messages.length&&chat.autoTitle!==false)chat.name=text.slice(0,35);
      const userMessage=append(chat,'user',{text,status:'done',requestId,mentions:experts,memoryReviewPending:Boolean(memoryAdvisor&&!user.isGuest)});
      if(memoryAdvisor&&!user.isGuest)void memoryAdvisor.consider(user,{text,platform:chat.platform,expert:experts.length===1?experts[0]:'shared',source:'工作群聊',sourceRef:`chat:${chat.id}:message:${userMessage.id}`}).then(result=>{if(['saved','updated','suggested'].includes(result.action))userMessage.memory={action:result.action,content:result.content,id:result.id};}).catch(error=>console.warn('[记忆判断失败]',error.message)).finally(()=>{userMessage.memoryReviewPending=false;save(chat);});
      const controller=new AbortController();active.set(user.id,{id,controller});
      void run(user,chat,{text,experts,toolOptions},reservations,controller).catch(()=>{active.delete(user.id);});return owned(user.id,id);
    },
    createTask(user,id,input){const chat=owned(user.id,id);if(chat.status==='running')throw fail('请等待本轮回复完成');const message=chat.messages.find(m=>m.id===input.messageId&&m.expert==='chief'&&m.brief);if(!message)throw fail('请先让总编整理创作简报');if(message.taskId)return engine.owned(message.taskId,user.id);if(input.confirmed!==true)throw fail('请确认创建创作任务');const brief=String(input.brief||message.brief).trim();const task=engine.create(user,{brief,budget:input.budget,useSearch:input.useSearch===true,knowledgeIds:chat.knowledgeIds});message.taskId=task.id;save(chat);return task;}
  };
}
function mountChat(app,{chat,route}){
  app.get('/api/chats/:id/artifacts/:assetId',(req,res)=>{
    try{
      const a=chat.artifact(req.authUser,req.params.id,req.params.assetId);
      if(a.kind==='poster')return res.json({success:true,data:{plan:a.plan,input:a.input}});
      const download=req.query.download==='1';
      const title=String(a.title||(a.kind==='image'?'群聊图片':a.kind==='chart'?'数据图表':'群聊报表')).replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').slice(0,80).trim()||'群聊成果';
      if(a.kind==='image'){
        const ext=({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}[a.mime]||'png');
        if(download)return res.download(a.path,title+'.'+ext,error=>{if(error&&!res.headersSent)res.status(404).send('文件不存在');});
        return res.type(a.mime).sendFile(a.path);
      }
      if(!['html','chart'].includes(a.kind)||typeof a.html!=='string')return res.status(404).send('文件不存在');
      res.set('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src https: data:");
      if(download)res.attachment(title+'.html');
      res.type('html').send(a.html);
    }catch{res.status(404).send('文件不存在');}
  });
  app.get('/api/chats',route(req=>chat.list(req.authUser.id,req.query.query)));
  app.post('/api/chats',route(req=>chat.create(req.authUser.id,req.body||{})));
  app.get('/api/chats/:id',route(req=>chat.owned(req.authUser.id,req.params.id)));
  app.post('/api/chats/:id/update',route(req=>chat.update(req.authUser.id,req.params.id,req.body||{})));
  app.post('/api/chats/:id/delete',route(req=>{chat.remove(req.authUser.id,req.params.id);return {};}));
  app.post('/api/chats/:id/messages',route(req=>chat.send(req.authUser,req.params.id,req.body||{})));
  app.post('/api/chats/:id/stop',route(req=>chat.stop(req.authUser,req.params.id)));
  app.post('/api/chats/:id/messages/:messageId/memory/undo',route(req=>chat.undoMemory(req.authUser,req.params.id,req.params.messageId)));
  app.post('/api/chats/:id/task',route(req=>chat.createTask(req.authUser,req.params.id,req.body||{})));
}
module.exports={createChat,mountChat};
