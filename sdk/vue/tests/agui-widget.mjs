import assert from 'node:assert/strict'
import { RunAgentInputSchema } from '@ag-ui/core/schemas'
import { EventEncoder } from '@ag-ui/encoder'
import { standalone } from './global.mjs'
import { runHost } from './host.mjs'

await runHost(async ({ page, demo, field, requests }) => {
  await standalone(page, demo)
  // runHost opens its own portal before navigating to the blank host.
  const baseline = requests.length
  const encoder = new EventEncoder()
  const input = []
  await page.route('**/external/chat', async (route) => {
    const body = RunAgentInputSchema.parse(route.request().postDataJSON())
    input.push(body)
    const ids = { threadId: body.threadId, runId: body.runId }
    const messageId = 'm' + input.length
    const events = [
      { type: 'RUN_STARTED', ...ids },
      { type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId, delta: '已读取' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId, delta: '第 ' + input.length + ' 条消息' },
      { type: 'TEXT_MESSAGE_END', messageId },
      { type: 'RUN_FINISHED', ...ids, outcome: { type: 'success' } },
    ]
    await route.fulfill({
      contentType: encoder.getContentType(),
      body: events.map((event) => encoder.encode(event)).join(''),
    })
  })
  await page.evaluate(() => {
    const client = JAgentVue.createAgUiClient({ url: '/external/chat' })
    const widget = JAgentVue.mountJAgentWidget({ client, title: '外部助手', worker: 'ag-ui' })
    window.shutdown = () => {
      widget.unmount()
      client.dispose()
    }
  })
  await page.locator('.jg-widget-launcher').click()
  const widget = page.locator('.jg-widget')
  for (const index of [1, 2]) {
    const box = field('会话输入', widget)
    await box.fill('第 ' + index + ' 个问题')
    await box.press('Enter')
    await widget
      .getByText('已读取第 ' + index + ' 条消息', { exact: true })
      .first()
      .waitFor()
  }
  assert.equal(input[0].threadId, input[1].threadId)
  assert.equal(input[1].messages.length, 3)
  assert(!requests.slice(baseline).some((r) => r.path.startsWith('/api/jagent')))
  await page.evaluate(() => window.shutdown())
  console.log(
    'PASS · packaged water widget against the AG-UI schema and SSE encoder, two turns with no JAgent API',
  )
})
