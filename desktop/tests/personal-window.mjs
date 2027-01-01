// Dedicated profile, hidden Electron windows and a deterministic provider on loopback only.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { accessWindow } from './access-window.mjs'
import { fixtureApp } from './fixture-app.mjs'

export async function personalWindow(run, reply) {
  const data = temporaryDirectory('personal')
  const calls = []
  const errors = []
  // Keep the loopback provider available across the native permission dialog.
  // Node's short idle cutoff can collide with the next Java tool result.
  const server = createServer({ keepAliveTimeout: 60000 }, async (req, res) => {
    try {
      assert.equal(req.url, '/v1/chat/completions')
      assert(!req.headers.authorization)
      // An HTTP chunk can end in the middle of a multibyte character.
      req.setEncoding('utf8')
      let raw = ''
      for await (const c of req) raw += c
      const body = JSON.parse(raw)
      calls.push(body)
      if (!reply) throw Error('Unexpected model request')
      const content = await reply(body, calls)
      const message = typeof content === 'string' ? { role: 'assistant', content } : content
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
          usage: { prompt_tokens: 4, completion_tokens: 2 },
        }),
      )
    } catch (e) {
      errors.push(e.message)
      res.writeHead(500)
      res.end()
    }
  })
  let ui
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions'
    const common = { provider: 'compatible', endpoint, auth: 'none', stream: false }
    const entries = [
      { ...common, id: 'm_base', model: 'deepseek-v4-flash', name: '日常对话' },
      { ...common, id: 'm_alt', model: 'deepseek-v4-pro', name: '方案分析' },
      { ...common, id: 'm_long', model: 'deepseek-' + 'testing-'.repeat(12), name: '项目工作区'.repeat(5) },
    ]
    writeFileSync(
      join(data.path, 'models.json'),
      JSON.stringify({
        book: { entries, bindings: {}, defaultId: 'm_base', revision: 1, autoStart: true },
        secrets: {},
      }),
    )
    async function open() {
      if (ui) await ui.close()
      ui = await accessWindow(data.path, fixtureApp)
      await ui.field('会话输入').waitFor()
      assert(
        await ui.app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().every((w) => !w.isVisible()),
        ),
      )
      return { ...ui, calls, reopen: open }
    }
    await run(await open())
    assert.deepEqual(errors, [])
  } finally {
    try {
      await ui?.close()
    } finally {
      server.closeAllConnections()
      server.close()
      data.close()
    }
  }
}
