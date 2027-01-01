import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

await personalWindow(async ({ page, app, resize, snap, calls, click, button, field }) => {
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await resize(1310, 816)
  const entry = button('体验办公室')
  const dialog = page.getByRole('dialog')
  const stage = dialog.locator('.office-stage[data-renderer]')
  const delivery = dialog.locator('.example-delivery')
  const draft = '待复查的个人草稿，不能提交。'
  async function snapshot() {
    return page.evaluate(async () => {
      const { namespace } = await window.jagent.call('runtime')
      return {
        people: await window.jagent.call('employeeDirectory', { namespace }),
        sessions: await window.jagent.call('sessions'),
        runs: await window.jagent.call('runs'),
        motion: localStorage.getItem('crew-motion'),
      }
    })
  }
  const fits = async () => {
    assert.deepEqual(
      await dialog.evaluate((el) => {
        const body = el.querySelector('.jbody')
        const area = el.getBoundingClientRect()
        const clipped = [...el.querySelectorAll('button, .example-delivery')]
          .filter((b) => {
            const box = b.getBoundingClientRect()
            return (
              box.width &&
              (box.left < area.left ||
                box.right > area.right ||
                box.top < area.top ||
                box.bottom > area.bottom ||
                (!b.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) &&
                  b.matches('button')))
            )
          })
          .map((b) => b.textContent)
        if (body.scrollWidth > body.clientWidth + 1 || body.scrollHeight > body.clientHeight + 1)
          clipped.push('body')
        return clipped
      }),
      [],
    )
  }
  try {
    await entry.waitFor()
    const baseline = await snapshot()
    await snap('welcome-office')
    await field('会话输入').fill(draft)
    await field('会话模型').selectOption('m_alt')
    await entry.press('Enter')
    await stage.waitFor()
    assert.match(await dialog.innerText(), /本地示例.*不调用模型/)
    assert.equal((await dialog.innerText()).includes(draft), false)
    assert.equal(await stage.locator('.office-pin').count(), 3)
    assert.match(await delivery.innerText(), /建议补货 70 件/)
    await fits()
    await snap('preview-order')
    await dialog.getByRole('button', { name: '库存核对员 · 已完成' }).click()
    assert.match(await delivery.innerText(), /20 件.*2 件.*18 件/)
    await click('查看补货建议')
    await button('采购回执 PO-208').press('Enter')
    assert.match(await delivery.innerText(), /24 件.*第 3 天/)
    assert.equal(await button('查看补货建议').evaluate((el) => document.activeElement === el), true)
    await page.keyboard.press('Enter')
    assert.equal(await button('采购回执 PO-208').evaluate((el) => document.activeElement === el), true)
    await page.keyboard.press('Enter')
    await snap('preview-transit')
    await button('模拟到货延期').press('Enter')
    assert.match(await delivery.innerText(), /建议补货 94 件/)
    assert.match(await delivery.innerText(), /112 − 可用 18 − 本期在途 0 = 94 件/)
    await button('库存核对员 · 沿用').waitFor()
    await button('在途核查员 · 已更新').waitFor()
    await button('补货建议员 · 已重算').waitFor()
    if ((await stage.getAttribute('data-renderer')) === '3d') {
      await click('切换到夜晚')
      await click('复位视角')
      if (await button('暂停动效').isVisible()) await click('暂停动效')
      await button('开启动效').waitFor()
    }
    await snap('preview-delay')
    // Observe the first resized layout, before the next animation frame can
    // mask stale hit targets. A paused scene should not shift again.
    const sample = await stage.evaluateHandle((el) => {
      const width = el.clientWidth
      const read = () => ({
        renderer: el.dataset.renderer,
        pins: [...el.querySelectorAll('.office-pin')].map((pin) => {
          const rect = pin.getBoundingClientRect()
          const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
          return { position: pin.style.transform, hit: pin.contains(center) }
        }),
      })
      const record = { read, first: null }
      const observer = new ResizeObserver(() => {
        if (width === el.clientWidth) return
        observer.disconnect()
        record.first = read()
      })
      observer.observe(el)
      return record
    })
    await resize(860, 600)
    await page.waitForFunction((record) => !!record.first, sample)
    const [first, settled] = await sample.evaluate(async (record) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      return [record.first, record.read()]
    })
    await sample.dispose()
    assert.deepEqual(
      first.pins.map((pin) => pin.hit),
      [true, true, true],
    )
    assert.deepEqual(first, settled, 'office pins moved after the first compact layout')
    console.log('PASS · first compact frame', first.renderer, '· all three pins reachable and stable')
    await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
    await fits()
    await snap('preview-small')
    await button('在途核查员 · 已更新').press('Enter')
    assert.match(await delivery.innerText(), /第 18 天/)
    await click('恢复原交期')
    assert.match(await delivery.innerText(), /建议补货 70 件/)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent === '体验办公室')
    await snap('welcome-office-small')
    await page.evaluate(() => {
      const previous = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === 'webgl2' ? null : previous.call(this, type, ...args)
      }
    })
    await entry.click()
    await dialog.locator('.office-stage[data-renderer="still"] img').waitFor()
    assert.match(await delivery.innerText(), /建议补货 70 件/)
    await click('模拟到货延期')
    await click('库存快照 WH-18')
    assert.match(await delivery.innerText(), /可用 18 件/)
    await fits()
    await snap('preview-still')
    await click('关闭')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await field('会话输入').inputValue(), draft)
    assert.equal(await field('会话模型').inputValue(), 'm_alt')
    await button('访问权限 · 请求批准').waitFor()
    await button('创建第一位员工').waitFor()
    assert.equal(calls.length, 0)
    assert.deepEqual(await snapshot(), baseline)
    console.log(
      'PASS · office example 70 → 94 → 70, sources, keyboard, 860 × 600, fallback, preserved draft, roster, model, motion, permissions and activity. No model calls.',
    )
  } catch (error) {
    await snap('preview-failure').catch(() => {})
    throw error
  }
})
