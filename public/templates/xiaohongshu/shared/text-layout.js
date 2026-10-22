(function(root){
 function lines(c,text,width){const out=[];let row='';for(const char of Array.from(String(text||''))){if(char==='\n'){out.push(row);row='';}else if(row&&c.measureText(row+char).width>width){if(/[，。！？；：、）】》”’]/u.test(char)&&row.length>1){const chars=Array.from(row),last=chars.pop();out.push(chars.join(''));row=last+char;}else{out.push(row);row=char;}}else row+=char;}out.push(row);return out;}
 function fit(c,text,box,{size=42,min=24,bold=false,lineHeight=1.45,family='"Microsoft YaHei", sans-serif'}={}){const [x,y,w,h]=box;for(let n=size;n>=min;n-=2){c.font=(bold?'bold ':'')+n+'px '+family;const rows=lines(c,text,w),line=n*lineHeight;if(rows.length*line<=h)return {rows,line,font:c.font,x,y};}return null;}
 function draw(c,fitted){c.font=fitted.font;fitted.rows.forEach((row,i)=>c.fillText(row,fitted.x,fitted.y+(i+1)*fitted.line));}
 function groups(text,count){const pieces=String(text).split(/(?<=\n|。|；|！|？)/u).filter(Boolean),result=Array(count).fill('');if(pieces.length<count){pieces.forEach((part,i)=>result[i]=part);}else{let i=0;for(const part of pieces){result[Math.min(count-1,Math.floor(i*count/pieces.length))]+=part;i++;}}return result;}
 const api={lines,fit,draw,groups};if(typeof module==='object'&&module.exports)module.exports=api;else root.xhsTextLayout=api;
})(typeof window==='undefined'?globalThis:window);
