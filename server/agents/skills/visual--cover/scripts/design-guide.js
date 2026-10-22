const fs=require('node:fs');
const path=require('node:path');
const guidePath=path.resolve(__dirname,'../../../../../skills/image-gen/references/wechat-design.md');
function coverDesignGuide(){
 return '公众号封面设计参考：以下规范用于安全区、裁切、留白与可读性。当前任务为头条横版封面，保持2.35:1；实际生成尺寸由接口决定。用户明确要求与已选视觉风格优先，保持当前接口规定的 JSON 输出格式，不套用文档中的正文图或次条封面尺寸。\n\n'+fs.readFileSync(guidePath,'utf8');
}
module.exports={coverDesignGuide};
