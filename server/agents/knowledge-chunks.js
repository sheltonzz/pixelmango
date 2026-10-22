const INDEX_VERSION=2;
function terms(text){
  const normalized=String(text).toLowerCase().replace(/[一二三四五六七八九十](?=[大个项步种类])/g,c=>String('一二三四五六七八九十'.indexOf(c)+1));
  return [...new Set((normalized.match(/[a-z0-9_]{2,}|[\u3400-\u9fff]{2,}/g)||[]).flatMap(t=>/[\u3400-\u9fff]/.test(t)?Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2)):[t]))];
}
function chunks(text){
  const result=[],headings=[];let page=null,section=0,block=[],blocks=[],fenced=false;
  const emit=value=>{if(value.trim())result.push({index:result.length+1,text:value.trim(),headingPath:headings.filter(Boolean),page,section});};
  function flushBlock(){if(block.length){blocks.push(block.join('\n'));block=[];}}
  function flushSection(){
    flushBlock();let current='';
    for(const value of blocks){
      if(value.length>1800){if(current){emit(current);current='';}let rest=value;while(rest.length>1800){let cut=Math.max(rest.lastIndexOf('\n',1800),rest.lastIndexOf('。',1800)+1,rest.lastIndexOf('！',1800)+1,rest.lastIndexOf('？',1800)+1);if(cut<600)cut=1800;emit(rest.slice(0,cut));rest=rest.slice(cut);}current=rest;}
      else if(current&&current.length+value.length+2>1800){emit(current);current=value;}
      else current+=(current?'\n\n':'')+value;
    }
    if(current)emit(current);blocks=[];
  }
  for(const line of String(text).replace(/\r\n?/g,'\n').split('\n')){
    if(/^\s*(```|~~~)/.test(line)){fenced=!fenced;block.push(line);continue;}
    const marker=!fenced&&line.match(/^【第\s*(\d+)\s*页】\s*$/);
    const markdown=!fenced&&line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    const plain=!fenced&&line.match(/^(第[\d一二三四五六七八九十百]+[章节篇]\s*.+|[一二三四五六七八九十]+、[^。！？]{1,60})$/);
    if(marker){flushSection();page=Number(marker[1]);continue;}
    if(markdown||plain){flushSection();const level=markdown?markdown[1].length:1;headings.length=level;headings[level-1]=(markdown?markdown[2]:plain[1]).trim();section++;continue;}
    if(!fenced&&!line.trim())flushBlock();else block.push(line);
  }
  flushSection();return result;
}
module.exports={INDEX_VERSION,terms,chunks};
