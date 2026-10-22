process.once('message',async({ext,data})=>{
  try{
    const buffer=Buffer.from(data,'base64');let text;
    if(ext==='.pdf'){
      const {PDFParse}=require('pdf-parse');const parser=new PDFParse({data:buffer});
      try{const result=await parser.getText();text=result.pages.filter(p=>p.text.trim()).map(p=>`【第 ${p.num} 页】\n${p.text}`).join('\n\n');}finally{await parser.destroy();}
    }else if(ext==='.docx'){
      const mammoth=require('mammoth');
      const html=(await mammoth.convertToHtml({buffer},{convertImage:mammoth.images.imgElement(()=>Promise.resolve({src:''}))})).value;
      text=html.replace(/<h([1-6])\b[^>]*>/gi,(_,level)=>'\n\n'+'#'.repeat(Number(level))+' ').replace(/<\/h[1-6]>/gi,'\n\n').replace(/<li\b[^>]*>/gi,'\n- ').replace(/<\/(?:p|ul|ol|tr|table)>/gi,'\n\n').replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>{const code=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return code<=0x10ffff?String.fromCodePoint(code):'';}).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
    }
    else {text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}
    if(text.length>500000)throw new Error('文档过大');
    process.send({text:text.replace(/\u0000/g,'').trim()});
  }catch{process.send({error:'无法解析文档：请检查是否损坏、加密或编码不正确（TXT/Markdown 请使用 UTF-8）；扫描件暂不支持'});}
});
