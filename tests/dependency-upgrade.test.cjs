const test=require('node:test'),assert=require('node:assert/strict');
const {Readable,Writable}=require('node:stream');
test('Multer memory uploads retain bytes and enforce configured limits',async()=>{
 const multer=require('multer');
 async function upload(max){const boundary='pm-test-boundary',body=Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--'+boundary+'--\r\n');const req=Readable.from([body]);req.headers={'content-type':'multipart/form-data; boundary='+boundary,'content-length':String(body.length)};req.method='POST';await new Promise((resolve,reject)=>multer({storage:multer.memoryStorage(),limits:{fileSize:max,files:1}}).single('file')(req,{},e=>e?reject(e):resolve()));return req.file;}
 assert.equal((await upload(1024)).buffer.toString(),'hello');await assert.rejects(upload(2),e=>e.code==='LIMIT_FILE_SIZE');
});
test('Nodemailer builds registration mail without contacting SMTP',async()=>{
 const mail=await require('nodemailer').createTransport({streamTransport:true,buffer:true}).sendMail({from:'test@example.com',to:'user@example.com',subject:'Registration code',text:'Code: 123456',html:'<p>123456</p>'});assert.match(mail.message.toString(),/123456/);assert.equal(mail.envelope.to[0],'user@example.com');
});
test('Mammoth retains DOCX text conversion',async()=>{
 const mammoth=require('mammoth'),JSZip=require('jszip'),zip=new JSZip();
 zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
 zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>像素芒果知识库测试</w:t></w:r></w:p></w:body></w:document>');
 const buffer=await zip.generateAsync({type:'nodebuffer'});const result=await mammoth.convertToHtml({buffer},{convertImage:mammoth.images.imgElement(()=>Promise.resolve({src:''}))});assert.match(result.value,/像素芒果知识库测试/);
});
