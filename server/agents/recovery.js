function recoveryFor(error) {
  const message=String(error.message||''), status=Number(error.httpStatus || message.match(/HTTP[\s（(:]*(\d{3})/i)?.[1]);
  if([401,403].includes(status)||/Access to model denied|API.?Key.*无效|权限|鉴权/i.test(message))return {kind:'configuration',message:'请在服务设置中检查密钥、接口地址及模型权限，保存并测试后再继续。',retryable:false};
  if(status===402||/积分不足|预算|额度不足/.test(message))return {kind:'budget',message:'请检查任务预算、账户积分或供应商额度，再继续。',retryable:false};
  if(error.outputInvalid)return {kind:'format',message:'自动修复后仍未得到有效结果。请调整需求或模型配置，再重试当前步骤。',retryable:false};
  if([408,429,500,502,503,504].includes(status)||['TimeoutError','AbortError'].includes(error.name)||/fetch failed|ECONNRESET|ETIMEDOUT|超时|timeout/i.test(message))return {kind:'transient',message:'服务暂时不可用。文本或检索最多自动重试一次；生图及公众号操作请检查结果后手动继续。',retryable:true};
  return {kind:'other',message:'请检查错误详情，处理后可继续；已完成步骤会保留。',retryable:false};
}
module.exports={recoveryFor};
