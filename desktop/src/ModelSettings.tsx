import { useEffect, useState } from 'react'
import {
  assignments,
  emptyBook,
  newEntry,
  normalizeBook,
  providers,
  type ModelBook,
  type ModelEntry,
  type ProfileRole,
  type Provider,
} from '../shared/models'
import { api, useDesk } from './controller'
import {
  Button,
  Check,
  Empty,
  Face,
  Field,
  Hit,
  IB,
  Icon,
  Modal,
  Notice,
  Pill,
  Select,
  cx,
  errorText,
} from './ui'
import { ModelFields } from './ModelFields'

const roles = Object.keys(assignments) as ProfileRole[]
const providersInOrder: Provider[] = ['deepseek', 'openai', 'anthropic', 'compatible', 'llama']
export function nameFor(item: ModelEntry) {
  return item.name.trim() || item.model.trim() || providers[item.provider].title
}

function Bindings({ book, change }: { book: ModelBook; change: (book: ModelBook) => void }) {
  const { runtime } = useDesk()
  const fallback = book.entries.find((e) => e.id === book.defaultId)
  function describe(id: string) {
    const entry = book.entries.find((m) => m.id === id)
    if (!entry) return { icon: 'link' }
    return {
      icon: entry.provider === 'llama' ? 'monitor' : 'cube',
      note: entry.model && nameFor(entry) !== entry.model ? entry.model : providers[entry.provider].title,
    }
  }
  const choices = book.entries.map((entry): [string, string] => [entry.id, nameFor(entry)])
  return (
    <div className="stack gap20">
      <div className="stack tight">
        <h2>Agent 模型绑定</h2>
        <small>日常对话默认使用主 Agent 的模型。会话中可以单独切换。</small>
      </div>
      <Field label="工作区默认模型" id="default-model">
        <Select
          id="default-model"
          describe={describe}
          label="工作区默认模型"
          items={choices.map(
            ([id, label]) =>
              [
                id,
                label,
                !!runtime.requiresKey && book.entries.find((e) => e.id === id)?.provider === 'llama',
              ] as const,
          )}
          value={book.defaultId}
          change={(defaultId) => change({ ...book, defaultId })}
        />
      </Field>
      <div className="divider" />
      <div className="stack gap10">
        {roles
          .filter((role) => role === 'assistant' || book.customerExample)
          .map((role, i) => (
            <div className="model-binding" key={role}>
              <Face id={['atlas', 'lumen', 'echo', 'nova'][i]} size={36} />
              <div className="stack tight">
                <b>{assignments[role]}</b>
                <small>{i > 0 ? '仅用于客户咨询示例' : '个人会话与本地任务'}</small>
              </div>
              <Select
                label={assignments[role] + '的模型'}
                describe={describe}
                value={book.bindings[role] ?? ''}
                items={[['', '跟随默认 · ' + (fallback ? nameFor(fallback) : '')], ...choices]}
                change={(value) => change({ ...book, bindings: { ...book.bindings, [role]: value } })}
              />
            </div>
          ))}
      </div>
      <div className="stack gap6">
        <Check
          label="启用客户咨询示例"
          checked={!!book.customerExample}
          change={(customerExample) => change({ ...book, customerExample })}
        >
          启用客户咨询示例
        </Check>
        <small>保存后加载演示面板和三个示例角色。关闭后隐藏这些入口，旧任务记录仍保留。</small>
      </div>
      {book.customerExample && (
        <Notice icon="flow" title="内置协作示例 · 客户咨询">
          日常对话只发给主
          Agent。三个示例角色不读取工作目录。事实梳理与核对信息并行执行，汇总撰写会收到两项产出。请仅选择能接收这些业务数据的服务。
        </Notice>
      )}
    </div>
  )
}

