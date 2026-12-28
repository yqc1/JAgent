import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'
import { requireDeepSeek } from './deepseek-checks.mjs'

// Use a new, empty profile. The model host reads the provider key from its environment.
export async function withTestProfile(label, run) {
  if (process.env.JAGENT_ALLOW_DEEPSEEK_TEST !== '1' || !process.env.DEEPSEEK_API_KEY)
    throw Error('Opt in with a DeepSeek test key')
  process.env.JAGENT_TEST_SILENT = '1'
  const temp = temporaryDirectory(label)
  let ui
  try {
    const entry = {
      id: 'm_ds',
      provider: 'deepseek',
      endpoint: 'https://api.deepseek.com/chat/completions',
      auth: 'env',
      name: 'DeepSeek',
      model: 'deepseek-flash',
      stream: true,
      thinking: false,
      maxTokens: 1024,
    }
    writeFileSync(
      join(temp.path, 'models.json'),
      JSON.stringify({
        book: { entries: [entry], bindings: {}, defaultId: entry.id, revision: 1, autoStart: true },
        secrets: {},
      }),
    )
    ui = await modelWindow(temp.path, label, true)
    await requireDeepSeek(ui)
    await run(ui)
  } finally {
    try {
      await ui?.close()
    } finally {
      temp.close()
    }
  }
}
