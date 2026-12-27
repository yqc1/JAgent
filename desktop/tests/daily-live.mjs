// Opt-in paid requests with a disposable profile, synthetic inputs and the DeepSeek provider.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'
import { enterPractice, meeting, expense } from './practice.mjs'
import { coordinate } from './coordination.mjs'
import { readOnlyChecks, requireDeepSeek } from './deepseek-checks.mjs'
import { extensionChecks } from './deepseek-extensions.mjs'

if (!process.env.DEEPSEEK_API_KEY) throw Error('Provide DEEPSEEK_API_KEY to run the optional paid exercise')
const mode = process.argv[2]
if (
  mode !== undefined &&
  !['--files-only', '--team-only', '--readonly-only', '--extensions-only'].includes(mode)
)
  throw Error('Unknown exercise')
const temp = temporaryDirectory('daily-live')
// Keep selected external folders outside the app data directory.
const profile = join(temp.path, 'profile')
let client
try {
  client = await modelWindow(profile, 'daily-live', true)
  const { open, click, field, dialog, page, get } = client
  await open()
  await click('DeepSeek', dialog)
  assert.equal(await field('服务地址').inputValue(), 'https://api.deepseek.com/chat/completions')
  await field('凭据方式').selectOption('env')
  await field('模型 ID').fill('deepseek-flash')
  await field('显示名称').fill('DeepSeek · Flash')
  await dialog.locator('summary').click()
  await field('最大输出 tokens').fill('512')
  await click('保存并应用', dialog)
  await page.locator('.conversation').waitFor()
  await requireDeepSeek(client)
  if (mode === '--extensions-only') {
    const records = await extensionChecks(client, temp.path)
    console.log(
      'Total model calls',
      records.reduce((sum, r) => sum + r.usage.modelCalls, 0),
    )
  } else {
    const access = await enterPractice(
      client,
      profile,
      false,
      mode !== '--readonly-only',
      !mode || mode === '--team-only',
    )
    await requireDeepSeek(client)
    if (mode === '--readonly-only') {
      await readOnlyChecks(client)
      console.log('PASS · owner, meeting reminder and receipt from disk')
    }
    if (!mode || mode === '--files-only') {
      await meeting(client, access)
      await expense(client)
    }
    if (!mode || mode === '--team-only') {
      const flow = await coordinate(client)
      console.log(
        'PASS · team feedback, quoted replies, three accepted tasks and a reviewed revision',
        flow.events,
      )
    }
    console.log(
      'Total model calls',
      (await get('runs')).reduce((sum, r) => sum + r.usage.modelCalls, 0),
    )
  }
} finally {
  try {
    if (client) await client.close()
  } finally {
    temp.close()
  }
}
