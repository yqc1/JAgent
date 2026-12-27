import type { FieldShape, PageKind, Sheet } from '../shared/web-employee'

// Keep guidance in the trusted host. The isolated page can only report a known code.
export const pageErrors = {
  timeout: '本次操作已超时。',
  site: '网页已变化，请返回已确认的系统。',
  login: '登录或验证页面不参与识别，请先自行登录并打开业务页面。',
  table: '请打开只包含一张标准数据表的页面。',
  headers: '请使用没有合并表头的列表。',
  empty: '没有可用字段，请检查页面、标签与权限。',
  duplicate: '字段名称重复，无法可靠区分，请打开单一业务表单。',
  refresh: '页面已刷新或字段已变化，请重新识别。',
  fields: '所选字段不匹配，请重新识别。',
  source: '请先指定来源表格。',
  row: '表格行结构不一致，未读取记录。',
  editable: '表格内含编辑控件或合并项，未读取记录。',
  long: '内容过长，请缩小读取范围。',
  occupied: '字段已有内容或尚未输完，请在业务窗口核对。JAgent 只填写空白字段。',
  option: '找不到唯一匹配的选项，请对照原网页修改后再预览。',
  length: '内容超过网页允许的长度。',
  format: '字段类型或格式不符合页面规则，请修改。',
  different: '请选择同一张表单内的字段。',
  large: '页面表单过大，请手动填写。',
  complex: '页面内容过多，请手动填写。',
  context: '表单上下文已改变，请重新预览。',
  window: '业务窗口已变化，请重新预览。',
  credentials: '表单还含有账号、凭据或附件，无法核对记录，请改在原网页手动填写。',
  oversize: '表单内容过长，请手动填写。',
  limit: '页面信息过长，请手动填写。',
  customer: '当前客户或单据已变化，请重新核对。',
  preview: '网页在预览后发生变化，请重新预览。',
  changed: '网页中途改变，请核对已填内容。',
  manual: '请核对填写结果。',
  handled: '网页处理了输入，请手动确认实际结果。',
} as const
type Reason = keyof typeof pageErrors

export type PageCommand = { kind: PageKind; origin: string; until?: number } & (
  | { action: 'scan' }
  | { action: 'read'; fields: FieldShape[] }
  | { action: 'options'; fields: FieldShape[] }
  | { action: 'preview' | 'fill'; fields: FieldShape[]; values: string[] }
)

