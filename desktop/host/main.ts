import { webProfiles } from '../shared/web-employee'
import {
  app,
  BrowserWindow,
  clipboard,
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
import { isAbsolute, join, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { ModelWorkspace } from './model-workspace'
import { identity, loginRequired } from './login-policy'
import { keyed, checkProfile, type AccessState } from '../shared/access'
import type { IdentityAction } from '../shared/identity'

import { permissions, type PermissionLevel } from '../shared/permissions'
import { LocalDialogs } from './local-dialogs'
import { WebWindows } from './web-windows'
import type { LocalKind, LocalRequest } from '../shared/local'
import type { ModelBook, ModelEntry, FileKind } from '../shared/models'
import type { Appearance, ConnectionKind, Methods, Topic } from '../shared/contracts'
import { connect, type RuntimeConnection } from './runtime'
import { request, route, stream } from './transport'
import { VisionHost } from './vision'
import { nativeVisionDialogs } from './vision-dialogs'
import type { VisionCommands } from '../shared/vision'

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
type Profile = { owner?: number; home?: string; models: ModelWorkspace; local: LocalDialogs; ready: boolean }
function openProfile(owner?: number): Profile {
  const base = app.getPath('userData')
  const home = owner ? join(base, 'profiles', 'github-' + owner) : undefined
  return {
    owner,
    home,
    models: new ModelWorkspace(home ?? base, useModel, owner ? 'github:' + owner : undefined),
    local: new LocalDialogs(home ?? base),
    ready: !loginRequired,
  }
}
let active: Profile | undefined = loginRequired ? undefined : openProfile()
function profile() {
  if (!active || (loginRequired && (!active.owner || identity.current().account?.id !== active.owner)))
    throw Error('请先登录 GitHub')
  return active
}
function workspace() {
  const p = profile()
  if (!p.ready) throw Error('请先验证服务商和 API Key')
  return p
}
function accessState(): AccessState {
  return {
    identity: identity.current(),
    platform: process.platform,
    stage: !active ? 'login' : active.ready ? 'ready' : 'provider',
  }
}
function currentConnection(next: RuntimeConnection, p: Profile) {
  if (quitting || active !== p) {
    next.close()
    throw Error('此会话已结束')
  }
  if (loginRequired) next.info.requiresKey = true
  return next
}
const explicitStart = !verify && !useModel && !!(process.env.JAGENT_CONFIG || process.env.JAGENT_DESKTOP_PORT)
let hasStartup = explicitStart || useModel

async function startup() {
  const { models, home } = workspace()
  if (!explicitStart && !verify && (loginRequired || (await models.autoStart()))) {
    hasStartup = true
    return models.activate()
  }
  return connect(process.env.JAGENT_CONFIG || undefined, !!process.env.JAGENT_DESKTOP_PORT, undefined, home)
}

const subscriptions = new Map<number, AbortController>()
let main: BrowserWindow | null = null
let service: RuntimeConnection | null = null
let starting: Promise<RuntimeConnection> | undefined
let switching = false
let quitting = false
const headless = verify || (!app.isPackaged && process.env.JAGENT_TEST === '1')

const webpages = new WebWindows(headless)
let vision: VisionHost | undefined
let draining: Promise<void> = Promise.resolve()

function stopVision() {
  if (!vision) return
  const pending = vision.close()
  draining = Promise.allSettled([draining, pending]).then(() => {})
  vision = undefined
}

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
  stopVision()
  service?.grants?.reset()
  webpages.reset()
  for (const controller of subscriptions.values()) controller.abort()
  subscriptions.clear()
}

function windowColors(mode: Appearance) {
  return mode === 'light'
    ? { height: 48, color: '#ffffff00', symbolColor: '#3d4050' }
    : { height: 48, color: '#10111600', symbolColor: '#e4e4ef' }
}

async function backend() {
  const p = workspace()
  if (service) return service
  if (!starting) {
    starting = startup().then((next) => currentConnection(next, p))
    starting
      .then(
        (value) => {
          if (quitting || active !== p) value.close()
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

let checking = false
function lockProfile(signOut: boolean) {
  unsubscribeAll()
  const old = service
  service = null
  old?.close()
  active?.local.reset()
  if (signOut) {
    active?.models.close()
    active = undefined
    hasStartup = explicitStart || useModel
  } else if (active) {
    active.models.stop()
    active.ready = false
  }
  if (!quitting && main && !main.isDestroyed()) main.webContents.send('account:locked')
}

function installModels() {
  function authorize(event: IpcMainInvokeEvent) {
    if (!trusted(event) || switching || checking || quitting || !main) throw Error('模型服务正忙，请稍后重试')
    profile()
    return main
  }
  ipcMain.handle('models:read', async (event) => {
    authorize(event)
    return profile().models.store.read()
  })
  ipcMain.handle('models:reset', async (event) => {
    authorize(event)
    const p = profile()
    if (!p.owner || p.ready) throw Error('请在模型与服务中管理当前配置')
    switching = true
    try {
      await p.models.store.clearForSetup()
      lockProfile(false)
    } finally {
      switching = false
    }
  })
  for (const action of ['test', 'list'] as const) {
    ipcMain.handle('models:' + action, async (event, entry: ModelEntry) => {
      authorize(event)
      checking = true
      try {
        const { ready, models } = profile()
        if (loginRequired && (!ready || entry.provider !== 'llama')) keyed(entry, action === 'list')
        return await models[action](entry)
      } finally {
        checking = false
      }
    })
  }
  ipcMain.handle('models:file', async (event, kind: FileKind) => {
    const win = authorize(event)
    const { models } = workspace()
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
  ipcMain.on('local:clear', (event) => {
    if (trusted(event)) active?.local.reset()
  })
  ipcMain.handle('local:reveal', async (event) => {
    authorize(event)
    const { local } = workspace()
    const folder = service?.info.workspace?.path
    if (!folder) throw Error('未连接本地任务目录')
    return local.reveal(folder)
  })
  ipcMain.handle(
    'local:permission',
    async (event, namespace: string, session: string, level?: PermissionLevel) => {
      const win = authorize(event)
      const profile = workspace()
      const target = service
      const scope = target?.info.workspace
      if (
        !target?.grants ||
        !target.info.personal ||
        !target.authority ||
        !scope ||
        namespace !== target.info.namespace
      )
        throw Error('请先连接个人工作区。')
      if (level === undefined) return target.grants.get(session)
      const changed = await target.grants.change(session, level, async () => {
        const full = level === 'full'
        const reply = await dialog.showMessageBox(win, {
          type: full ? 'warning' : 'question',
          title: 'JAgent · 当前会话的访问权限',
          message: full ? '允许完全访问这台电脑？' : '切换到“' + permissions[level].name + '”？',
          detail: [
            full
              ? '命令将以你的系统账号运行，可以修改或删除工作目录外的文件、访问网络，且不会再逐条请求批准。'
              : permissions[level].description,
            '适用于当前会话的主 Agent 和受派员工。从下一次发送开始生效，正在执行的任务保持原权限。',
            '创建员工、MCP 工具和业务提交仍须单独确认。新会话、切换工作区或重启后恢复默认。',
            '工作目录　' + scope.path,
            '会话　' + session,
          ].join('\n\n'),
          buttons: ['取消', full ? '允许完全访问' : '确认切换'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
        return reply.response === 1 && !quitting && target === service && active === profile && trusted(event)
      })
      if (target !== service || active !== profile) throw Error('连接已变化，请重新打开会话。')
      return changed
    },
  )
  ipcMain.handle('knowledge:choose', async (event, namespace: string, database: boolean) => {
    const win = authorize(event)
    const profile = workspace()
    const target = service
    const folder = target?.info.workspace?.path
    if (
      !target?.info.personal ||
      !target.authority ||
      !profile.ready ||
      switching ||
      namespace !== target.info.namespace ||
      !folder
    )
      throw Error('请先连接个人工作区')
    const selection = await dialog.showOpenDialog(win, {
      defaultPath: folder,
      title: database ? '选择工作区 SQLite 数据库' : '选择工作区资料',
      properties: ['openFile'],
      filters: database ? [{ name: 'SQLite', extensions: ['sqlite', 'sqlite3', 'db'] }] : undefined,
    })
    if (selection.canceled || target !== service || active !== profile || switching) return null
    const path = relative(folder, selection.filePaths[0])
    if (!path || isAbsolute(path) || path === '..' || path.startsWith('..' + sep))
      throw Error('请选择当前工作目录中的文件。其他项目请先在会话中切换目录。')
    return path.split(sep).join('/')
  })
  ipcMain.handle('local:choose', async (event, kind: LocalKind) => {
    const win = authorize(event)
    const { local } = workspace()
    if (!service?.info.personal) throw Error('请先启用个人模型')
    checking = true
    try {
      return await local.choose(win, kind)
    } finally {
      checking = false
    }
  })

  function install(p: Profile, next: RuntimeConnection) {
    currentConnection(next, p)
    const previous = service
    unsubscribeAll()
    p.local.reset()
    p.ready = true
    next.info.canRestore = explicitStart
    service = next
    previous?.close()
    return next.info
  }

  // A returning user can enter without another paid completion. Never send a new key on resume.
  ipcMain.handle('account:resume', async (event, manual?: Pick<ModelBook, 'revision' | 'autoStart'>) => {
    authorize(event)
    const p = profile()
    if (p.ready) return (await backend()).info
    switching = true
    try {
      const book = await p.models.store.read()
      if (
        manual !== undefined &&
        (!manual || manual.revision !== book.revision || typeof manual.autoStart !== 'boolean')
      )
        throw Error('已保存的设置发生变化，请重新登录后再试。')
      if ((!manual && !book.autoStart) || !book.entries.length) return null
      const { entry: chosen } = checkProfile(book, book, true)
      if (!book.entries.find((e) => e.id === chosen.id)?.hasKey) return null
      const ids = await p.models.list(chosen)
      if (!ids.includes(chosen.model))
        throw Error('当前密钥的模型列表中没有已保存的模型，请重新选择或手动验证')
      if (quitting || active !== p) throw Error('此会话已结束')
      hasStartup = true
      const updated =
        manual && book.autoStart !== manual.autoStart ? { ...book, autoStart: manual.autoStart } : undefined
      return install(p, await p.models.activate(updated))
    } finally {
      switching = false
    }
  })

  async function activate(event: IpcMainInvokeEvent, input?: ModelBook, request?: LocalRequest | null) {
    const win = authorize(event)
    const p = profile()
    const { models, local } = p
    if (!input) workspace()
    switching = true
    try {
      const previous = p.ready ? await backend() : null
      if (!input && (!previous?.info.personal || request === undefined)) throw Error('请先启用个人模型')
      if (previous) await requireIdle(previous)
      if (loginRequired && input) {
        if (p.ready && input.entries?.length === 0) {
          await models.store.commit(await models.store.prepare(input))
          lockProfile(false)
          return null
        }
        const checked = checkProfile(input, await models.store.read(), !p.ready)
        if (checked.verify && (!p.ready || !(await models.consumeCheck(checked.entry))))
          await models.test(checked.entry, false)
        input = checked.book
      }
      const access =
        request === undefined || request === null ? undefined : await local.authorize(win, request)
      if (quitting || active !== p) throw Error('此会话已结束')
      const next = await models.activate(input, access)
      hasStartup = explicitStart || loginRequired || (await models.autoStart())
      return install(p, next)
    } finally {
      switching = false
    }
  }
  ipcMain.handle('models:apply', (event, input: ModelBook) => activate(event, input))
  ipcMain.handle('local:open', (event, request: LocalRequest | null) => activate(event, undefined, request))
}

function installApi() {
  ipcMain.handle(
    'vision:invoke',
    async (
      event,
      namespace: string,
      operation: keyof VisionCommands,
      input: VisionCommands[keyof VisionCommands][0],
    ) => {
      if (!trusted(event) || !main || switching || quitting) throw Error('视觉工作台不可用')
      const owner = workspace()
      const target = service
      if (
        !target?.info.personal ||
        !target.authority ||
        !target.grants ||
        namespace !== target.info.namespace
      )
        throw Error('视觉工作台仅限当前个人工作区')
      const validWindow = () => {
        if (
          !main ||
          main.isDestroyed() ||
          target !== service ||
          owner !== active ||
          !owner.ready ||
          switching ||
          quitting
        )
          throw Error('工作区已经变化，请重新选择')
        return main
      }
      await draining
      validWindow()
      if (!trusted(event)) throw Error('会话已失效')
      vision ??= new VisionHost({
        home: owner.home ?? app.getPath('userData'),
        namespace,
        script: join(__dirname, 'vision', 'worker.py'),
        dialogs: nativeVisionDialogs(validWindow),
      })
      const result = await vision.invoke(operation, input)
      validWindow()
      if (!trusted(event)) throw Error('会话已失效')
      return result
    },
  )
  webpages.install((event) => {
    if (!trusted(event) || !main || switching || quitting) throw Error('工作区不可用。')
    workspace()
    if (!service?.info.personal) throw Error('请在个人工作区使用网页员工。')
    return main
  })
  installModels()
  ipcMain.handle('account:access', (event) => {
    if (!trusted(event) || quitting) throw Error('此页面无法使用账号服务')
    return accessState()
  })
  ipcMain.handle('account:cli-guide', async (event) => {
    if (!trusted(event) || quitting || headless || active) throw Error('无法打开安装指南')
    await shell.openExternal('https://cli.github.com/')
  })
  ipcMain.handle('account:github', async (event, action: IdentityAction) => {
    if (!trusted(event) || quitting) throw Error('此页面无法使用账号服务')
    // A poll may have approved the account before a queued cancel reached the host.
    // While the login screen is still in front, cancel must also discard that fresh profile.
    if (action === 'cancel' && active && !active.ready && !checking && !starting && !switching)
      action = 'disconnect'
    if (action === 'disconnect' && (switching || checking || starting))
      throw Error('正在切换服务，请稍后退出登录')
    const state = await identity.run(
      action,
      headless ? undefined : (url) => shell.openExternal(url),
      headless ? undefined : (code) => clipboard.writeText(code),
    )
    if (quitting || !trusted(event)) throw Error('窗口已关闭')
    if (loginRequired) {
      if (action === 'disconnect') lockProfile(true)
      else if (state.account && !active && identity.current().account?.id === state.account.id)
        active = openProfile(state.account.id)
    }
    return state
  })
  ipcMain.handle('jagent:call', async (event, method: keyof Methods, payload: unknown) => {
    if (!trusted(event)) throw Error('拒绝来自其他页面的请求')
    if (switching && ['act', 'command', 'start', 'create', 'fork', 'plan'].includes(method))
      throw Error('正在切换服务，请稍后重试')
    const p = workspace()
    const target = await backend()
    if (active !== p || !p.ready) throw Error('此会话已结束')
    if (method === 'runtime') return target.info
    if (method === 'employeeDirectory' || method === 'saveEmployees') {
      const args = payload as Partial<Methods['saveEmployees'][0]> | undefined
      if (
        switching ||
        target !== service ||
        !target.info.personal ||
        !target.info.workspace ||
        args?.namespace !== target.info.namespace
      )
        throw Error('员工档案仅限当前个人工作区')
      if (method === 'saveEmployees' && !args.snapshot) throw Error('请提供完整员工档案')
      const snapshot = await request(target.root, target.token, [
        '/employee-directory',
        method === 'saveEmployees' ? args.snapshot : undefined,
      ])
      if (active !== p || !p.ready || target !== service) throw Error('此会话已结束')
      return snapshot
    }
    if (method === 'knowledge') {
      const req = payload as Methods['knowledge'][0]
      if (
        switching ||
        target !== service ||
        !target.info.personal ||
        !target.authority ||
        req?.namespace !== target.info.namespace ||
        !/^[a-z]{3,12}$/.test(req.operation)
      ) {
        throw Error('知识库仅限当前个人工作区')
      }
      const response = await request(
        target.root,
        target.token,
        ['/knowledge/' + req.operation, req.input],
        target.authority,
      )
      if (active !== p || !p.ready || target !== service || switching) throw Error('此工作区已关闭')
      return response
    }
    const outgoing = route(method, payload)
    let authority: string | undefined
    const knowledge = method === 'start' && (payload as Methods['start'][0]).knowledge
    const turn = method === 'start' ? (payload as Methods['start'][0]) : undefined
    const citation = turn?.vision
    if (
      citation !== undefined &&
      (!citation ||
        !vision ||
        !target.grants ||
        !target.info.personal ||
        citation.namespace !== target.info.namespace ||
        turn?.worker !== 'assistant' ||
        !turn.session ||
        turn.autoTeam ||
        turn.employees ||
        turn.webEmployees ||
        turn.record ||
        turn.knowledge)
    )
      throw Error('视觉结果只能由当前会话的主 Agent 独立读取')
    if (
      knowledge &&
      (!target.grants ||
        !target.info.personal ||
        knowledge.namespace !== target.info.namespace ||
        (payload as Methods['start'][0]).worker !== 'assistant' ||
        !(payload as Methods['start'][0]).session ||
        (payload as Methods['start'][0]).record)
    )
      throw Error('引用范围已失效，请重新选择')
    if (method === 'start' && target.grants && target.info.personal) {
      if (target !== service || switching) throw Error('会话已过期，请重新发送。')
      const body = outgoing[1] as Methods['start'][0]
      if (body.worker === 'assistant' && body.session && !body.record) {
        const level = target.grants.forRun(body.session, (payload as Methods['start'][0]).displayedAccess)
        const web =
          level !== 'read' && body.autoTeam && !body.employees
            ? webProfiles((payload as Methods['start'][0]).webEmployees ?? [])
            : []
        if (level !== 'ask' || web.length || knowledge || citation) {
          if (!target.authority) throw Error('未授权的工作区。')
          authority = target.authority
          outgoing[1] = {
            ...body,
            desktopAccess: level,
            ...(web.length ? { webEmployees: web } : {}),
            ...(knowledge ? { knowledge } : {}),
            ...(citation
              ? { vision: vision!.claim(citation.namespace, citation.ticket, body.session, body.model) }
              : {}),
          }
        }
      }
    }
    const result = await request(target.root, target.token, outgoing, authority)
    if (active !== p || !p.ready) throw Error('此会话已结束')
    if (method === 'health' && target.info.localModel) {
      return { ...result, inference: (await p.models.ready()) ? 'ready' : 'unavailable' }
    }
    return result
  })
  ipcMain.on('jagent:watch', async (event, key: number, topic: Topic, id: string, cursor: number) => {
    if (!trusted(event) || !Number.isSafeInteger(key) || subscriptions.has(key) || subscriptions.size >= 40)
      return
    if (!active?.ready) return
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
    if (!trusted(event) || !main || switching || !['config', 'restart', 'startup'].includes(kind)) return null
    const p = workspace()
    const { models } = p
    switching = true
    try {
      if (kind === 'startup' && (!hasStartup || !service?.info.canRestore)) return null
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
          unsubscribeAll()
          service.close()
          service = null
        }
      }
      const next = currentConnection(
        await (personalRestart
          ? models.activate()
          : restore
            ? startup()
            : connect(config, false, undefined, p.home)),
        p,
      )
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
          if(document.querySelector('[data-access="login"]')){
            const status=await window.jagent.access()
            const denied=async fn=>{try{await fn();return false}catch{return true}}
            return status.stage==='login' && (${app.isPackaged && process.platform === 'win32' ? 'status.identity.cli' : 'true'}) && !status.identity.account && !window.require && !window.process
              && !document.querySelector('.shell')
              && await denied(()=>window.jagent.call('runtime'))
              && await denied(()=>window.jagent.modelBook())
              && await denied(()=>window.jagent.connect('restart'))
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
  app.on('will-quit', (event) => {
    event.preventDefault()
    if (quitting) return
    quitting = true
    active?.models.close()
    unsubscribeAll()
    service?.close()
    void draining.then(() => app.exit(0))
  })
}
