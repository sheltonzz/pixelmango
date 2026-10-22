const {randomUUID,createHash}=require('crypto');
const {fork}=require('child_process');
const path=require('path');
const multer=require('multer');
const {EXPERT_TOOLS}=require('./registry');
const fail=message=>Object.assign(new Error(message),{status:400});
const {INDEX_VERSION,terms,chunks}=require('./knowledge-chunks');
function parseFile(file){return new Promise((resolve,reject)=>{
  const child=fork(path.join(__dirname,'knowledge-parser.js'),[],{execArgv:['--max-old-space-size=192'],stdio:['ignore','ignore','ignore','ipc']});
  const timer=setTimeout(()=>{child.kill();reject(fail('文档解析超时，请拆分文件后重试'));},30000);
  child.once('error',error=>{clearTimeout(timer);reject(error);});
  child.once('exit',()=>{clearTimeout(timer);reject(fail('文档解析失败，文件可能损坏、加密或过大'));});
  child.once('message',result=>{clearTimeout(timer);child.kill();result.error?reject(fail(result.error)):resolve(result.text);});
  child.send({ext:path.extname(file.originalname).toLowerCase(),data:file.buffer.toString('base64')});
});}
function createKnowledge(db){
  db.exec('CREATE TABLE IF NOT EXISTS agent_documents(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,updated_at TEXT NOT NULL,payload TEXT NOT NULL)');
  db.exec(`CREATE TABLE IF NOT EXISTS agent_document_chunks(document_id TEXT NOT NULL,chunk_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(document_id,chunk_index));
    CREATE VIRTUAL TABLE IF NOT EXISTS agent_knowledge_search USING fts5(document_id UNINDEXED,chunk_index UNINDEXED,body,heading,title);`);
  const hash=doc=>createHash('sha256').update(JSON.stringify([INDEX_VERSION,doc.status,doc.version,doc.name,doc.text])).digest('hex');
  const clearIndex=id=>{db.prepare('DELETE FROM agent_document_chunks WHERE document_id=?').run(id);db.prepare('DELETE FROM agent_knowledge_search WHERE document_id=?').run(id);};
  const save=doc=>{
    const signature=hash(doc),rebuild=signature!==doc.indexHash;db.exec('SAVEPOINT knowledge_save');
    try{
      if(rebuild){clearIndex(doc.id);const parts=doc.status==='ready'?chunks(doc.text):[];const put=db.prepare('INSERT INTO agent_document_chunks VALUES(?,?,?)'),index=db.prepare('INSERT INTO agent_knowledge_search(document_id,chunk_index,body,heading,title) VALUES(?,?,?,?,?)');
        for(const c of parts){put.run(doc.id,c.index,JSON.stringify(c));index.run(doc.id,c.index,terms(c.text).join(' '),terms(c.headingPath.join(' ')).join(' '),terms(doc.name).join(' '));}
        doc.chunkCount=parts.length;doc.indexHash=signature;doc.indexVersion=INDEX_VERSION;
      }
      doc.updatedAt=new Date().toISOString();db.prepare('INSERT INTO agent_documents VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload').run(doc.id,doc.userId,doc.updatedAt,JSON.stringify(doc));db.exec('RELEASE knowledge_save');return doc;
    }catch(error){db.exec('ROLLBACK TO knowledge_save');db.exec('RELEASE knowledge_save');throw error;}
  };
  const all=userId=>db.prepare('SELECT payload FROM agent_documents WHERE user_id=? ORDER BY updated_at DESC').all(userId).map(r=>JSON.parse(r.payload));
  const owned=(userId,id)=>{const row=db.prepare('SELECT payload FROM agent_documents WHERE id=? AND user_id=?').get(id,userId);if(!row)throw fail('文档不存在');return JSON.parse(row.payload);};
  const metadata=doc=>{const {text,userId,indexHash,...out}=doc;return {...out,characters:text?.length||0};};
  function assignments(value){if(!Array.isArray(value)||value.some(v=>v!=='shared'&&!EXPERT_TOOLS[v]))throw fail('请选择有效专家');return [...new Set(value)];}
  return {save,owned,metadata,all,
    recover(){for(const row of db.prepare('SELECT payload FROM agent_documents').all()){const doc=JSON.parse(row.payload);if(doc.status==='parsing'){doc.status='failed';doc.error='服务重启中断了解析，请上传新版本重试';save(doc);}else if(doc.indexHash!==hash(doc))save(doc);}},
    add(userId,input){if(all(userId).length>=100)throw fail('每个账号最多保存 100 份文档');return save({id:randomUUID(),userId,name:input.name.slice(0,150),category:'',experts:assignments(input.experts||[]),enabled:true,status:'parsing',version:1,text:''});},
    update(userId,id,input){const doc=owned(userId,id);if(doc.status==='parsing')throw fail('请等待文档解析完成');if(input.name!==undefined){if(!String(input.name).trim())throw fail('文档名称不能为空');doc.name=String(input.name).trim().slice(0,150);}if(input.category!==undefined)doc.category=String(input.category).slice(0,80);if(input.experts!==undefined)doc.experts=assignments(input.experts);if(input.enabled!==undefined)doc.enabled=input.enabled===true;return save(doc);},
    remove(userId,id){const doc=owned(userId,id);if(doc.status==='parsing')throw fail('请等待解析完成后删除');clearIndex(id);db.prepare('DELETE FROM agent_documents WHERE id=? AND user_id=?').run(id,userId);},
    search(userId,expert,query,ids){const tokens=terms(query).slice(0,100);if(!tokens.length)return [];
      const docs=all(userId).filter(d=>d.status==='ready'&&d.enabled&&(d.experts.includes('shared')||d.experts.includes(expert))&&(!Array.isArray(ids)||ids.includes(d.id)));if(!docs.length)return [];
      const match=tokens.map(t=>'"'+t+'"').join(' OR ');
      const rows=db.prepare(`SELECT document_id,chunk_index FROM agent_knowledge_search WHERE agent_knowledge_search MATCH ? AND document_id IN (${docs.map(()=>'?').join(',')}) ORDER BY bm25(agent_knowledge_search,0,0,1,3,2) LIMIT 5`).all(match,...docs.map(d=>d.id));
      const get=db.prepare('SELECT payload FROM agent_document_chunks WHERE document_id=? AND chunk_index=?');
      return rows.map(row=>{const doc=docs.find(d=>d.id===row.document_id),chunk=JSON.parse(get.get(row.document_id,row.chunk_index).payload);return {documentId:doc.id,name:doc.name,version:doc.version,chunk:chunk.index,headingPath:chunk.headingPath,page:chunk.page,text:chunk.text};});
    }
  };
}
function mountKnowledge(app,{knowledge,route}){
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1,fields:3}}).single('file');
  const active=new Set();
  app.get('/api/knowledge',route(req=>knowledge.all(req.authUser.id).map(knowledge.metadata)));
  app.get('/api/knowledge/:id',route(req=>knowledge.owned(req.authUser.id,req.params.id)));
  app.post('/api/knowledge/:id/update',route(req=>knowledge.metadata(knowledge.update(req.authUser.id,req.params.id,req.body||{}))));
  app.post('/api/knowledge/:id/delete',route(req=>{knowledge.remove(req.authUser.id,req.params.id);return {};}));
  app.post('/api/knowledge/upload',(req,res)=>{
    if(req.authUser.isGuest)return res.status(403).json({success:false,error:'请注册正式账户后上传知识库文档'});
    if(active.has(req.authUser.id))return res.status(409).json({success:false,error:'已有文档正在解析，请稍候'});
    active.add(req.authUser.id);
    req.once('aborted',()=>active.delete(req.authUser.id));
    upload(req,res,error=>{
      if(error){active.delete(req.authUser.id);return res.status(400).json({success:false,error:'上传失败：文件上限 8MB，每次一份'});}
      let doc;
      try{
        if(!req.file||!['.pdf','.docx','.txt','.md'].includes(path.extname(req.file.originalname).toLowerCase()))throw fail('仅支持 PDF、DOCX、TXT、Markdown');
        if(req.body.replaceId){doc=knowledge.owned(req.authUser.id,req.body.replaceId);doc={...doc,status:'parsing',error:'',text:'',version:doc.version+1};knowledge.save(doc);}
        else doc=knowledge.add(req.authUser.id,{name:Buffer.from(req.file.originalname,'latin1').toString('utf8'),experts:JSON.parse(req.body.experts||'[]')});
        res.json({success:true,data:knowledge.metadata(doc)});
        parseFile(req.file).then(text=>{if(!text?.trim())throw fail('没有提取到文字；扫描件暂不支持，请上传可复制文字的文档');if(text.length>500000)throw fail('文字超过 50 万字，请拆分文档');doc.text=text;doc.status='ready';knowledge.save(doc);}).catch(error=>{doc.status='failed';doc.error=error.message;knowledge.save(doc);}).finally(()=>active.delete(req.authUser.id));
      }catch(error){active.delete(req.authUser.id);res.status(400).json({success:false,error:error.message});}
    });
  });
}
module.exports={createKnowledge,mountKnowledge,terms,chunks,parseFile};
