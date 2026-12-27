import { useEffect, useRef, useState } from 'react'
import { api } from './controller'
import { Button, Check, Field, Icon, Select, cx, errorText } from './ui'
import {
  endpointFor,
  newEntry,
  providers,
  type ModelEntry,
  type FileKind,
  type Provider,
} from '../shared/models'

interface Props {
  requiresKey?: boolean
  primary?: boolean
  item: ModelEntry
  disabled: boolean
  busy: string
  setBusy: (name: string) => void
  change: (value: ModelEntry) => void
}
export function ModelFields({ requiresKey, primary, item, disabled, busy, setBusy, change }: Props) {
  const [ids, setIds] = useState<string[]>([])
  const [message, setMessage] = useState({ error: false, text: '' })
  const report = useRef<HTMLElement>(null)
  useEffect(() => {
    if (message.text) report.current?.scrollIntoView({ block: 'nearest' })
  }, [message])
  const local = item.provider === 'llama'
  const source = providers[item.provider]
  const clear = () => setMessage({ error: false, text: '' })
  function patch(part: Partial<ModelEntry>) {
    if ('endpoint' in part || 'auth' in part || 'apiKey' in part) setIds([])
    clear()
    // Only inferred labels follow renames. Preserve a user's own model alias.
    const inferred = !!item.model && item.name === item.model.slice(0, 54)
    change({
      ...item,
      ...part,
      ...(inferred && 'model' in part ? { name: '' } : {}),
      ...('endpoint' in part ? { apiKey: undefined, hasKey: false } : {}),
    })
  }
  function provider(value: Provider) {
    if (value === item.provider) return
    clear()
    setIds([])
    const next = newEntry(value, item.id)
    if (requiresKey && value !== 'llama') next.auth = 'key'
    if (requiresKey && value === 'compatible') next.endpoint = ''
    change({ ...next, name: item.name === item.model.slice(0, 54) ? '' : item.name })
  }
  async function request(kind: 'test' | 'list' | FileKind) {
    if (disabled) return
    clear()
    setBusy(kind)
    try {
      if (kind === 'list') {
        const found = await api.listModels(item)
        setIds(found)
        setMessage({ error: false, text: `已读取 ${found.length} 个模型，请从列表中选择。` })
      } else if (kind === 'test') {
        const result = await api.testModel(item)
        setMessage({
          error: false,
          text: `连接成功 · ${result.model} · ${result.elapsed} ms · 输入 ${result.input} / 输出 ${result.output} tokens`,
        })
      } else {
        const file = await api.pickModelFile(kind)
        if (file)
          patch({
            [kind]: file,
            ...(kind === 'weights' && !item.model
              ? {
                  model: file
                    .split(/[\\/]/)
                    .at(-1)
                    ?.replace(/\.gguf$/i, ''),
                }
              : {}),
          })
      }
    } catch (error) {
      setMessage({ error: true, text: errorText(error) })
    } finally {
      setBusy('')
    }
  }
  let normalized = ''
  let addressError = ''
  try {
    normalized = endpointFor(item.provider, item.endpoint)
  } catch (error) {
    if (item.endpoint.trim()) addressError = errorText(error)
  }
  const invalidAddress = !!requiresKey && !local && !normalized
  const envAvailable = !!source.env && normalized === source.endpoint
  const showOptions = ids.length > 0 && !local
  return (
    <>
      <div className="model-columns">
        <Field id="model-provider" label="服务商">
          <Select
            label="服务商"
            id="model-provider"
            describe={(id) => ({ icon: id === 'llama' ? 'monitor' : id === 'compatible' ? 'link' : 'cube' })}
            disabled={disabled}
            value={item.provider}
            items={(Object.keys(providers) as Provider[]).map(
              (id) => [id, providers[id].title, !!requiresKey && !!primary && id === 'llama'] as const,
            )}
            change={provider}
          />
        </Field>
        <Field id="model-name" label="显示名称">
          <input
            className="jinput"
            id="model-name"
            disabled={disabled}
            value={item.name}
            placeholder={item.model || '留空使用模型 ID'}
            maxLength={54}
            onChange={(event) => patch({ name: event.target.value })}
          />
        </Field>
      </div>
      {local ? (
        <div className="stack gap12">
          {(['server', 'weights'] as FileKind[]).map((kind) => (
            <Field key={kind} id={'model-' + kind} label={kind === 'server' ? '推理程序' : 'GGUF 模型文件'}>
              <div className="r gap10">
                <input
                  id={'model-' + kind}
                  className="jinput"
                  value={item[kind] || ''}
                  title={item[kind] || ''}
                  readOnly
                  placeholder={kind === 'server' ? '请选择可信的 llama-server 程序' : '请选择 .gguf 文件'}
                />
                <Button icon="folder" className="ghost" disabled={disabled} onClick={() => request(kind)}>
                  {kind === 'server' ? '选择程序' : '选择文件'}
                </Button>
              </div>
            </Field>
          ))}
          <small>由桌面托管，使用本机回环地址和临时密钥。请仅运行你信任的程序。</small>
        </div>
      ) : (
        <>
          <Field
            id="model-endpoint"
            label="服务地址"
            hint={
              addressError
                ? addressError
                : normalized && normalized !== item.endpoint
                  ? '请求将发送到 ' + normalized
                  : requiresKey && item.provider !== 'compatible'
                    ? '官方地址已固定。其他地址请选择 OpenAI 兼容。'
                    : '支持以 /v1 结尾的基础地址或完整请求地址。'
            }
          >
            <input
              className="jinput"
              type="url"
              readOnly={requiresKey && item.provider !== 'compatible'}
              id="model-endpoint"
              aria-invalid={!!addressError}
              autoComplete="off"
              disabled={disabled}
              value={item.endpoint}
              placeholder={source.endpoint}
              onChange={(event) => patch({ endpoint: event.target.value })}
            />
          </Field>
          <div className={requiresKey ? 'stack' : cx('model-columns', 'credentials')}>
            {!requiresKey && (
              <Field label="凭据方式" id="model-credential">
                <Select<ModelEntry['auth']>
                  label="凭据方式"
                  id="model-credential"
                  describe={(id) => ({ icon: { key: 'lock', env: 'terminal', none: 'bypass' }[id] })}
                  disabled={disabled}
                  value={item.auth}
                  items={[
                    ['key', '手动输入'],
                    ['env', '环境变量', !envAvailable],
                    ['none', '无需密钥'],
                  ]}
                  change={(auth) => patch({ auth, apiKey: undefined })}
                />
              </Field>
            )}
            {item.auth === 'key' ? (
              <Field label={requiresKey ? 'API Key' : 'API 密钥'} id="model-key">
                <input
                  className="jinput"
                  id="model-key"
                  type="password"
                  spellCheck={false}
                  disabled={disabled || invalidAddress}
                  autoComplete="new-password"
                  value={item.apiKey ?? ''}
                  onChange={(event) => patch({ apiKey: event.target.value })}
                  placeholder={
                    invalidAddress
                      ? '请先确认服务地址'
                      : item.hasKey
                        ? '已保存 · 留空保留，输入可替换'
                        : '输入 API Key'
                  }
                />
              </Field>
            ) : (
              <small className="model-auth-help">
                {item.auth === 'env'
                  ? envAvailable
                    ? `从启动环境读取 ${source.env}，不保存密钥。`
                    : '环境变量仅限服务商默认地址，请调整地址或选择其他凭据方式。'
                  : '仅用于无鉴权接口。保存后将清除该模型原有的密钥。'}
              </small>
            )}
          </div>
          {item.auth === 'key' && (
            <small className="model-key-caption r gap6">
              <Icon name="lock" size={13} />
              密钥由系统安全存储保护。变更服务地址后需要重新输入。
              {requiresKey &&
                '更换默认模型或密钥时会验证连接，可能产生费用。测试通过后 2 分钟内保存相同配置，不会重复请求。'}
            </small>
          )}
        </>
      )}
      <Field id="model-id" label="模型 ID">
        <div className="r gap10">
          <input
            id="model-id"
            className="jinput"
            value={item.model}
            spellCheck={false}
            autoComplete="off"
            maxLength={160}
            placeholder={local ? '为本机模型指定一个名称' : '输入模型 ID 或读取列表'}
            disabled={disabled}
            onChange={(event) => patch({ model: event.target.value })}
          />
          {!local && (
            <Button
              icon="refresh"
              className="ghost"
              disabled={disabled || invalidAddress}
              onClick={() => request('list')}
            >
              {busy === 'list' ? '正在读取…' : '读取列表'}
            </Button>
          )}
        </div>
        {showOptions && (
          <Select
            label="可用模型"
            describe={() => ({ icon: 'cube' })}
            disabled={disabled}
            value={ids.includes(item.model) ? item.model : ''}
            items={[['', '选择可用模型', true], ...ids.map((id) => [id, id] as [string, string])]}
            change={(model) => patch({ model })}
          />
        )}
      </Field>
      <details className="model-advanced">
        <summary>
          生成参数
          <small>
            {[
              item.temperature === undefined ? '' : '温度 ' + item.temperature,
              item.maxTokens ? '最多 ' + item.maxTokens + ' tokens' : '',
              item.provider === 'deepseek' ? (item.thinking ? '思考开启' : '思考关闭') : '',
            ]
              .filter(Boolean)
              .join(' · ') || '沿用服务默认值'}
          </small>
        </summary>
        <div className="stack gap12">
          <div className="model-columns">
            <Field label="温度" id="model-temperature">
              <input
                className="jinput"
                id="model-temperature"
                type="number"
                min={0}
                max={item.provider === 'anthropic' ? 1 : 2}
                step="any"
                disabled={disabled}
                placeholder={item.provider === 'anthropic' ? '0 – 1' : '0 – 2'}
                value={item.temperature ?? ''}
                onChange={(e) =>
                  patch({ temperature: e.target.value === '' ? undefined : Number(e.target.value) })
                }
              />
            </Field>
            <Field label="最大输出 tokens" id="model-tokens">
              <input
                className="jinput"
                id="model-tokens"
                type="number"
                min={1}
                step={1}
                disabled={disabled}
                placeholder="按服务默认值"
                value={item.maxTokens ?? ''}
                onChange={(e) =>
                  patch({ maxTokens: e.target.value === '' ? undefined : Number(e.target.value) })
                }
              />
            </Field>
          </div>
          {item.provider === 'deepseek' && (
            <Check
              label="思考模式"
              disabled={disabled}
              checked={!!item.thinking}
              change={(thinking) => patch({ thinking })}
            >
              思考模式
            </Check>
          )}
          <small>仅在模型支持时填写。思考模式可能增加响应时间和调用费用。</small>
        </div>
      </details>
      <div className="split">
        <Check
          label="流式输出"
          checked={item.stream}
          disabled={disabled}
          change={(stream) => patch({ stream })}
        >
          流式输出
        </Check>
        <Button
          icon="signal"
          className="tonal"
          disabled={disabled || invalidAddress}
          onClick={() => request('test')}
        >
          {busy === 'test' ? '正在测试…' : '测试连接'}
        </Button>
      </div>
      <small
        ref={report}
        role={message.error ? 'alert' : 'status'}
        className={cx('model-check wrap', message.text && (message.error ? 'red' : 'green'))}
      >
        {message.text || '测试会发送一条简短消息，可能产生模型费用。不会附带工作区内容。'}
      </small>
    </>
  )
}
