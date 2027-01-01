import { useEffect, useState } from 'react'
import { supported, type KeyProvider } from '../shared/access'
import type { IdentityState } from '../shared/identity'
import type { Runtime } from '../shared/contracts'
import { endpointFor, newEntry, providers, type ModelBook, type ModelEntry } from '../shared/models'
import { Button, Check, Field, Icon, Select, errorText } from './ui'
import { OfficePreview } from './office/OfficePreview'

const api = window.jagent
const providerNames: Record<KeyProvider, string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  compatible: '兼容服务',
}
function draft(book: ModelBook, provider: KeyProvider) {
  const saved =
    book.entries.find((e) => e.provider === provider && e.id === book.defaultId) ??
    book.entries.find((e) => e.provider === provider && e.auth === 'key')
  if (saved) return { ...saved, auth: 'key' as const }
  const entry = newEntry(provider, 'm_' + crypto.randomUUID().replaceAll('-', '').slice(0, 16))
  entry.auth = 'key'
  if (provider === 'deepseek') entry.model = 'deepseek-flash'
  if (provider === 'compatible') entry.endpoint = ''
  return entry
}
function target(item?: ModelEntry) {
  if (!item?.endpoint.trim()) return { host: '', warning: '' }
  try {
    return { host: new URL(endpointFor(item.provider, item.endpoint)).host, warning: '' }
  } catch (e) {
    return { host: '', warning: errorText(e) }
  }
}
type Props = { account: NonNullable<IdentityState['account']>; connected: (runtime: Runtime) => void }
export function ProviderSetup({ account, connected }: Props) {
  const [book, load] = useState<ModelBook>()
  const [item, edit] = useState<ModelEntry>()
  const [choices, options] = useState<string[]>([])
  const [busy, wait] = useState('load')
  const [error, fail] = useState('')
  const [confirmReset, confirm] = useState(false)
  const [autoStart, remember] = useState(true)
  const [visible, reveal] = useState(false)
  const [preview, showPreview] = useState(false)
  const [catalogFailed, cannotList] = useState(false)
  const saved = book?.entries.find((e) => e.id === book.defaultId)
  const useCatalog = !!(
    saved?.hasKey &&
    item?.hasKey &&
    !item.apiKey?.trim() &&
    item.id === saved.id &&
    item.provider === saved.provider &&
    item.endpoint === saved.endpoint &&
    item.model === saved.model &&
    item.stream === saved.stream &&
    !catalogFailed
  )
  useEffect(() => {
    let alive = true
    async function read() {
      try {
        const value = await api.modelBook()
        if (!alive) return
        load(value)
        const chosen = value.entries.find((e) => e.id === value.defaultId)
        const provider = chosen?.provider
        edit(draft(value, provider && provider !== 'llama' ? provider : 'deepseek'))
        remember(!chosen || value.autoStart)
        if (chosen && value.autoStart && chosen.hasKey) {
          wait('resume')
          const runtime = await api.resume()
          if (alive && runtime) connected(runtime)
        }
      } catch (e) {
        if (alive) {
          cannotList(true)
          fail(errorText(e))
        }
      } finally {
        if (alive) wait('')
      }
    }
    void read()
    return () => {
      alive = false
    }
  }, [])
  function update(input: Partial<ModelEntry>) {
    if (!item) return
    fail('')
    if ('endpoint' in input || 'apiKey' in input) options([])
    if ('endpoint' in input) reveal(false)
    const inferred = item.model && item.name === item.model.slice(0, 54)
    edit({
      ...item,
      ...input,
      ...(inferred && 'model' in input ? { name: '' } : {}),
      ...('endpoint' in input ? { apiKey: undefined, hasKey: false } : {}),
    })
  }
  function select(provider: KeyProvider) {
    if (!book || item?.provider === provider) return
    fail('')
    reveal(false)
    options([])
    edit(draft(book, provider))
  }
  function report(e: unknown) {
    const message = errorText(e)
    fail(item?.apiKey && message.includes(item.apiKey) ? '验证失败，请检查密钥和服务地址。' : message)
  }
  async function discover() {
    if (!item || busy) return
    wait('list')
    fail('')
    reveal(false)
    try {
      const ids = await api.listModels(item)
      if (item.id === saved?.id && item.hasKey && !item.apiKey?.trim() && ids.includes(saved.model))
        cannotList(false)
      options(ids)
      if (!ids.includes(item.model)) update({ model: ids[0] })
    } catch (e) {
      report(e)
    } finally {
      wait('')
    }
  }
  async function submit() {
    if (!book || !item || busy) return
    fail('')
    wait('apply')
    reveal(false)
    try {
      if (useCatalog) {
        const runtime = await api.resume({ revision: book.revision, autoStart })
        if (!runtime) throw Error('未找到已保存的密钥，请重新填写。')
        connected(runtime)
        return
      }
      const entries = book.entries.filter((e) => e.id !== item.id)
      const next = await api.applyModels({
        ...book,
        autoStart,
        defaultId: item.id,
        entries: [...entries, item],
      })
      if (next) connected(next)
    } catch (e) {
      if (useCatalog) cannotList(true)
      report(e)
      wait('')
    }
  }
  async function reset() {
    wait('reset')
    try {
      await api.resetModels()
    } catch {
      fail('重置失败，请检查本机数据目录的写入权限。')
      wait('')
    }
  }
  async function logout() {
    wait('disconnect')
    try {
      await api.identity('disconnect')
    } catch (e) {
      report(e)
      wait('')
    }
  }
  const { host, warning } = target(item)
  const blocked = !!busy
  const valid = !!host && !!(item?.apiKey?.trim() || item?.hasKey)
  return (
    <section className="access-form provider-form" aria-label="配置模型服务">
      <header>
        <div className="split provider-heading">
          <h1>{busy === 'resume' ? '正在验证已保存的模型' : '连接你的模型'}</h1>
          {!confirmReset && busy !== 'resume' && (
            <Button
              className="access-link"
              icon="cube"
              disabled={blocked}
              title="使用内置示例，不需要 API Key"
              onClick={() => {
                reveal(false)
                showPreview(true)
              }}
            >
              体验办公室
            </Button>
          )}
        </div>
        {preview && <OfficePreview close={() => showPreview(false)} />}
        <div className="access-profile">
          <span title={account.login}>
            <Icon name="person" size={15} />@{account.login}
          </span>
          <Button className="access-link" disabled={blocked} onClick={logout}>
            切换账号
          </Button>
        </div>
      </header>
      {confirmReset ? (
        <section className="stack gap10" role="group" aria-label="确认重置">
          <b>清除这个账号的模型设置？</b>
          <small>将移除本机保存的模型、API Key 和角色绑定。会话、任务和文件会保留。此操作无法撤销。</small>
          <div className="r gap10">
            <Button disabled={blocked} onClick={() => confirm(false)}>
              取消
            </Button>
            <Button className="danger" disabled={blocked} onClick={reset}>
              确认清除
            </Button>
          </div>
        </section>
      ) : busy === 'resume' || busy === 'load' ? (
        <div className="access-note" role="status">
          <Icon name="refresh" />
          {busy === 'resume' ? '正在向服务商核对可用模型…' : '正在打开本机配置…'}
        </div>
      ) : item && book ? (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault()
            if (valid && item.model.trim()) void submit()
          }}
        >
          <fieldset disabled={blocked} className="access-fields">
            <div className="access-providers" role="group" aria-label="选择服务商">
              {supported.map((id) => (
                <button key={id} type="button" aria-pressed={id === item.provider} onClick={() => select(id)}>
                  {providerNames[id]}
                </button>
              ))}
            </div>
            {item.provider === 'compatible' && (
              <Field
                label="服务地址"
                id="access-url"
                hint={warning || '请先核对服务地址。远程服务使用 HTTPS，本机可用 HTTP。'}
              >
                <input
                  className="jinput"
                  type="url"
                  id="access-url"
                  aria-invalid={!!warning}
                  placeholder="https://gateway.example.com/v1"
                  value={item.endpoint}
                  onChange={(e) => update({ endpoint: e.target.value })}
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
            )}
            <div className="access-field">
              <div className="access-label">
                <label htmlFor="access-key">API Key</label>
                {host && (
                  <small title={host}>
                    <Icon name="lock" size={12} />
                    {host}
                  </small>
                )}
              </div>
              <div className="access-secret">
                <input
                  className="jinput"
                  id="access-key"
                  disabled={!host}
                  type={visible ? 'text' : 'password'}
                  spellCheck={false}
                  autoComplete="new-password"
                  maxLength={4096}
                  value={item.apiKey ?? ''}
                  placeholder={
                    !host
                      ? '确认服务地址后再填写 API Key'
                      : item.hasKey
                        ? '已加密保存，留空继续使用'
                        : '输入你的 ' + providers[item.provider].title + ' API Key'
                  }
                  onChange={(e) => update({ apiKey: e.target.value })}
                />
                <button
                  type="button"
                  disabled={!item.apiKey}
                  aria-pressed={visible}
                  aria-label={visible ? '隐藏密钥' : '显示密钥'}
                  onClick={() => reveal((v) => !v)}
                >
                  <Icon name="eye" size={18} />
                </button>
              </div>
            </div>
            <div className="access-field">
              <div className="access-label">
                <label htmlFor="access-model">模型 ID</label>
                {choices.length ? (
                  <Button className="access-link" onClick={() => options([])}>
                    手动填写
                  </Button>
                ) : (
                  <Button
                    icon="refresh"
                    size={13}
                    className="access-link"
                    disabled={!valid || blocked}
                    onClick={discover}
                  >
                    {busy === 'list' ? '读取中…' : '读取模型列表'}
                  </Button>
                )}
              </div>
              {choices.length ? (
                <Select
                  id="access-model"
                  describe={() => ({ icon: 'cube' })}
                  label="模型 ID"
                  value={item.model}
                  items={choices.map((id) => [id, id])}
                  change={(model) => update({ model })}
                />
              ) : (
                <input
                  id="access-model"
                  className="jinput"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={160}
                  value={item.model}
                  placeholder="填写模型 ID 或读取模型列表"
                  onChange={(e) => update({ model: e.target.value })}
                />
              )}
            </div>
            {item.provider === 'compatible' && (
              <Check label="流式输出" checked={item.stream} change={(stream) => update({ stream })}>
                流式输出
              </Check>
            )}
            <Check label="下次登录后自动验证" checked={autoStart} change={remember}>
              下次登录后自动核对模型列表并进入
            </Check>
            <Button
              className="primary access-submit"
              type="submit"
              disabled={blocked || !valid || !item.model.trim()}
            >
              {busy === 'apply' ? '正在验证连接…' : useCatalog ? '核对列表并进入工作台' : '验证并进入工作台'}
              <Icon name="right" size={17} />
            </Button>
          </fieldset>
        </form>
      ) : null}
      {error && (
        <p className="access-error" role="alert">
          {error}
        </p>
      )}
      {!confirmReset && !blocked && error && (!book || book.entries.length > 0) && (
        <Button
          className="access-link"
          onClick={() => {
            reveal(false)
            confirm(true)
          }}
        >
          重置此账号的模型设置
        </Button>
      )}
      {!confirmReset && item && !['resume', 'load'].includes(busy) && (
        <div className="access-note">
          <Icon name="shield" size={17} />
          <span>
            {useCatalog
              ? '沿用本机已保存的密钥，只核对模型列表，不发送对话。'
              : catalogFailed && saved?.hasKey && !item.apiKey
                ? '模型列表验证未通过。确认密钥和服务地址后，可改用一次简短的模型请求验证，可能产生少量费用。'
                : '密钥由系统加密保存在本机。验证会向所选服务商发送一次简短的模型请求，可能产生少量费用。'}
          </span>
        </div>
      )}
    </section>
  )
}
