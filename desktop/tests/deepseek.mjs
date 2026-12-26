// Opt-in only. The standard run sends one short connectivity check and one short chat message.
import assert from 'node:assert/strict'
import { readAnswer } from './answer.mjs'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'

if (!process.env.DEEPSEEK_API_KEY)
  throw Error('Set DEEPSEEK_API_KEY in this process before running the opt-in test.')
const business = process.argv.includes('--business-only')
const temp = temporaryDirectory('deepseek')
let client
try {
  client = await modelWindow(temp.path, 'deepseek', true)
  const { page, dialog, click, field, open, snap, get, lastRun } = client
  await open()
  await click('DeepSeek', dialog)
  await field('显示名称').fill('DeepSeek · Flash')
  assert.equal(await field('服务地址').inputValue(), 'https://api.deepseek.com/chat/completions')
  await field('凭据方式').selectOption('env')
  await click('读取列表', dialog)
  await field('可用模型').waitFor({ timeout: 23000 })
  const options = await field('可用模型')
    .locator('option')
    .evaluateAll((nodes) => nodes.map((n) => n.value).filter(Boolean))
  const model = process.env.JAGENT_DEEPSEEK_MODEL || 'deepseek-flash'
  assert(options.includes(model), 'The requested model is unavailable to this account.')
  await field('可用模型').selectOption(model)
  assert.equal(await field('模型 ID').inputValue(), model)
  console.log('PASS · official DeepSeek catalog returned', options.length, 'models, chose', model)
  if (business) {
    await dialog.locator('summary').click()
    await field('最大输出 tokens').fill('256')
    await snap('generation')
  }
  if (!business && !process.argv.includes('--chat-only')) {
    await click('测试连接', dialog)
    const report = dialog.locator('.model-check')
    await dialog.locator('.model-check.green,.model-check.red').waitFor({ timeout: 43000 })
    assert((await report.textContent()).startsWith('连接成功'), await report.textContent())
    console.log('PASS · Java connectivity test', await report.innerText())
    await snap('settings')
  }
  if (!process.argv.includes('--probe-only')) {
    await click('保存并应用', dialog)
    await field('会话输入').waitFor({ timeout: 30000 })
    const health = await get('health')
    const binding = health.backend.models.find((m) => m.provider === 'deepseek' && m.model === model)
    assert(binding)
    const secret = process.env.DEEPSEEK_API_KEY
    for (const file of ['models.json', 'inference/local.json'])
      assert(!readFileSync(join(temp.path, file), 'utf8').includes(secret))
    const metadata = await page.evaluate(() => window.jagent.modelBook())
    assert(!JSON.stringify([metadata, health]).includes(secret))
    assert.equal(metadata.entries[0].auth, 'env')
    if (business) {
      await click('业务面板', client.mast)
      await field('客户称呼').fill('顾客甲')
      await field('来源渠道').selectOption('线上商城')
      await field('客户反馈').fill('新键盘的包装里缺少 USB 连接线。我应该提供哪些材料来核实？')
      await click('生成草稿')
      await page.locator('.run-pane').getByText('已完成', { exact: true }).waitFor({ timeout: 80000 })
      const care = await lastRun()
      assert.equal(care.run.status, 'SUCCEEDED')
      assert.equal(care.result.usage.modelCalls, 3)
      const steps = ['facts', 'policy', 'draft']
      for (const node of steps)
        assert(care.result.outputs.some((item) => item.path.endsWith('/' + node) && item.text.trim()))
      const reply = (await page.locator('.run-pane .result-copy:visible').first().textContent()).trim()
      assert.equal(reply, care.result.text.trim())
      assert(!reply.includes(secret))
      assert(!reply.startsWith('{') && /订单|包装|照片|连接线|键盘|USB/i.test(reply))
      const flow = page.locator('.biz-card').filter({ hasText: '协作流程' })
      await flow.getByText('已完成', { exact: true }).nth(2).waitFor()
      console.log(
        'PASS · DeepSeek business reply and three completed steps match the Java panel result',
        care.result.usage,
        reply.length,
      )
      await snap('customer')
    } else {
      await field('会话输入').fill('请只用四个汉字回答「连接正常」，不要额外说明。')
      await click('运行')
      await page.locator('.agent-chat .result-copy').last().waitFor({ timeout: 60000 })
      const run = await lastRun()
      assert.equal(run.run.status, 'SUCCEEDED')
      assert.equal(run.run.model, binding.alias)
      assert.equal(run.result.usage.modelCalls, 1)
      assert.equal(run.result.usage.toolCalls, 0)
      assert(run.result.text.trim())
      const answer = await readAnswer(page)
      assert.equal(answer, run.result.text.trim())
      const session = await get('session', { id: run.run.session })
      assert.equal(session.messages.at(-1).text, run.result.text)
      console.log(
        'PASS · DeepSeek live response matches desktop, Java and saved session',
        run.result.usage,
        answer === '连接正常' ? '连接正常' : 'Non-empty reply',
      )
      await snap('chat')
      await click('执行过程')
      await dialog.getByText('本次模型', { exact: false }).waitFor()
      await snap('details')
      await page.keyboard.press('Escape')
    }
  }
} finally {
  if (client) await client.close()
  temp.close()
}
