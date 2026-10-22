function normalize(items,label){
 return items.filter(item=>typeof item!=='string'||item.trim()).map((item,index)=>{
  if(typeof item==='string')return item.trim();
  if(item&&typeof item==='object'&&!Array.isArray(item)){
   const problemKeys=['issue','problem','description','message','text','content','reason','问题','问题描述'];
   const hasProblem=problemKeys.some(key=>typeof item[key]==='string'&&item[key].trim());
   if(hasProblem){
    const parts=Object.entries(item).map(([key,value])=>{
     if(typeof value==='string'&&value.trim())return key+'：'+value.trim();
     if(typeof value==='number'&&Number.isFinite(value))return key+'：'+value;
     if(Array.isArray(value)&&value.every(v=>typeof v==='string'))return key+'：'+value.filter(v=>v.trim()).join('；');
     if(value!==null&&value!==undefined&&value!=='')throw Error(label+'第'+(index+1)+'项包含无法读取的字段 '+key+'，请返回文字说明');
     return '';
    }).filter(Boolean);return parts.join('；');
   }
  }
  const type=item===null?'null':Array.isArray(item)?'array':typeof item;
  const error=new Error(label+'第'+(index+1)+'项格式不正确（'+type+'），请返回具体问题的文字，不要返回空对象或null');
  error.diagnostic={stage:'schema_validation',field:label,index,type,keys:item&&typeof item==='object'?Object.keys(item).slice(0,20):[]};throw error;
 });
}
module.exports={normalize};
