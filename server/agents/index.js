const { createStore } = require('./store');
const { createEngine } = require('./engine');
const { createTools } = require('./tools');
const fs = require('node:fs');

function mountAgents(app, deps) {
  const store = createStore(deps.billing.db);
  const memory = require('./memory').createMemoryStore(deps.billing.db);
  const knowledge=require('./knowledge').createKnowledge(deps.billing.db);knowledge.recover();
  const skillModule=require('./skills');
  const skills=skillModule.createSkills(deps.billing.db,deps.dataDir);
  const tools = createTools({...deps,memory,knowledge,skills});
  const memoryAdvisor=require('./memory-advisor').createMemoryAdvisor({memory,tools,getTextConfig:deps.getTextConfig});
  const engine = createEngine({ store, tools, billing: deps.billing,memoryAdvisor });
  const cleanupTask=task=>{const files=new Set();const walk=value=>{if(!value||typeof value!=='object')return;if(typeof value.name==='string'){try{files.add(tools.assetPath(value));}catch{}}for(const child of Object.values(value))walk(child);};walk(task);for(const file of files)fs.rmSync(file,{force:true});};
  const purgeExpired=userId=>{const cutoff=Date.now()-30*24*60*60*1000;for(const task of store.list(userId,true))if(Date.parse(task.deletedAt)<cutoff){cleanupTask(task);store.remove(task.id,userId);}};
  // Covers the narrow crash window between reserving credits and saving a step.
  for (const row of deps.billing.db.prepare("SELECT reservation_id reservationId,user_id userId,cost,feature FROM usage_records WHERE status='reserved' AND feature LIKE 'agent_%'").all()) deps.billing.settleCredits(row, false);
  const route = handler => async (req, res) => {
    try { res.json({ success: true, data: await handler(req) }); }
    catch (error) { res.status(error.status || 400).json({ success: false, error: error.message }); }
  };
  const browserModule=require('./browser-publisher');
  const browserPublisher=browserModule.createBrowserPublisher(deps.billing.db);
  browserModule.mountBrowserPublisher(app,{publisher:browserPublisher,route,dataDir:deps.dataDir});
  if (process.env.PIXELMANGO_EXTENSION) {
    const extensionPath = require('node:path').resolve(process.env.PIXELMANGO_EXTENSION);
    require(extensionPath).mount(app, deps, route);
  }
  const xhs=require('./xiaohongshu');
  xhs.mountXhs(app,{service:xhs.createXhs({db:deps.billing.db,tools,billing:deps.billing,publisher:deps.xhsPublisher,browserPublisher,memoryAdvisor}),route});
  require('./toolkit').mountToolkit(app,{deps,engine,memory,tools,route});
  require('./knowledge').mountKnowledge(app,{knowledge,route});
  skillModule.mountSkills(app,{skills,route,ready:user=>tools.skillReadiness(user)});
  const chat=require('./chat').createChat({db:deps.billing.db,billing:deps.billing,tools,knowledge,engine,publisher:deps.xhsPublisher,memoryAdvisor,memory});
  require('./chat').mountChat(app,{chat,route});
  app.get('/api/agents/config', route(req => ({ experts: engine.experts, styles:tools.catalog(), services: tools.availability(req.authUser), credits: deps.billing.wallet(req.authUser.id).balance })));
  app.get('/api/agents/tasks', route(req => {purgeExpired(req.authUser.id);return store.list(req.authUser.id,req.query.trash==='true').map(t => ({ id: t.id, brief: t.brief, title: t.artifacts.article?.title || t.artifacts.topic?.title || t.brief.slice(0, 32), status: t.status, spent: t.spent, updatedAt: t.updatedAt, deletedAt:t.deletedAt }));}));
  app.post('/api/agents/tasks', route(req => engine.create(req.authUser, req.body || {})));
  app.post('/api/agents/tasks/:id/trash',route(req=>{const task=store.get(req.params.id,req.authUser.id);if(!task)throw Object.assign(new Error('任务不存在'),{status:404});if(['running','stopping','publishing'].includes(task.status))throw new Error('请先等待任务完成或暂停后再删除');return store.trash(task.id,req.authUser.id);}));
  app.post('/api/agents/tasks/:id/restore',route(req=>{const task=store.restore(req.params.id,req.authUser.id);if(!task)throw Object.assign(new Error('任务不存在'),{status:404});return task;}));
  app.post('/api/agents/tasks/:id/delete',route(req=>{if(req.body?.confirmed!==true)throw new Error('请确认永久删除');const task=store.get(req.params.id,req.authUser.id);if(!task?.deletedAt)throw new Error('只能永久删除回收站中的任务');cleanupTask(task);store.remove(task.id,req.authUser.id);return {id:task.id};}));
  app.get('/api/agents/tasks/:id', route(req => engine.owned(req.params.id, req.authUser.id)));
  app.post('/api/agents/tasks/:id/intake',route(req=>engine.intake(req.authUser,req.params.id,req.body||{})));
  app.post('/api/agents/tasks/:id/brief-preview',route(req=>engine.briefPreview(req.authUser,req.params.id)));
  app.post('/api/agents/tasks/:id/brief-back',route(req=>engine.briefBack(req.authUser,req.params.id)));
  app.post('/api/agents/tasks/:id/confirm-brief',route(req=>engine.confirmBrief(req.authUser,req.params.id,req.body||{})));
  app.post('/api/agents/tasks/:id/topic', route(req => engine.topic(req.authUser, req.params.id, req.body?.index)));
  app.post('/api/agents/tasks/:id/resume', route(req => engine.resume(req.authUser, req.params.id, req.body?.budget)));
  app.post('/api/agents/tasks/:id/stop', route(req => engine.stop(req.authUser, req.params.id)));
  app.post('/api/agents/tasks/:id/revise', route(req => engine.revise(req.authUser, req.params.id, req.body?.feedback)));
  app.post('/api/agents/tasks/:id/publish', route(req => engine.publish(req.authUser, req.params.id, req.body?.confirmed)));
  app.post('/api/agents/tasks/:id/reconcile', route(req => engine.reconcile(req.authUser, req.params.id, req.body || {})));
  app.get('/api/agents/tasks/:id/body-images/:imageId',async(req,res)=>{
    try{
      const task=engine.owned(req.params.id,req.authUser.id);
      const image=require('./article-images').inspect(task.artifacts.html||'').images.find(i=>i.id===req.params.imageId);
      if(!image)return res.status(404).end();
      const src=image.html.match(/\bsrc="([^"]+)"/)?.[1]?.replace(/&amp;/g,'&');
      const url=new URL(src);
      if(url.protocol!=='https:'||url.port||url.username||url.password||!/(^|\.)(qpic\.cn|qlogo\.cn)$/.test(url.hostname))throw new Error('无效的正文图片地址');
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000),headers:{Referer:'https://mp.weixin.qq.com/','User-Agent':'Mozilla/5.0'}});
      const type=response.headers.get('content-type')||'';
      if(!response.ok||!/^image\/(png|jpeg|webp|gif)(;|$)/i.test(type))throw new Error('正文图片加载失败');
      const reader=response.body.getReader(),chunks=[];let size=0;
      for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>10*1024*1024){await reader.cancel();throw new Error('图片文件过大');}chunks.push(Buffer.from(value));}
      res.set({'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}).send(Buffer.concat(chunks));
    }catch(error){res.status(error.status||400).json({success:false,error:error.message});}
  });
  app.get('/api/agents/tasks/:id/image-editor',route(req=>engine.imageEditor(req.authUser,req.params.id)));
  app.post('/api/agents/tasks/:id/images',route(req=>engine.editImage(req.authUser,req.params.id,req.body||{})));
  app.get('/api/agents/tasks/:id/layout-preview',route(req=>engine.previewLayout(req.authUser,req.params.id,req.query.style)));
  app.post('/api/agents/tasks/:id/delivery',route(req=>engine.changeDelivery(req.authUser,req.params.id,req.body||{})));
  app.get('/api/agents/tasks/:id/cover', (req, res) => {
    try {
      const task = engine.owned(req.params.id, req.authUser.id);
      const cover = Object.values(task.steps).map(s => s.result).find(result => result?.url && result.url.endsWith(`revision=${req.query.revision}`));
      if (!cover) return res.status(404).json({ success: false, error: '封面尚未生成' });
      res.type(cover.mime).sendFile(tools.assetPath(cover));
    } catch { res.status(404).json({ success: false, error: '封面不存在' }); }
  });
  return engine;
}
module.exports = { mountAgents };
