import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { readFile } from 'node:fs/promises'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { ModelWorkspace } from './model-workspace'
import { GitHubIdentity } from './identity'
import type { IdentityAction } from '../shared/identity'

declare const BUILD_GITHUB_CLIENT_ID: string
const identity = new GitHubIdentity(process.env.JAGENT_GITHUB_CLIENT_ID ?? BUILD_GITHUB_CLIENT_ID)
import { LocalDialogs } from './local-dialogs'
import type { LocalKind, LocalRequest } from '../shared/local'
import type { ModelBook, ModelEntry, FileKind } from '../shared/models'
import type { Appearance, ConnectionKind, Methods, Topic } from '../shared/contracts'
import { connect, type RuntimeConnection } from './runtime'
import { request, route, stream } from './transport'

const origin = 'jagent://studio/'
protocol.registerSchemesAsPrivileged([
  { scheme: 'jagent', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const verify = app.commandLine.hasSwitch('verify-desktop')
if (verify) {
  process.env.JAGENT_DATA_DIR = mkdtempSync(join(app.getPath('temp'), 'jagent-verify-'))
  delete process.env.JAGENT_CONFIG
  delete process.env.JAGENT_DESKTOP_PORT
}
const useModel = !verify && app.commandLine.hasSwitch('local-model')
if (useModel && !process.env.JAGENT_DATA_DIR) {
  const id = createHash('sha256')
    .update(process.env.JAGENT_GGUF_MODEL || '')
    .digest('hex')
    .slice(0, 16)
  process.env.JAGENT_DATA_DIR = join(app.getPath('userData'), 'local-models', id)
}
if (process.env.JAGENT_DATA_DIR) {
  mkdirSync(process.env.JAGENT_DATA_DIR, { recursive: true })
  app.setPath('userData', process.env.JAGENT_DATA_DIR)
}
app.setName('JAgent')
const models = new ModelWorkspace(app.getPath('userData'), useModel)
const explicitStart = !verify && !useModel && !!(process.env.JAGENT_CONFIG || process.env.JAGENT_DESKTOP_PORT)
let hasStartup = explicitStart || useModel

async function startup() {
  if (!explicitStart && !verify && (await models.autoStart())) {
    hasStartup = true
    return models.activate()
  }
  return connect(process.env.JAGENT_CONFIG || undefined, !!process.env.JAGENT_DESKTOP_PORT)
}

const subscriptions = new Map<number, AbortController>()
let main: BrowserWindow | null = null
let service: RuntimeConnection | null = null
let starting: Promise<RuntimeConnection> | undefined
let switching = false
let quitting = false
const headless = verify || (!app.isPackaged && process.env.JAGENT_TEST === '1')

function trusted(event: IpcMainEvent | IpcMainInvokeEvent) {
  return (
    !!main &&
    !main.isDestroyed() &&
    event.sender === main.webContents &&
    event.senderFrame === main.webContents.mainFrame &&
    event.senderFrame?.url === origin
  )
}

function unsubscribeAll() {
  for (const controller of subscriptions.values()) controller.abort()
  subscriptions.clear()
}

function windowColors(mode: Appearance) {
  return mode === 'light'
    ? { height: 48, color: '#ffffff00', symbolColor: '#3d4050' }
    : { height: 48, color: '#10111600', symbolColor: '#e4e4ef' }
}

async function backend() {
  if (service) return service
  if (!starting) {
    starting = startup()
    starting
      .then(
        (value) => {
          if (quitting) value.close()
          else service = value
        },
        () => {},
      )
      .finally(() => {
        starting = undefined
      })
  }
  return starting
}

async function requireIdle(target: RuntimeConnection) {
  const list = (await request(target.root, target.token, ['/runs'])) as unknown as Methods['runs'][1]
  if (list.some((r) => ['RUNNING', 'WAITING_APPROVAL'].includes(r.status)))
    throw Error('请先结束正在进行的任务')
}

function installModels() {
  let checking = false
  function authorize(event: IpcMainInvokeEvent) {
    if (!trusted(event) || switching || checking || quitting || !main) throw Error('模型服务正忙，请稍后重试')
    return main
  }
  ipcMain.handle('models:read', async (event) => {
    authorize(event)
    return models.store.read()
  })
  for (const action of ['test', 'list'] as const) {
    ipcMain.handle('models:' + action, async (event, entry: ModelEntry) => {
      authorize(event)
      checking = true
      try {
        return await models[action](entry)
      } finally {
        checking = false
      }
    })
  }
  ipcMain.handle('models:file', async (event, kind: FileKind) => {
    const win = authorize(event)
    if (kind !== 'server' && kind !== 'weights') throw Error('文件类型无效')
    const server = kind === 'server'
    const answer = await dialog.showOpenDialog(win, {
      title: server ? '选择可信的 llama-server 程序' : '选择 GGUF 模型文件',
      properties: ['openFile'],
      filters: server
        ? [{ name: 'llama-server', extensions: [process.platform === 'win32' ? 'exe' : '*'] }]
        : [{ name: 'GGUF', extensions: ['gguf'] }],
    })
    return answer.canceled ? null : models.store.allow(kind, answer.filePaths[0])
  })
  const local = new LocalDialogs()
  ipcMain.on('local:clear', (event) => {
    if (trusted(event)) local.reset()
  })
  ipcMain.handle('local:reveal', async (event) => {
    authorize(event)
    const folder = service?.info.localTasks?.path
    if (!folder) throw Error('未连接本地任务目录')
    return local.reveal(folder)
  })
  ipcMain.handle('local:choose', async (event, kind: LocalKind | 'example') => {
    const win = authorize(event)
    if (!service?.info.personal) throw Error('请先启用个人模型')
    checking = true
    try {
      return await local.choose(win, kind)
    } finally {
      checking = false
    }
  })

  async function activate(event: IpcMainInvokeEvent, input?: ModelBook, request?: LocalRequest | null) {
    const win = authorize(event)
    switching = true
    try {
      const previous = await backend()
      if (!input && (!previous.info.personal || request === undefined)) throw Error('请先启用个人模型')
      await requireIdle(previous)
      const access =
        request === undefined || request === null ? undefined : await local.authorize(win, request)
      if (quitting) throw Error('应用已关闭')
      const next = await models.activate(input, access)
      local.reset()
      if (quitting) {
        next.close()
        throw Error('应用已关闭')
      }
      hasStartup = explicitStart || (await models.autoStart())
      next.info.canRestore = explicitStart
      unsubscribeAll()
      service = next
      previous.close()
      return next.info
    } finally {
      switching = false
    }
  }
  ipcMain.handle('models:apply', (event, input: ModelBook) => activate(event, input))
  ipcMain.handle('local:open', (event, request: LocalRequest | null) => activate(event, undefined, request))
}

function installApi() {
  installModels()
  ipcMain.handle('account:github', (event, action: IdentityAction) => {
    if (!trusted(event) || quitting) throw Error('此页面无法使用账号服务')
    return identity.run(action, headless ? undefined : (url) => shell.openExternal(url))
  })
  ipcMain.handle('jagent:call', async (event, method: keyof Methods, payload: unknown) => {
    if (!trusted(event)) throw Error('拒绝来自其他页面的请求')
    if (switching && ['act', 'command', 'start', 'create', 'fork', 'plan'].includes(method))
      throw Error('正在切换服务，请稍后重试')
    const target = await backend()
    if (method === 'runtime') return target.info
    const result = await request(target.root, target.token, route(method, payload))
    if (method === 'health' && target.info.localModel) {
      return { ...result, inference: (await models.ready()) ? 'ready' : 'unavailable' }
    }
    return result
  })
  ipcMain.on('jagent:watch', async (event, key: number, topic: Topic, id: string, cursor: number) => {
    if (!trusted(event) || !Number.isSafeInteger(key) || subscriptions.has(key) || subscriptions.size >= 40)
      return
    const controller = new AbortController()
    subscriptions.set(key, controller)
    const send = (notice: unknown) => {
      if (!controller.signal.aborted && !event.sender.isDestroyed())
        event.sender.send('jagent:notice', key, notice)
    }
    try {
      const target = await backend()
      await stream(target.root, target.token, topic, id, cursor, controller.signal, send)
    } catch {
      send({ error: '服务暂时不可用' })
    } finally {
      if (subscriptions.get(key) === controller) subscriptions.delete(key)
    }
  })
  ipcMain.on('jagent:unwatch', (event, key: number) => {
    if (!trusted(event)) return
    subscriptions.get(key)?.abort()
    subscriptions.delete(key)
  })
  ipcMain.on('jagent:appearance', (event, mode: Appearance) => {
    if (!trusted(event)) return
    if (process.platform !== 'darwin') main?.setTitleBarOverlay(windowColors(mode))
    main?.setBackgroundColor(mode === 'light' ? '#fafafa' : '#101116')
  })
  ipcMain.handle('jagent:connect', async (event, kind: ConnectionKind) => {
    if (!trusted(event) || !main || switching || !['demo', 'config', 'restart', 'startup'].includes(kind))
      return null
    switching = true
    try {
      if (kind === 'startup' && (!hasStartup || !service?.info.canRestore)) return null
      // Restart the current connection, including a demo opened from a configured startup.
      const personalRestart = kind === 'restart' && !!service?.info.personal
      const restore =
        kind === 'startup' || (kind === 'restart' && (!service || service.info.mode === 'external'))
      let config = kind === 'restart' ? service?.config : undefined
      if (kind === 'config') {
        const choice = await dialog.showOpenDialog(main, {
          title: '加载受信任的 JAgent 配置',
          properties: ['openFile'],
          filters: [{ name: 'JAgent 配置', extensions: ['json'] }],
        })
        if (choice.canceled) return null
        config = choice.filePaths[0]
        const result = await dialog.showMessageBox(main, {
          type: 'warning',
          title: '加载工作区配置',
          message: '只加载你信任的配置文件',
          detail: `${config}\n配置可启动本机 MCP 进程、访问指定目录，并将任务内容发送至配置的模型。`,
          buttons: ['取消', '加载配置'],
          defaultId: 0,
          cancelId: 0,
        })
        if (result.response !== 1) return null
      }
      if (
        service &&
        kind !== 'restart' &&
        !restore &&
        (service.config || '') === (config || '') &&
        service.info.mode !== 'external'
      )
        return null
      if (service) {
        try {
          await requireIdle(service)
          if (kind === 'restart') return service.info
        } catch (error) {
          if (kind !== 'restart' || String(error).includes('结束正在进行')) throw error
          service.close()
          service = null
        }
      }
      const next = await (personalRestart ? models.activate() : restore ? startup() : connect(config))
      if (!restore && hasStartup && (!personalRestart || explicitStart)) next.info.canRestore = true
      if (quitting) {
        next.close()
        return null
      }
      if (!next.info.personal) models.stop()
      const previous = service
      unsubscribeAll()
      service = next
      previous?.close()
      return next.info
    } finally {
      switching = false
    }
  })
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1500,
    height: 938,
    minWidth: 860,
    minHeight: 600,
    show: false,
    title: 'JAgent',
    backgroundColor: '#101116',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 15, y: 19 } }
      : { titleBarOverlay: windowColors('dark') }),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: !app.isPackaged,
      backgroundThrottling: !headless,
      spellcheck: false,
    },
  })
  main = win
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.on('will-prevent-unload', (event) => {
    if (
      headless ||
      dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: '有未保存的编辑或正在执行的任务',
        detail: '关闭会丢弃未提交的编辑，并中断由桌面启动的任务。',
        buttons: ['继续使用', '关闭窗口'],
        defaultId: 0,
        cancelId: 0,
      }) === 1
    ) {
      event.preventDefault()
    }
  })
  win.webContents.on('did-start-navigation', () => unsubscribeAll())
  win.on('closed', () => {
    void identity.run('disconnect')
    unsubscribeAll()
    main = null
  })
  win.once('ready-to-show', () => {
    if (!headless) win.show()
  })
  if (verify) {
    const timeout = setTimeout(() => {
      console.error('JAgent verification timed out')
      app.exit(2)
    }, 25000)
    win.webContents.once('did-finish-load', async () => {
      const valid = await win.webContents
        .executeJavaScript(
          `(async()=>{
        const until=Date.now()+18000
        while(Date.now()<until){
          if(document.querySelectorAll('[data-node]').length===4){
            const {board}=await window.jagent.call('board',{id:'welcome'})
            const panel=await window.jagent.call('panel',{id:'purchase'})
            const plan=await window.jagent.call('plan',{boardId:board.id,goal:'分两步核对售后',record:{panelId:'support',recordId:'JA-1047'}})
            return board.tasks.length===4 && board.tasks[2].status==='waiting' && !window.require && !window.process
              && !!document.querySelector('.team-plan-btn') && panel.spec.fields.some(f=>f.kind==='DECIMAL')
              && panel.spec.actions[0].requiresApproval && plan.steps.length===2 && plan.expectedVersion===board.version
              && plan.steps[1].spec.deps[0]===plan.steps[0].id
          }
          await new Promise(resolve=>setTimeout(resolve,100))
        }
        return false
      })()`,
        )
        .catch(() => false)
      clearTimeout(timeout)
      console.log(valid ? 'JAGENT_DESKTOP_READY' : 'JAGENT_DESKTOP_FAILED')
      if (valid) app.quit()
      else app.exit(2)
    })
  }
  void win.loadURL(origin)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (main?.isMinimized()) main.restore()
    main?.focus()
  })
  app
    .whenReady()
    .then(() => {
      // Only the built renderer and its own static assets are addressable.
      protocol.handle('jagent', async (req) => {
        const url = new URL(req.url)
        if (url.hostname !== 'studio' || req.method !== 'GET') return new Response('', { status: 403 })
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
        if (file !== 'index.html' && !/^(assets|portraits)\/[a-zA-Z0-9_.-]+\.(js|css|png)$/.test(file))
          return new Response('', { status: 404 })
        const types: Record<string, string> = {
          html: 'text/html; charset=utf-8',
          css: 'text/css',
          js: 'text/javascript',
          png: 'image/png',
        }
        try {
          const data = await readFile(join(__dirname, '../view', file))
          return new Response(new Uint8Array(data), {
            headers: { 'Content-Type': types[file.split('.').at(-1)!], 'X-Content-Type-Options': 'nosniff' },
          })
        } catch {
          return new Response('', { status: 404 })
        }
      })
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
        callback(false),
      )
      session.defaultSession.setPermissionCheckHandler(() => false)
      session.defaultSession.on('will-download', (event) => event.preventDefault())
      if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
      installApi()
      createWindow()
      app.on('activate', () => {
        if (!main) createWindow()
      })
    })
    .catch(() => {
      if (!headless) dialog.showErrorBox('JAgent', '初始化桌面窗口失败')
      app.exit(2)
    })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    quitting = true
    models.close()
    unsubscribeAll()
    service?.close()
  })
}
