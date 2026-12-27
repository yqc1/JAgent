// The Java provider reports a status code. Do not copy upstream payloads, request URLs
// or credentials into a toast, graph node or persisted diagnostic.
const messages: Record<number, readonly [string, string]> = {
  400: ['请求参数不兼容', '请核对模型 ID、输入长度和工具设置，确认模型支持本次请求。'],
  401: ['密钥验证失败', '请检查 API Key 是否有效、是否属于当前服务商。'],
  402: ['服务商要求付款', '请核对服务商账户的余额和可用额度。'],
  403: ['模型访问被拒绝', '请确认当前 API Key 有权访问该模型。'],
  404: ['找不到模型或接口', '请检查服务地址和模型 ID。'],
  408: ['模型请求超时', '请检查网络，稍后再试。'],
  413: ['输入内容太长', '请缩短输入或减少随任务发送的资料。'],
  422: ['参数校验未通过', '请检查模型支持的参数、工具和输出格式。'],
  429: ['请求受限', '请检查并发限制和可用额度，稍后再试。'],
  504: ['网关响应超时', '请稍后再试。重试前先核对这次运行是否留下结果。'],
}
export function providerProblem(status: number) {
  const [title, hint] =
    messages[status] ??
    (status >= 500
      ? ['模型服务暂时不可用', '请稍后重试，若持续失败可检查服务商状态。']
      : ['模型请求失败', '请检查服务地址、模型 ID 和访问权限。'])
  return { title, hint, detail: title + ' · HTTP ' + status }
}
export function runProblem(error?: string | null) {
  const match = error?.match(/^Model HTTP ([45]\d{2})\b/)
  return match ? providerProblem(Number(match[1])) : undefined
}
