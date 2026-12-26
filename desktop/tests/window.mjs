import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

// A fast external Java service can finish rendering before Electron emits ready-to-show.
export async function assertWindow(client, installed, visible = true) {
  const deadline = Date.now() + 15000
  let state
  do {
    state = await client.evaluate(({ app, BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      return { packaged: app.isPackaged, visible: !!win && win.isVisible() && !win.isMinimized() }
    })
    if (state.visible === visible) break
    await delay(100)
  } while (Date.now() < deadline)
  assert.deepEqual(state, { packaged: !!installed, visible })
}
