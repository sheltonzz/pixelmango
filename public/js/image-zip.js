// Store PNG files without recompressing them. ZIP offsets and checksums allow
// one download instead of asking the browser to allow multiple downloads.
(function(root){
  function createImageZip(files){
    const chunks=[],directory=[];let offset=0,directorySize=0;
    for(const file of files){
      const name=new TextEncoder().encode(file.name),bytes=file.bytes;
      let crc=0xffffffff;
      for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
      crc=(crc^0xffffffff)>>>0;
      const header=new Uint8Array(30+name.length),h=new DataView(header.buffer);
      h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);
      h.setUint32(14,crc,true);h.setUint32(18,bytes.length,true);h.setUint32(22,bytes.length,true);h.setUint16(26,name.length,true);header.set(name,30);
      const central=new Uint8Array(46+name.length),c=new DataView(central.buffer);
      c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);
      c.setUint32(16,crc,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);central.set(name,46);
      chunks.push(header,bytes);directory.push(central);offset+=header.length+bytes.length;directorySize+=central.length;
    }
    const end=new Uint8Array(22),v=new DataView(end.buffer);
    v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,directorySize,true);v.setUint32(16,offset,true);
    return new Blob([...chunks,...directory,end],{type:'application/zip'});
  }
  if(typeof module!=='undefined')module.exports=createImageZip;else root.createImageZip=createImageZip;
})(typeof window!=='undefined'?window:this);
