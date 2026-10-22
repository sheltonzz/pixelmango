const fs=require('node:fs');
function decodePhotos(photos){
 if(!Array.isArray(photos)||photos.length<1||photos.length>9)throw new Error('请上传1–9张图片');
 let total=0;
 return photos.map(photo=>{
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(photo?.data||'');
  if(!match||match[2].length>12*1024*1024)throw new Error('请使用8MB以内的 JPG、PNG 或 WebP 图片');
  const buffer=Buffer.from(match[2],'base64'),type=match[1];total+=buffer.length;
  const valid=type==='png'?buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):type==='jpeg'?buffer[0]===255&&buffer[1]===216&&buffer[2]===255:buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP';
  if(!valid||buffer.length<20||buffer.length>8*1024*1024||total>48*1024*1024)throw new Error('图片格式无效，单张最多8MB，总计最多48MB');
  return {buffer,mime:'image/'+type,extension:type==='jpeg'?'jpg':type};
 });
}
function savePhotos(id,photos,assetPath,ownerId){
 const written=[];
 try{return photos.map((photo,i)=>{const image={name:`${id}_r${Date.now()}_a${i}.${photo.extension}`,mime:photo.mime,...(ownerId?{ownerId}:{})};fs.writeFileSync(assetPath(image),photo.buffer);written.push(image);return image;});}
 catch(error){for(const image of written)fs.rmSync(assetPath(image),{force:true});throw error;}
}
function imageInput(images,assetPath){return images.map(image=>'data:'+image.mime+';base64,'+fs.readFileSync(assetPath(image)).toString('base64'));}
module.exports={decodePhotos,savePhotos,imageInput};