// Serialized once per explicit operation into an isolated DOM world, with no Node or JAgent bridge.
// Keep this function self-contained. No listeners, screenshots, keystrokes or page-provided scripts.
export async function operatePage(command: PageCommand): Promise<{
  fields: FieldShape[]
  sheet?: Sheet
  options?: string[][]
}> {
  type Editor = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  let writing = false
  const blocked = (reason: Reason) => Object.assign(Error(reason), { jagentStop: reason, writing })
  const reject = (reason: Reason): never => {
    throw blocked(reason)
  }
  const visible = (e: Element) =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    !e.closest('[hidden],[inert],[aria-hidden="true"]') &&
    e.getBoundingClientRect().width > 0 &&
    e.getBoundingClientRect().height > 0
  const sensitive =
    /(?:pass(word|wd|code)?|pwd|captcha|credential|secret|token|authenticat|otp|one-time|cc-|credit.?card|cvv|cvc|social.security|api.?key|user.?name|signin|login|verification.code|pin.code|auth.code|second.factor|security.code|member.password|bankcard|one.time.code|secret.key|verificationcode|验证码|支付口令|卡号|账号|账户名|用户名|动态码|授权码|令牌|校验码|短信码|密码|口令|密钥|登录|登入|身份[证證]|银行卡|支付|卡号|安全码|助记词|令牌)/i
  const clean = (s: string) =>
    s
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/^[*＊]\s*|\s*[:：*＊]$/g, '')
      .trim()
  const labelOk = (s: string) =>
    s.length > 0 &&
    s.length <= 40 &&
    !sensitive.test(s) &&
    !/[<>{}\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)
  const credentials =
    'input[type=password i],input[autocomplete~=one-time-code i],input[autocomplete~=current-password i],input[autocomplete~=new-password i],input[autocomplete~=username i]'
  const guard = () => {
    if (command.until && Date.now() > command.until) reject('timeout')
    if (location.origin !== command.origin || document.readyState === 'loading') reject('site')
    if (Array.from(document.querySelectorAll(credentials)).some(visible)) reject('login')
  }
  const editorLabel = (el: Editor) => {
    if (
      !visible(el) ||
      el.matches(':disabled,[readonly],[aria-disabled=true],[aria-readonly=true]') ||
      sensitive.test([el.autocomplete, el.id, el.name, el.getAttribute('placeholder') ?? ''].join(' ')) ||
      el.form?.querySelector(credentials)
    )
      return ''
    const caption = (element: Element | undefined) => {
      if (!element || !visible(element)) return ''
      return Array.from(element.childNodes)
        .map((n) => {
          if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? ''
          if (
            n instanceof HTMLElement &&
            visible(n) &&
            !n.matches('input,textarea,select,button,script,style') &&
            !n.querySelector('input,textarea,select,button')
          )
            return n.innerText
          return ''
        })
        .join(' ')
    }
    const namedBy = el
      .getAttribute('aria-labelledby')
      ?.trim()
      .split(/\s+/)
      .map((id) => caption(document.getElementById(id) ?? undefined))
      .join(' ')
    const label = clean(el.getAttribute('aria-label') || namedBy || caption(el.labels?.[0]))
    return labelOk(label) ? label : ''
  }
  const editorKey = (el: Editor) =>
    JSON.stringify([
      editorLabel(el),
      el.id,
      el.name,
      el.type,
      el.autocomplete,
      el.form?.action,
      el.form?.method,
      el.getAttribute('pattern'),
      el.getAttribute('min'),
      el.getAttribute('max'),
      el.getAttribute('maxlength'),
      el.getAttribute('minlength'),
    ])
  guard()
  const fields: FieldShape[] = []
  const slots: number[] = []
  const refs: Element[] = []
  const editors: Editor[] = []
  let table: HTMLTableElement | undefined
  if (command.kind === 'source') {
    const choices = Array.from(document.querySelectorAll('table')).filter(
      (t) => visible(t) && t.tHead?.rows.length === 1 && t.tBodies.length > 0,
    )
    if (choices.length !== 1) reject('table')
    table = choices[0]
    refs.push(table)
    const columns = Array.from(table.tHead!.rows[0].cells)
    for (const [i, cell] of columns.entries()) {
      if (cell.colSpan !== 1 || cell.rowSpan !== 1) reject('headers')
      if (!visible(cell)) continue
      const label = clean(cell.innerText)
      if (!labelOk(label)) continue
      fields.push({ label, type: 'column' })
      refs.push(cell)
      slots.push(i)
    }
  } else {
    const choices = Array.from(document.querySelectorAll<Editor>('input,select,textarea'))
    for (const el of choices) {
      const label = editorLabel(el)
      if (!label) continue
      const type =
        el instanceof HTMLInputElement ? el.type : el instanceof HTMLSelectElement ? 'select' : 'textarea'
      if (type !== 'text' && type !== 'number' && type !== 'date' && type !== 'select' && type !== 'textarea')
        continue
      if (el instanceof HTMLSelectElement && el.multiple) continue
      fields.push({ label, type })
      refs.push(el)
      editors.push(el)
    }
  }
  if (!fields.length || fields.length > 96) reject('empty')
  if (new Set(fields.map((f) => f.label)).size !== fields.length) reject('duplicate')
  const isolated = globalThis as typeof globalThis & {
    __jagentSnapshot?: {
      refs: Element[]
      address: string
      schema: string
      approved?: { keys: string[]; form: HTMLFormElement | null; peers: Editor[]; digest: string }
    }
  }
  const schema = JSON.stringify([fields, editors.map(editorKey)])
  if (command.action === 'scan') {
    isolated.__jagentSnapshot = { refs, address: location.href, schema }
    return { fields }
  }
  const last = isolated.__jagentSnapshot
  if (
    !last ||
    last.address !== location.href ||
    last.schema !== schema ||
    last.refs.length !== refs.length ||
    refs.some((node, i) => last.refs[i] !== node)
  )
    throw blocked('refresh')
  const indexes = command.fields.map((f) =>
    fields.findIndex((item) => item.label === f.label && item.type === f.type),
  )
  if (
    !indexes.length ||
    indexes.length > 12 ||
    indexes.includes(-1) ||
    new Set(indexes).size !== indexes.length
  )
    reject('fields')
  if (command.action === 'options') {
    const options = indexes.map((i) => {
      const el = editors[i]
      if (!(el instanceof HTMLSelectElement) || el.options.length > 100) return []
      const names = Array.from(el.options)
        .filter((o) => !o.matches(':disabled,[hidden]') && !o.closest('optgroup[hidden]') && o.value)
        .map((o) => o.label.trim())
      if (
        names.some((n) => !n || n.length > 96 || /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(n)) ||
        new Set(names).size !== names.length
      )
        return []
      return names
    })
    return { fields, options }
  }
  if (command.action === 'read') {
    if (!table) throw blocked('source')
    const rows: string[][] = []
    const width = table.tHead!.rows[0].cells.length
    for (const body of table.tBodies)
      for (const row of body.rows) {
        if (!visible(row)) continue
        if (rows.length === 50) return { fields, sheet: { rows, more: true } }
        if (row.cells.length !== width) reject('row')
        rows.push(
          indexes.map((i) => {
            const cell = row.cells[slots[i]]
            if (
              cell.rowSpan !== 1 ||
              cell.colSpan !== 1 ||
              !visible(cell) ||
              cell.querySelector('input,select,textarea,table,[contenteditable]')
            )
              reject('editable')
            const value = cell.innerText.trim()
            if (value.length > 500) reject('long')
            return value
          }),
        )
      }
    return { fields, sheet: { rows, more: false } }
  }
  const targets = indexes.map((index, i) => {
    const node = editors[index]
    const text = command.values[i]
    if (!node || !text.trim() || text.length > 500 || node.value !== '' || node.validity.badInput)
      throw blocked('occupied')
    if (node instanceof HTMLSelectElement) {
      const options = Array.from(node.options).filter(
        (o) =>
          !o.matches(':disabled,[hidden]') &&
          !o.closest('optgroup[hidden]') &&
          o.label.trim() === text &&
          !!o.value,
      )
      if (
        options.length !== 1 ||
        Array.from(node.options).filter((o) => o.value === options[0].value).length !== 1
      )
        reject('option')
      return { node, value: options[0].value }
    }
    if (node.maxLength >= 0 && text.length > node.maxLength) reject('length')
    const probe = node.cloneNode(false) as HTMLInputElement | HTMLTextAreaElement
    probe.value = text
    if (probe.value !== text || !probe.validity.valid) reject('format')
    return { node, value: text }
  })
  if (targets.some((t) => t.node.form !== targets[0].node.form)) reject('different')
  const keyFor = (node: Editor, value: string) =>
    JSON.stringify([
      editorKey(node),
      node instanceof HTMLSelectElement
        ? Array.from(node.options)
            .filter((o) => o.value === value)
            .map((o) => [o.value, o.label, o.matches(':disabled,[hidden]'), !!o.closest('optgroup[hidden]')])
        : null,
    ])
  const keys = targets.map(({ node, value }) => keyFor(node, value))
  const form = targets[0].node.form
  // A drawer may swap the customer or a hidden record ID without changing URL or replacing
  // any editor. Compare inside this isolated world. No unselected values leave the page,
  // and only a digest survives between the preview and the one-shot confirmation.
  // Match the visible record around the form as well as the form itself. A modal
  // commonly keeps its title, customer ID or read-only output outside <form>.
  const modal = 'dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]'
  const container = (node: Element) =>
    node.closest(modal) ?? node.closest('main,[role="main"]') ?? document.body
  const owner = container(targets[0].node)
  // Customer selectors and read-only IDs often sit beside the form in a drawer.
  // Include all its controls and any associated by the native form attribute.
  if (targets.some(({ node }) => container(node) !== owner) || (form && !owner.contains(form)))
    reject('different')
  const peers = () =>
    Array.from(document.querySelectorAll<Editor>('input,select,textarea')).filter(
      (el) => (owner.contains(el) || (form && el.form === form)) && !targets.some((t) => t.node === el),
    )
  const others = peers()
  if (others.length > 256) reject('large')
  const identity = (element: Element) => [
    element.tagName,
    element.id,
    element.getAttribute('role'),
    element.getAttribute('aria-label'),
    element.getAttribute('aria-current'),
    element.getAttribute('aria-selected'),
    element.getAttribute('aria-pressed'),
    element
      .getAttribute('aria-labelledby')
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.innerText),
    (element as HTMLElement).dataset,
  ]
  const visibleContext = () => {
    const parts: unknown[] = []
    const walker = document.createTreeWalker(owner, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    let visited = 0
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (++visited > 6144) reject('complex')
      if (n instanceof Element) {
        // A selected row can switch without a text change. Watch record IDs
        // on wrappers too, including wrappers with no text of their own.
        if (
          n.matches(
            '[data-id],[data-key],[data-customer-id],[data-record-id],[data-order-id],[data-account-id],[aria-current],[aria-selected],[aria-pressed]',
          )
        )
          parts.push(identity(n))
        continue
      }
      const parent = n.parentElement
      if (!parent || parent.closest('script,style,template,noscript,input,textarea,select')) continue
      const text = n.textContent?.trim()
      if (text && visible(parent)) parts.push([identity(parent), text])
    }
    return parts
  }
  const context = () => {
    const controls = peers()
    if (others.length !== controls.length || controls.some((el, i) => others[i] !== el)) reject('context')
    if (targets.some(({ node }) => container(node) !== owner) || (form && !owner.contains(form)))
      reject('window')
    const ancestors = targets.map(({ node }) => {
      const path: unknown[] = []
      for (let el: Element | null = node; el; el = el.parentElement) path.push(identity(el))
      return path
    })
    const data = controls.map((el) => {
      const key = [
        el.id,
        el.name,
        el.type,
        el.autocomplete,
        el.getAttribute('aria-label'),
        el.getAttribute('placeholder'),
      ]
      if (el.matches(credentials) || sensitive.test(key.join(' ')) || el.type === 'file')
        return reject('credentials')
      if (el.value.length > 8192) reject('oversize')
      return [
        key,
        identity(el),
        el.form?.id,
        el.value,
        el.validity.badInput,
        el instanceof HTMLInputElement ? el.checked : null,
        el instanceof HTMLSelectElement
          ? Array.from(el.selectedOptions, (o) => [o.index, o.value, o.label])
          : null,
      ]
    })
    const state = JSON.stringify([
      document.title,
      identity(owner),
      form && identity(form),
      ancestors,
      visibleContext(),
      data,
    ])
    if (state.length > 131072) reject('limit')
    return state
  }
  const state = context()
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state))),
  ).join('.')
  const stable = () => {
    guard()
    if (
      location.href !== last.address ||
      targets.some(({ node }) => !node.isConnected || node.form !== form || node.validity.badInput) ||
      state !== context()
    )
      reject('customer')
  }
  stable()
  if (command.action === 'preview') {
    last.approved = { keys, form, peers: others, digest }
  } else if (command.action === 'fill') {
    delete isolated.__jagentSnapshot
    const approved = last.approved
    if (
      !approved ||
      form !== approved.form ||
      approved.digest !== digest ||
      approved.peers.length !== others.length ||
      others.some((el, i) => el !== approved.peers[i]) ||
      keys.length !== approved.keys.length ||
      keys.some((key, i) => key !== approved.keys[i])
    )
      reject('preview')
    for (const [i, { node, value }] of targets.entries()) {
      stable()
      if (
        node.form !== form ||
        keyFor(node, value) !== keys[i] ||
        !node.isConnected ||
        !visible(node) ||
        node.value !== '' ||
        node.validity.badInput ||
        node.matches(':disabled,[readonly]') ||
        last.address !== location.href
      )
        reject('changed')
      writing = true
      node.value = value
      node.dispatchEvent(new Event('input', { bubbles: true }))
      stable()
      if (!node.isConnected || node.value !== value || keyFor(node, value) !== keys[i]) reject('manual')
      node.dispatchEvent(new Event('change', { bubbles: true }))
      stable()
      if (!node.isConnected || node.value !== value) reject('handled')
    }
    if (
      targets.some(
        ({ node, value }, i) =>
          !node.isConnected || node.value !== value || node.form !== form || keyFor(node, value) !== keys[i],
      )
    )
      reject('handled')
  }
  return { fields }
}
