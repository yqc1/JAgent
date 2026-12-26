import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// Only a directory newly created by this call can be removed. Don't follow a retargeted root.
export function temporaryDirectory(label) {
  if (!/^[a-z][a-z0-9-]*$/.test(label)) throw Error('Invalid temporary directory label')
  const base = realpathSync(tmpdir())
  const path = mkdtempSync(join(base, 'jagent-' + label + '-'))
  return {
    path,
    close() {
      if (!existsSync(path)) return
      if (realpathSync(path) !== path || dirname(path) !== base) throw Error('Temporary directory changed')
      rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
    },
  }
}
