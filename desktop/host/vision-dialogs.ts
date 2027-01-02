import { dialog, type BrowserWindow } from 'electron'
import type { VisionDialogs } from './vision'

export function nativeVisionDialogs(window: () => BrowserWindow): VisionDialogs {
  return {
    async choose(kind) {
      const types = {
        python: ['选择可信 Python 解释器', ['exe']],
        weight: ['选择 YOLO 检测权重', ['pt']],
        zip: ['选择 YOLO 数据集 ZIP', ['zip']],
        directory: ['选择含 data.yaml 的目录', []],
        video: ['选择本机视频 · 最多 64 MiB', ['mp4', 'mov', 'webm']],
      } as const
      const [title, extensions] = types[kind]
      const response = await dialog.showOpenDialog(window(), {
        title,
        properties: [kind === 'directory' ? 'openDirectory' : 'openFile'],
        filters:
          extensions.length && (kind !== 'python' || process.platform === 'win32')
            ? [{ name: title, extensions: [...extensions] }]
            : undefined,
      })
      window()
      return response.canceled ? undefined : response.filePaths[0]
    },
    async confirm(message, detail, accept) {
      const response = await dialog.showMessageBox(window(), {
        type: 'warning',
        message,
        detail,
        buttons: ['取消', accept],
        cancelId: 0,
        defaultId: 0,
        noLink: true,
      })
      window()
      return response.response === 1
    },
  }
}
