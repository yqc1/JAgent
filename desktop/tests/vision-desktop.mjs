// Opt-in, hidden Electron against the actual worker and Java host. Only the public clip's numeric summary
// can reach DeepSeek. Native file choices and approvals are limited to the caller-supplied test inputs.
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFileSync, mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { desktop } from '../scripts/paths.mjs'
import { withTestProfile } from './deepseek-profile.mjs'

const [python, model, dataset] = process.argv.slice(2)
if (!python || !model || !dataset)
  throw Error('Supply a trusted Python, official yolo11s.pt and a local YOLO dataset ZIP')
const output = process.env.JAGENT_VISION_SHOTS
const post = process.env.JAGENT_VISION_SEND === '1'
let phase = 'start'
await withTestProfile('vision-ui', async ({ page, app, get, click, field, dialog }) => {
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (!output) return
    mkdirSync(output, { recursive: true })
    await page.waitForTimeout(950)
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      if (window.isVisible()) throw Error('The test must stay hidden')
      const wc = window.webContents
      wc.invalidate()
      const options = { stayHidden: true, stayAwake: true }
      await wc.capturePage(undefined, options)
      await new Promise((r) => setTimeout(r, 160))
      return (await wc.capturePage(undefined, options)).toPNG().toString('base64')
    })
    writeFileSync(join(output, name + '.png'), Buffer.from(png, 'base64'))
  }
  const resize = async (width, height) => {
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      [width, height],
    )
    await page.waitForTimeout(240)
  }
  const book = async () =>
    page.evaluate(async () => {
      const ns = (await window.jagent.call('runtime')).namespace
      return window.jagent.vision(ns, 'library')
    })
  const job = async (name, action) => {
    phase = name
    const previous = (await book()).job?.id
    await action()
    const end = Date.now() + 180000
    while (Date.now() < end) {
      const db = await book()
      const status = db.job
      if (status && status.id !== previous) {
        if (status.status === 'completed') {
          assert.equal(status.kind, name)
          console.log(name, 'completed')
          await page.waitForTimeout(1000)
          return db
        }
        if (['cancelled', 'failed'].includes(status.status)) throw Error(status.error || status.status)
      }
      await delay(400)
    }
    throw Error('Timed out waiting for ' + name)
  }
  try {
    page.setDefaultTimeout(12000)
    await field('会话输入').waitFor()
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showOpenDialog = async (_main, opts) => {
          const file = paths[opts.title]
          if (!file) throw Error('Unapproved picker')
          return { canceled: false, filePaths: [file] }
        }
        dialog.showMessageBox = async (_main, opts) => {
          const ok = ['信任并检查这个 Python 环境？', '确认信任此 PyTorch 权重？', '开始本地训练？'].includes(
            opts.message,
          )
          return { response: ok ? 1 : 0, checkboxChecked: false }
        }
      },
      {
        '选择可信 Python 解释器': resolve(python),
        '选择 YOLO 检测权重': resolve(model),
        '选择本机视频 · 最多 64 MiB': join(desktop, '../design/reviews/vision-parking.webm'),
        '选择 YOLO 数据集 ZIP': resolve(dataset),
      },
    )
    await resize(1380, 910)
    await field('会话输入').fill(
      '请根据所选 YOLO 检测结果，列出至少有两个 car 框的采样时刻。只列时间和单帧框数，不推断车流总量。',
    )
    await click('会话视觉模型')
    await shot('01-picker')
    await job('python', () => click('选择 Python', dialog))
    const initial = await job('weight', () => click('导入 .pt', dialog))
    assert.equal(initial.weights[0].digest.slice(0, 12), '85a76fe86dd8')
    await job('video', () => click('添加本机视频', dialog))
    await shot('02-media')
    await job('detect', () => click('本地检测'))
    phase = 'playback'
    const card = page.getByRole('region', { name: 'YOLO 本机检测结果' })
    await card.waitFor()
    await card.locator('video').evaluate(async (v) => {
      if (v.readyState < 2)
        await new Promise((ok, fail) => {
          v.addEventListener('loadeddata', ok, { once: true })
          v.addEventListener('error', fail, { once: true })
          setTimeout(() => fail(Error('Video not decoded')), 12000)
        })
    })
    const minimum = field('同帧至少几个目标')
    await minimum.fill('2')
    await field('检测类别').selectOption('2')
    await button('00:03.360', card).click()
    await page.waitForFunction(() => Math.abs(document.querySelector('video').currentTime - 3.36) < 0.005)
    await page.waitForTimeout(250)
    assert.equal(await card.locator('.vs-box').count(), 2)
    assert.equal(await card.locator('.vs-times button').count(), 2)
    await shot('03-frames')
    await click('播放视频')
    await page.waitForFunction(() => document.querySelector('video').currentTime > 3.6)
    await click('暂停视频')
    await click('对照原画')
    assert.equal(await card.locator('.vs-box').count(), 0)
    await click('对照原画')
    await field('置信度阈值').evaluate((i) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(i, '60')
      i.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.waitForFunction(() => document.querySelectorAll('.vs-times button').length === 1)
    await button('00:03.440', card).click()
    await click('标记漏检')
    await page.waitForTimeout(350)
    assert.equal((await book()).marks.length, 1)
    await click('在视觉工作台打开')
    await shot('04-workbench')
    await click('带回此结果并接入会话')
    assert.match(await field('会话输入').inputValue(), /采样时刻/)
    await click('查看摘要')
    assert.match(await dialog.innerText(), /0\.60/)
    assert.match(await dialog.innerText(), /03\.440/)
    await shot('05-share')
    await page.keyboard.press('Escape')
    await resize(990, 740)
    await shot('06-compact')
    await resize(1380, 910)
    if (post) {
      phase = 'DeepSeek'
      await click('运行')
      const end = Date.now() + 150000
      let run
      while (Date.now() < end) {
        run = (await get('runs'))[0]
        if (run && run.status !== 'RUNNING') break
        await delay(400)
      }
      assert.equal(run?.status, 'SUCCEEDED')
      assert.equal(run.worker, 'assistant')
      const messages = (await get('session', { id: run.session })).messages
      assert.ok(messages.every((m) => m.localReferences?.[0]?.startsWith('vision:')))
      const tool = messages.find((m) => m.role === 'TOOL')
      assert.ok(tool)
      const summary = JSON.parse(tool.text)
      assert.deepEqual(summary.points, [{ ms: 3440, count: 2 }])
      assert.ok(!JSON.stringify(summary).match(/\.webm|\.pt|\/|\\|\.mp4/))
      assert.match(messages.at(-1).text, /3[.．]44|3440/)
      await button('查看检测').waitFor()
      await shot('07-chat')
      assert.equal(await page.getByText(/员工使用已授权摘要/).count(), 0)
      await click('查看检测')
      await button('00:03.440', card).waitFor()
      assert.equal(await minimum.inputValue(), '2')
      assert.equal(await field('检测类别').inputValue(), '2')
      assert.equal(await field('置信度阈值').inputValue(), '60')
      assert.equal(await card.locator('.vs-times button').count(), 1)
      await shot('07-history')
      await click('收起检测')
      console.log('DEEPSEEK_VISION_OK')
    }
    phase = 'reset'
    await click('新会话', page.locator('aside.rail'))
    await page.waitForTimeout(160)
    assert.equal(await button('会话视觉模型').getAttribute('aria-pressed'), 'false')
    assert.equal(await page.locator('.vs-quote').count(), 0)
    await click('视觉工作台', page.locator('aside.rail'))
    await click('数据集')
    await job('zip', () => click('选择 ZIP'))
    await shot('08-data')
    await click('配置训练')
    await field('训练轮数').fill('1')
    await field('输入尺寸').fill('160')
    await field('批量大小').fill('2')
    await shot('09-training')
    const trained = await job('train', () => click('核对训练计划'))
    assert.equal(trained.weights[0].tag, 'best')
    assert.equal(trained.weights[1].tag, 'last')
    assert.equal(trained.trainings.length, 1)
    await shot('10-trained')
    await click('验证 best.pt')
    const verified = await job('detect', () => click('本地检测'))
    assert.equal(verified.reports[0].weight, trained.weights[0].id)
    assert.equal(verified.reports[0].samples, 75)
    await click('带回此结果并接入会话')
    assert.match(await button('会话视觉模型').innerText(), /best/)
    await shot('11-best')
    console.log('VISION_DESKTOP_OK')
  } catch (e) {
    await shot('failure').catch(() => {})
    console.error('Vision desktop check failed at', phase)
    throw e
  }
})
