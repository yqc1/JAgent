import { BrowserWindow, ipcMain, session, type IpcMainInvokeEvent } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import {
  checkFields,
  trainingSites,
  website,
  type WebMethods,
  type PageKind,
  type PageScan,
  type FieldShape,
} from '../shared/web-employee'
import { operatePage, pageErrors, type PageCommand } from './web-controls'
import { practicePage } from './web-practice'

type Approval = { id: string; expires: number; fields: FieldShape[]; values: string[] }
interface Site {
  win: BrowserWindow
  kind: PageKind
  origin: string
  revision: number
  busy: boolean
  last?: PageScan
  approval?: Approval
  timer?: ReturnType<typeof setTimeout>
}
type Handlers = {
  [K in keyof WebMethods]: (
    input: WebMethods[K][0],
    parent: BrowserWindow,
  ) => Promise<WebMethods[K][1]> | WebMethods[K][1]
}

const changed = '业务页面已变化或关闭，请重新打开并核对。'
const sameOrigin = (url: string, origin: string) => {
  try {
    const target = new URL(url)
    return target.protocol === 'https:' && !target.username && !target.password && target.origin === origin
  } catch {
    return false
  }
}

// One isolated, unprivileged browser per explicit operation. Remote pages have no preload or IPC access.
export class WebWindows {
  private sites = new Map<string, Site>()
  constructor(private readonly hidden: boolean) {}
  private close(id: string) {
    const site = this.sites.get(id)
    if (!site) return
    this.sites.delete(id)
    if (!site.win.isDestroyed()) site.win.destroy()
  }
  reset() {
    for (const id of this.sites.keys()) this.close(id)
  }
  private discard(site: Site) {
    if (site.timer) clearTimeout(site.timer)
    site.approval = undefined
    site.timer = undefined
  }
  private find(id: string) {
    const site = this.sites.get(id)
    if (!site || site.win.isDestroyed()) throw Error(changed)
    return site
  }
  private async open(parent: BrowserWindow, input: WebMethods['open'][0]) {
    const { kind } = input
    if (kind !== 'source' && kind !== 'target') throw Error('请选择来源或目标页面。')
    const start = website(input.start)
    const practice = start === trainingSites[kind]
    if (!practice && (this.hidden || Object.values(trainingSites).includes(start)))
      throw Error('请使用对应的练习系统。')
    const origin = new URL(start).origin
    for (const [id, old] of this.sites) if (old.kind === kind) this.close(id)
    const id = randomUUID()
    const scope = session.fromPartition('jagent-site-' + id, { cache: false })
    scope.setPermissionRequestHandler((_wc, _permission, respond) => respond(false))
    scope.setPermissionCheckHandler(() => false)
    scope.on('will-download', (event) => event.preventDefault())
    scope.setDevicePermissionHandler(() => false)
    if (practice) {
      scope.protocol.handle('https', (req) =>
        req.url === start
          ? new Response(practicePage(kind), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
          : new Response('', { status: 404 }),
      )
    }
    scope.webRequest.onBeforeRequest((request, done) => {
      const url = request.url
      const target = request.resourceType === 'mainFrame' || request.resourceType === 'subFrame'
      const allow = practice
        ? url === start
        : target
          ? sameOrigin(url, origin)
          : /^(?:https|wss|data|blob):/.test(url)
      done({ cancel: !allow })
    })
    const win = new BrowserWindow({
      show: false,
      width: 1040,
      height: 795,
      minWidth: 580,
      minHeight: 480,
      autoHideMenuBar: true,
      fullscreenable: false,
      title: 'JAgent · ' + (kind === 'source' ? '读取来源' : '填入目标') + ' · ' + origin,
      webPreferences: {
        session: scope,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: false,
        spellcheck: false,
        disableDialogs: true,
        backgroundThrottling: !this.hidden,
      },
    })
    const site: Site = { win, origin, kind, revision: 0, busy: false }
    this.sites.set(id, site)
    const wc = win.webContents
    // Never let a page replace the trusted origin shown by the native title bar.
    wc.on('page-title-updated', (event) => event.preventDefault())
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-attach-webview', (event) => event.preventDefault())
    wc.on('will-navigate', (event, url) => {
      if (!sameOrigin(url, origin)) event.preventDefault()
    })
    wc.on('will-redirect', (event, url) => {
      if (!sameOrigin(url, origin)) event.preventDefault()
    })
    wc.on('did-start-navigation', (_event, _address, _inPage, mainFrame) => {
      if (!mainFrame) return
      site.revision++
      site.last = undefined
      this.discard(site)
    })
    win.on('closed', () => {
      this.sites.delete(id)
      this.discard(site)
      if (practice) scope.protocol.unhandle('https')
      void scope.clearStorageData().catch(() => {})
      void scope.closeAllConnections().catch(() => {})
    })
    try {
      const timer = setTimeout(() => this.close(id), 30000)
      try {
        await win.loadURL(start)
      } finally {
        clearTimeout(timer)
      }
      if (parent.isDestroyed() || this.find(id) !== site || !sameOrigin(wc.getURL(), origin))
        throw Error(changed)
      if (!this.hidden && !practice) win.show()
      return id
    } catch {
      this.close(id)
      throw Error('无法打开该系统，请检查网址、网络及登录跳转。暂不支持跨域登录。')
    }
  }
  private async run(site: Site, command: PageCommand) {
    const wc = site.win.webContents
    const revision = site.revision
    if (site.busy || wc.isLoadingMainFrame() || !sameOrigin(wc.getURL(), site.origin)) throw Error(changed)
    site.busy = true
    let guidance = ''
    try {
      const until = Date.now() + 12000
      // Report only stable codes. Never echo a page exception, URL or field value.
      const code =
        '(' +
        operatePage.toString() +
        ')(' +
        JSON.stringify({ ...command, until }) +
        ').catch(e => ({ blocked: typeof e?.jagentStop === "string" ? e.jagentStop : "", writing: e?.writing !== false }))'
      let timer: ReturnType<typeof setTimeout> | undefined
      const result: Awaited<ReturnType<typeof operatePage>> | { blocked: string; writing: boolean } =
        await Promise.race([
          wc.executeJavaScriptInIsolatedWorld(1003, [{ code }]),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(Error(changed)), 12000)
          }),
        ]).finally(() => clearTimeout(timer))
      if (site.win.isDestroyed() || site.revision !== revision || !sameOrigin(wc.getURL(), site.origin))
        throw Error(changed)
      if ('blocked' in result) {
        if (Object.hasOwn(pageErrors, result.blocked) && (command.action !== 'fill' || !result.writing)) {
          const msg = pageErrors[result.blocked as keyof typeof pageErrors]
          guidance = command.action === 'fill' ? '未填入。' + msg : msg
        }
        throw Error(changed)
      }
      return result
    } catch {
      site.last = undefined
      this.discard(site)
      if (guidance) throw Error(guidance)
      if (command.action === 'fill') throw Error('页面已变化，可能部分填入。请检查原网页，不要直接重试。')
      if (command.action === 'preview')
        throw Error('请检查字段是否为空、格式和选项是否匹配，或重新识别网页。')
      throw Error('未能读取。请先在业务窗口完成登录，再打开表头明确的单张表格或有标签的表单。')
    } finally {
      site.busy = false
    }
  }
  private checked(handle: string, ticket: string, fields: FieldShape[], kind: PageKind) {
    const site = this.find(handle)
    if (site.busy || site.kind !== kind || !site.last || site.last.ticket !== ticket) throw Error(changed)
    checkFields(fields, site.last.fields)
    return site
  }
  install(authorize: (event: IpcMainInvokeEvent) => BrowserWindow) {
    const handlers: Handlers = {
      open: (input, parent) => this.open(parent, input),
      close: ({ handle }) => this.close(handle),
      show: ({ handle }) => {
        const { win } = this.find(handle)
        if (!this.hidden) {
          win.show()
          win.focus()
        }
      },
      scan: async ({ handle }) => {
        const site = this.find(handle)
        if (site.busy) throw Error('正在识别该页面。')
        site.last = undefined
        this.discard(site)
        const { origin, kind } = site
        const { fields } = await this.run(site, { action: 'scan', kind, origin })
        const url = new URL(site.win.webContents.getURL())
        // Store no navigation strings, queries, record IDs or login redirects in the recipe.
        const route = url.pathname + url.hash.split('?')[0]
        const fingerprint = createHash('sha256')
          .update(JSON.stringify([kind, origin, route, fields]))
          .digest('hex')
        return (site.last = { fields, ticket: randomUUID(), fingerprint })
      },
      read: async ({ handle, ticket, fields }) => {
        const site = this.checked(handle, ticket, fields, 'source')
        const { sheet } = await this.run(site, {
          action: 'read',
          kind: 'source',
          origin: site.origin,
          fields,
        })
        if (!sheet) throw Error('没有可用的表格。')
        return sheet
      },
      options: async ({ handle, ticket, fields }) => {
        const site = this.checked(handle, ticket, fields, 'target')
        if (fields.some((f) => f.type !== 'select')) throw Error('仅允许读取已选择的下拉选项。')
        const { options } = await this.run(site, {
          action: 'options',
          kind: 'target',
          origin: site.origin,
          fields,
        })
        if (!options) throw Error('未能读取网页选项。')
        return options
      },
      preview: async ({ handle, ticket, fields, values }) => {
        const site = this.checked(handle, ticket, fields, 'target')
        this.discard(site)
        if (
          !Array.isArray(values) ||
          fields.length !== values.length ||
          values.some((v) => typeof v !== 'string' || v.length > 500 || !v.trim())
        )
          throw Error('请核对每一项待填内容，每项最多 500 字。')
        await this.run(site, { action: 'preview', kind: 'target', origin: site.origin, fields, values })
        if (site.last?.ticket !== ticket) throw Error(changed)
        site.approval = { id: randomUUID(), expires: Date.now() + 120000, fields, values }
        site.timer = setTimeout(() => this.discard(site), 120000)
        return site.approval.id
      },
      discard: ({ handle }) => this.discard(this.find(handle)),
      fill: async ({ handle, approval }) => {
        const site = this.find(handle)
        const approved = site.approval
        this.discard(site)
        if (!approved || approved.id !== approval || approved.expires < Date.now() || site.kind !== 'target')
          throw Error('预览已失效，请重新核对。')
        site.last = undefined
        await this.run(site, {
          action: 'fill',
          kind: 'target',
          origin: site.origin,
          fields: approved.fields,
          values: approved.values,
        })
        if (!this.hidden) site.win.show()
      },
    }
    const register = <K extends keyof WebMethods>(method: K) => {
      ipcMain.handle('web:' + method, (event, input: WebMethods[K][0]) =>
        handlers[method](input, authorize(event)),
      )
    }
    for (const key of Object.keys(handlers) as (keyof WebMethods)[]) register(key)
  }
}
