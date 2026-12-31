import { chromium } from 'playwright-core'
import { browserPath } from './host.mjs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'

// Called from the opt-in desktop test. The browser gets only three host-bound operations.
// All data and mutations go to the running JAgent service via its authenticated desktop.
export async function verifyKnowledge({ read, draft, prHit, out }) {
  const browserEnv = Object.fromEntries(
    [
      'TEMP',
      'TMP',
      'USERPROFILE',
      'SystemRoot',
      'WINDIR',
      'LOCALAPPDATA',
      'APPDATA',
      'HOME',
      'PATH',
      'Path',
      'LANG',
      'ProgramFiles',
    ]
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  )
  const browser = await chromium.launch({
    executablePath: browserPath(),
    headless: true,
    env: browserEnv,
    args: ['--disable-background-networking', '--disable-extensions', '--disable-sync', '--no-first-run'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1040, height: 880 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.route('**/*', (route) => route.abort())
    await page.setContent(
      '<meta charset="utf-8"><style>body{margin:0;background:#f4f5fa}main{max-width:780px;margin:24px auto;padding:0 16px}</style><main></main>',
    )
    const local = (path) => fileURLToPath(new URL(path, import.meta.url))
    await page.addStyleTag({ path: local('../dist/style.css') })
    await page.addScriptTag({ path: local('../node_modules/vue/dist/vue.runtime.global.prod.js') })
    await page.addScriptTag({ path: local('../dist/jagent-vue.global.js') })
    const library = (await read('overview')).library.id
    const calls = []
    let canPublish = false
    await page.exposeFunction('knowledge', async (operation, payload) => {
      assert.equal(payload.library, library)
      calls.push(operation)
      if (operation === 'read' && payload.ref === prHit.ref) return read('read', { ref: prHit.ref })
      assert.equal(payload.draft, draft)
      assert(payload.keep.every((ref) => ref === prHit.ref))
      if (operation === 'review') return read('review', { draft, keep: payload.keep })
      if (canPublish && operation === 'publish')
        return read('publish', { draft, keep: payload.keep, revision: payload.revision })
      throw Error('Out of scope')
    })
    await page.evaluate(
      ({ draft, library }) => {
        const { h, createApp, ref } = Vue
        const { JAgentKnowledgeReview, createKnowledgeClient } = JAgentVue
        const client = createKnowledgeClient(window.knowledge)
        const access = ref(false)
        window.editKnowledge = () => {
          access.value = true
        }
        createApp({
          setup: () => () =>
            h(
              JAgentKnowledgeReview,
              {
                client,
                draft,
                library,
                theme: 'light',
                canPublish: access.value,
                onPublished: (page) => {
                  window.wikiPage = page
                },
              },
              {
                'source-actions': ({ evidence }) => h('span', { class: 'host-pin' }, evidence.pin),
              },
            ),
        }).mount('main')
      },
      { draft, library },
    )
    await page.locator('.jg-kn-impact').first().waitFor()
    const submit = page.getByRole('button', { name: '确认发布 v1' })
    assert.equal(await submit.count(), 0)
    await page.locator('.jg-kn-trigger').first().click()
    const marked = page.locator('.jg-kn-source mark')
    await marked.waitFor()
    assert.equal(await marked.innerText(), JSON.parse(prHit.body).merge_commit_sha)
    assert.equal(await page.locator('.host-pin').innerText(), prHit.pin)
    if (out) await page.screenshot({ path: join(out, '14-vue-evidence.png'), fullPage: true })
    canPublish = true
    await page.evaluate(() => window.editKnowledge())
    await page.getByLabel('保留为核对案例').check()
    await page.getByText('仅保留这些条件').waitFor()
    assert.equal(await marked.count(), 0)
    await page.setViewportSize({ width: 385, height: 776 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (out) await page.screenshot({ path: join(out, '15-vue-mobile.png'), fullPage: true })
    await submit.click()
    await page.locator('.jg-kn-success').waitFor()
    assert.equal(calls.filter((op) => op === 'publish').length, 1)
    assert.deepEqual(errors, [])
    return await page.evaluate(() => window.wikiPage)
  } finally {
    await browser.close()
  }
}