export function ModelSettings() {
  const { setModal, working, runtime, connected, health } = useDesk()
  const [book, setBook] = useState<ModelBook>(emptyBook)
  const [loaded, setLoaded] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [focus, setFocus] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<'remove' | 'discard' | ''>('')
  useEffect(() => {
    if (!dirty) return
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])
  useEffect(() => {
    let current = true
    api.modelBook().then(
      (data) => {
        if (!current) return
        setBook(data)
        setFocus(data.defaultId)
        setLoaded(true)
      },
      (e) => {
        if (current) setError(errorText(e))
      },
    )
    return () => {
      current = false
    }
  }, [])
  const selected = book.entries.find((e) => e.id === focus)
  const blocked = !!busy
  const editing = loaded && !blocked && !confirm
  function change(next: ModelBook) {
    setBook(next)
    setDirty(true)
    setConfirm('')
    setError('')
  }
  function select(id: string) {
    setFocus(id)
    setConfirm('')
    setError('')
  }
  function add(provider: Provider = runtime.requiresKey ? 'deepseek' : 'compatible') {
    const entry = newEntry(provider, 'm_' + crypto.randomUUID().replaceAll('-', '').slice(0, 16))
    if (runtime.requiresKey && provider !== 'llama') entry.auth = 'key'
    if (runtime.requiresKey && provider === 'compatible') entry.endpoint = ''
    change({
      ...book,
      entries: [...book.entries, entry],
      defaultId: book.defaultId || entry.id,
      autoStart: book.entries.length ? book.autoStart : true,
    })
    select(entry.id)
  }
  function remove() {
    const entries = book.entries.filter((entry) => entry.id !== focus)
    const bindings = Object.fromEntries(Object.entries(book.bindings).filter(([, value]) => value !== focus))
    const nextDefault = entries.find((entry) => !runtime.requiresKey || entry.provider !== 'llama')
    if (entries.length && !nextDefault) {
      setConfirm('')
      setError('工作台需要有 API Key 的默认模型。请先添加其他服务商，或先移除本机模型。')
      return
    }
    const defaultId = book.defaultId === focus ? (nextDefault?.id ?? '') : book.defaultId
    change({ ...book, entries, defaultId, bindings })
    select(defaultId)
  }
  function close() {
    if (blocked) return
    if (dirty) setConfirm('discard')
    else setModal(null)
  }
  async function apply() {
    if (working || blocked) return
    setError('')
    setBusy('apply')
    try {
      const submitted = normalizeBook(book)
      const next = await api.applyModels(submitted)
      if (next) connected(next)
    } catch (e) {
      setError(errorText(e))
      setBusy('')
    }
  }
  const title = book.entries.length
    ? '保存并应用'
    : runtime.requiresKey
      ? '清除密钥并重新设置'
      : '保存并返回示例'
  return (
    <Modal
      title="模型与服务"
      icon="cube"
      className="models-dialog"
      close={close}
      footer={
        confirm ? (
          <>
            <small className="grow">
              {confirm === 'discard' ? '放弃未保存的更改？' : '移除后相关角色将跟随默认模型，保存后生效。'}
            </small>
            <Button className="ghost" onClick={() => setConfirm('')}>
              继续编辑
            </Button>
            <Button className="danger" onClick={confirm === 'discard' ? () => setModal(null) : remove}>
              {confirm === 'discard' ? '放弃更改' : '确认移除'}
            </Button>
          </>
        ) : (
          <>
            <div className="grow model-feedback" aria-live="polite">
              {error ? (
                <small role="alert" className="red">
                  {error}
                </small>
              ) : working ? (
                <small className="amber">请先结束运行或处理待审批任务。</small>
              ) : book.entries.length ? (
                <Check
                  label={runtime.requiresKey ? '登录后自动验证模型' : '启动时使用个人模型'}
                  disabled={!editing}
                  checked={book.autoStart}
                  change={(autoStart) => change({ ...book, autoStart })}
                >
                  {runtime.requiresKey ? '登录后自动验证模型' : '启动时使用个人模型'}
                </Check>
              ) : null}
            </div>
            <Button className="ghost" disabled={blocked} onClick={close}>
              取消
            </Button>
            <Button
              icon="check"
              className="primary"
              disabled={!editing || working || (!dirty && (runtime.personal || !book.entries.length))}
              onClick={apply}
            >
              {busy === 'apply' ? '正在加载…' : title}
            </Button>
          </>
        )
      }
    >
      <div className="models-layout">
        <div className="model-list">
          <div className="split">
            <b>个人模型</b>
            <small>{book.entries.length}</small>
          </div>
          <Button
            icon="add"
            className="tonal"
            disabled={!editing || book.entries.length >= 24}
            onClick={() => add()}
          >
            添加模型
          </Button>
          <div className="box-scroll model-list-items">
            {book.entries.map((entry) => (
              <Hit
                key={entry.id}
                disabled={!editing}
                className={cx('model-row', entry.id === focus && 'chosen')}
                onClick={() => select(entry.id)}
                aria-pressed={focus === entry.id}
                aria-label={'编辑 ' + nameFor(entry)}
                title={nameFor(entry)}
              >
                <div className="stack tight grow">
                  <div className="r gap6">
                    <b className="clip">{nameFor(entry)}</b>
                    {book.defaultId === entry.id && <span className="model-default">默认</span>}
                  </div>
                  <small className="clip">{providers[entry.provider].title}</small>
                </div>
              </Hit>
            ))}
          </div>
          <div className="divider" />
          <Hit
            icon="users"
            aria-pressed={focus === 'bindings'}
            onClick={() => select('bindings')}
            disabled={!editing || !book.entries.length}
            className={cx('model-row', focus === 'bindings' && 'chosen')}
          >
            Agent 绑定
          </Hit>
          <div className="model-source stack gap4">
            <small className="r gap6">
              <Icon name="signal" size={14} />
              当前连接
            </small>
            <b className="clip">{runtime.name}</b>
            {!runtime.personal &&
              health.backend?.models.map((item) => (
                <small key={item.alias} className="clip">
                  {item.model}
                </small>
              ))}
            <small>
              {runtime.personal
                ? runtime.localTasks
                  ? '保存后返回个人工作区，释放目录和 MCP 服务。'
                  : '保存时重新加载服务，未发送的草稿会被清空。'
                : '应用个人模型会打开单独的工作区，原工作区保留。'}
            </small>
          </div>
        </div>
        <div className="model-content box-scroll" key={focus}>
          {!loaded ? (
            <small>读取模型配置…</small>
          ) : focus === 'bindings' ? (
            <Bindings book={book} change={change} />
          ) : selected ? (
            <div className="stack gap16">
              <div className="split model-heading">
                <div className="r gap10">
                  <div className="model-emblem">
                    <Icon name={selected.provider === 'llama' ? 'monitor' : 'cube'} size={20} />
                  </div>
                  <div className="stack tight">
                    <h2 className="clip">{nameFor(selected)}</h2>
                    <small>连接设置</small>
                  </div>
                </div>
                <div className="r gap10 model-actions">
                  {book.defaultId === focus ? (
                    <Pill icon="check" tone="purple">
                      默认模型
                    </Pill>
                  ) : (
                    <Button
                      icon="check"
                      disabled={!editing || (!!runtime.requiresKey && selected.provider === 'llama')}
                      title={
                        runtime.requiresKey && selected.provider === 'llama'
                          ? '工作区默认模型需要 API Key。可在会话或 Agent 绑定中使用本机模型。'
                          : undefined
                      }
                      className="ghost small"
                      onClick={() => change({ ...book, defaultId: focus })}
                    >
                      设为默认
                    </Button>
                  )}
                  <IB
                    label="移除模型"
                    icon="remove"
                    disabled={!editing}
                    onClick={() => setConfirm('remove')}
                  />
                </div>
              </div>
              <ModelFields
                requiresKey={runtime.requiresKey}
                primary={book.defaultId === focus}
                item={selected}
                disabled={!editing}
                busy={busy}
                setBusy={setBusy}
                change={(item) =>
                  change({
                    ...book,
                    entries: book.entries.map((value) => (value.id === focus ? item : value)),
                  })
                }
              />
            </div>
          ) : (
            <div className="stack gap16">
              <Empty title="连接你的第一个模型" icon="cube" hint="选择服务商，或使用本机运行的模型。" />
              <div className="model-providers">
                {providersInOrder
                  .filter((provider) => !runtime.requiresKey || provider !== 'llama')
                  .map((provider) => (
                    <Hit
                      key={provider}
                      className="model-row"
                      disabled={!editing}
                      icon={provider === 'llama' ? 'monitor' : 'cube'}
                      onClick={() => add(provider)}
                    >
                      <b>{providers[provider].title}</b>
                      <Icon name="right" size={14} />
                    </Hit>
                  ))}
              </div>
              <small>
                {runtime.requiresKey
                  ? '清除后需要重新配置 API Key 才能打开工作台。'
                  : '测试连接会发送一条短消息。保存时会检查配置，应用后可返回离线示例。'}
              </small>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
