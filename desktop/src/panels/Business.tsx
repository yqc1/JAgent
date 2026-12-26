import { useCallback, useEffect, useRef, useState } from 'react'
import { fieldErrors } from '../../../sdk/shared/fields'
import type { Fields, PanelAction, PanelItem, PanelView, RunView } from '../../shared/contracts'
import { api, useDesk } from '../controller'
import { riskNames } from '../model'
import { Button, cx, Empty, Field, Hit, IB, Icon, Modal, Notice, Pill, Select } from '../ui'
import { RunPane } from '../Runs'
import { Replenishment } from './Replenishment'
import { panelBody } from './registry'
import type { Activity } from './activity'

function StepStatus({
  activity,
  node,
  deps,
  names,
}: {
  activity?: Activity
  node: string
  deps: string[]
  names: Fields
}) {
  const state = activity?.states[node]
  if (state === 'done')
    return (
      <Pill tone="green" icon="done">
        已完成
      </Pill>
    )
  if (state === 'active')
    return (
      <Pill tone="purple" icon="dot">
        执行中
      </Pill>
    )
  if (state === 'failed')
    return (
      <Pill tone="red" icon="triangle">
        失败
      </Pill>
    )
  if (state === 'skipped')
    return (
      <Pill tone="gray" icon="dot">
        未完成
      </Pill>
    )
  if (activity?.finished) return <small>本次未执行</small>
  const waiting = deps.filter((d) => activity?.states[d] !== 'done')
  return (
    <small>
      {waiting.length
        ? '等待 ' + waiting.map((id) => names[id] ?? id).join('、')
        : activity
          ? '已就绪'
          : '可独立执行'}
    </small>
  )
}

export function Business() {
  const { board, panel, panels, showPanel, supply } = useDesk()
  const builtIn = panel === 'plan' && board.template === 'retail'
  const title = builtIn ? '库存补货' : panels.find((p) => p.id === panel)?.title
  const options: [string, string][] = panels.map((p) => [p.id, p.title])
  if (board.template === 'retail') options.unshift(['plan', '补货申请'])
  return (
    <div className="bizPage box-scroll">
      <div className="biz-limit">
        <div className="split bizHead">
          <div className="r gap12">
            <span className="square purple">
              <Icon name={builtIn ? 'box' : 'panel'} size={25} />
            </span>
            <div className="stack tight">
              <h1>{title || '业务面板'}</h1>
              <small>
                {builtIn
                  ? supply
                    ? supply.warehouse + ' · 联合计划组'
                    : '正在等待业务数据'
                  : panels.find((p) => p.id === panel)?.description}
              </small>
            </div>
          </div>
          {options.length > 1 && (
            <Select label="切换业务面板" value={panel} change={showPanel} items={options} />
          )}
        </div>
        {builtIn ? <Replenishment /> : <Operation key={panel} id={panel} />}
      </div>
    </div>
  )
}
function Operation({ id }: { id: string }) {
  const { runtime, report, refreshRuns, openRun, demo } = useDesk()
  const [view, setView] = useState<PanelView>()
  const [selected, setSelected] = useState('')
  const [fields, setFields] = useState<Fields>({})
  const [active, setActive] = useState(false)
  const [confirm, setConfirm] = useState<PanelAction>()
  const [run, setRun] = useState('')
  const [progress, setProgress] = useState<Activity>()
  const [invalid, setInvalid] = useState<Fields>({})
  const drafts = useRef(new Map<string, Fields>())
  const [failed, setFailed] = useState(false)
  const ticket = useRef(0)
  const busy = useRef(false)
  const load = useCallback(
    async (initial: boolean) => {
      const operation = ++ticket.current
      try {
        const next = await api.call('panel', { id })
        if (operation !== ticket.current) return
        setFailed(false)
        setView(next)
        if (initial) {
          const first = next.items[0]
          setSelected(first?.id ?? '')
          setFields(first?.values ?? {})
        }
      } catch (e) {
        setFailed(true)
        report(e)
      }
    },
    [id, report],
  )
  useEffect(() => {
    void load(true)
    return () => {
      ticket.current++
    }
  }, [load])
  const complete = useCallback(
    (result: RunView) => {
      setActive(false)
      busy.current = false
      if (result.result?.status === 'SUCCEEDED') {
        drafts.current.delete(selected)
        void load(false)
      }
    },
    [load, selected],
  )
  if (!view)
    return (
      <Empty title={failed ? '面板加载失败' : '正在读取业务数据…'}>
        {failed && <Button onClick={() => load(true)}>重试</Button>}
      </Empty>
    )
  const { spec, items } = view
  const item = items.find((v) => v.id === selected)
  const Body = panelBody(id)
  const formOnly = !items.length && !Body && !Object.keys(spec.flow).length
  const required = spec.fields.filter((f) => f.required)
  const ready = required.filter((f) => fields[f.id]?.trim()).length
  function pick(record: PanelItem) {
    if (active) return
    setSelected(record.id)
    setFields(drafts.current.get(record.id) ?? record.values)
    setRun('')
    setInvalid({})
  }
  function update(key: string, value: string) {
    if (active || !spec.fields.some((f) => f.id === key)) return
    const updated = { ...fields, [key]: value }
    drafts.current.set(selected, updated)
    setFields(updated)
    setInvalid({})
    setRun('')
  }
  function submit(action: PanelAction) {
    const errors = fieldErrors(spec.fields, fields)
    const issue = spec.fields.find((f) => errors[f.id])
    if (issue) {
      setInvalid(errors)
      document.getElementById('panel-' + issue.id)?.focus()
      return
    }
    if (action.risk === 'READ' || action.requiresApproval) void start(action)
    else setConfirm(action)
  }
  async function start(action: PanelAction) {
    if (busy.current) return
    busy.current = true
    setActive(true)
    setConfirm(undefined)
    try {
      const data = Object.fromEntries(
        spec.fields.filter((f) => fields[f.id]?.trim()).map((f) => [f.id, fields[f.id]]),
      )
      const response = await api.call('act', { id, action: action.id, fields: data })
      if ('field' in response) {
        busy.current = false
        setActive(false)
        if (spec.fields.some((f) => f.id === response.field)) {
          setInvalid({ [response.field]: response.error })
          requestAnimationFrame(() => document.getElementById('panel-' + response.field)?.focus())
        } else report(response.error)
        return
      }
      setRun(response.id)
      void refreshRuns().catch(report)
    } catch (e) {
      busy.current = false
      setActive(false)
      report(e)
    }
  }
  return (
    <>
      <div className="split sku-line">
        <div className="r">
          <Pill icon="plugin" tone="purple">
            {spec.id}
          </Pill>
          <small>{demo ? '离线样例 · 数据在进程内生效' : runtime.name}</small>
        </div>
        <IB icon="refresh" label="刷新业务数据" onClick={() => load(false)} disabled={active} />
      </div>
      <div className={cx('biz-grid', formOnly && 'form-only')}>
        {!formOnly && (
          <div className="stack gap16">
            {!!items.length && (
              <div className="biz-card stack gap12">
                <div className="split">
                  <h3>业务记录</h3>
                  <small>{items.length} 条</small>
                </div>
                <div className="stack record-list box-scroll">
                  {items.map((row) => (
                    <Hit
                      key={row.id}
                      className={cx('record-item', row.id === selected && 'picked')}
                      aria-pressed={row.id === selected}
                      disabled={active}
                      onClick={() => pick(row)}
                    >
                      <span className="stack tight grow">
                        <b className="clip">{row.title}</b>
                        <small className="clip">
                          {row.id} · {row.subtitle}
                        </small>
                      </span>
                      <Pill
                        tone={
                          row.indicator === 'SUCCESS'
                            ? 'green'
                            : row.indicator === 'ATTENTION'
                              ? 'amber'
                              : row.indicator === 'ERROR'
                                ? 'red'
                                : 'gray'
                        }
                      >
                        {row.status}
                      </Pill>
                      <Icon name="right" size={14} />
                    </Hit>
                  ))}
                </div>
              </div>
            )}
            {item && spec.assistant && (
              <RecordAssistant panelId={id} worker={spec.assistant} item={item} disabled={active} />
            )}
            {Body && (
              <div className="biz-card">
                <Body view={view} item={item} fields={fields} readOnly={active} setField={update} />
              </div>
            )}
            {!!Object.keys(spec.flow).length && (
              <div className="biz-card stack gap12">
                <h3>协作流程</h3>
                {Object.entries(spec.flow).map(([node, after]) => (
                  <div className="split" key={node}>
                    <span className="r">
                      <Icon name="branch" />
                      {spec.nodeLabels[node] ?? node}
                    </span>
                    <StepStatus
                      node={node}
                      deps={after}
                      names={spec.nodeLabels}
                      activity={run && progress?.id === run ? progress : undefined}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="stack gap16 form-content">
          <section className="biz-card stack gap16">
            <div className="split">
              <h3>操作参数</h3>
              {item && <small>{item.id}</small>}
            </div>
            {spec.fields.map((f) => {
              const key = 'panel-' + f.id
              const props = {
                id: key,
                value: fields[f.id] ?? '',
                placeholder: f.hint ?? '',
                disabled: active,
                className: 'jinput',
                'aria-invalid': !!invalid[f.id],
              }
              return (
                <Field
                  key={f.id}
                  label={f.label + (f.required ? '' : '（选填）')}
                  id={key}
                  hint={
                    invalid[f.id] ? (
                      <span className="team-plan-issue" role="alert">
                        {invalid[f.id]}
                      </span>
                    ) : undefined
                  }
                >
                  {f.kind === 'CHOICE' ? (
                    <Select
                      label={f.label}
                      value={props.value}
                      id={key}
                      disabled={active}
                      items={[['', '请选择'], ...f.choices.map((c) => [c, c] as [string, string])]}
                      change={(v) => update(f.id, v)}
                    />
                  ) : f.kind === 'MULTILINE' ? (
                    <textarea {...props} rows={3} onChange={(e) => update(f.id, e.target.value)} />
                  ) : (
                    <input
                      {...props}
                      type={f.kind === 'INTEGER' ? 'number' : f.kind === 'DATE' ? 'date' : 'text'}
                      inputMode={f.kind === 'DECIMAL' ? 'decimal' : undefined}
                      onChange={(e) => update(f.id, e.target.value)}
                    />
                  )}
                </Field>
              )
            })}
            <div className="r wrap">
              {spec.actions.map((action) => (
                <Button
                  key={action.id}
                  icon={action.risk === 'READ' ? 'spark' : 'shield'}
                  className={action.risk === 'READ' ? 'primary' : 'tonal'}
                  disabled={active}
                  onClick={() => submit(action)}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          </section>
          {formOnly && !run && (
            <section className="biz-card stack gap16" aria-label="提交前核对">
              <div className="split">
                <h3>提交前核对</h3>
                <Pill tone={ready === required.length ? 'green' : 'gray'}>
                  必填 {ready} / {required.length}
                </Pill>
              </div>
              {spec.fields.map((f) => (
                <div className="change-pair" key={f.id}>
                  <small>{f.label}</small>
                  <span className="break sm">
                    {fields[f.id]?.trim() || (f.required ? '待填写' : '未指定')}
                  </span>
                </div>
              ))}
              {spec.actions.some((a) => a.requiresApproval) && (
                <Notice icon="shield" title="需要单次审批">
                  请在下一步核对业务系统返回的内容，允许后才会执行。
                </Notice>
              )}
            </section>
          )}
          {run && (
            <section className="biz-card stack gap12">
              <div className="split">
                <h3>执行结果</h3>
                <IB label="查看运行详情" icon="expand" onClick={() => openRun(run)} />
              </div>
              <RunPane
                key={run}
                id={run}
                label={spec.title}
                onFinish={complete}
                onActivity={setProgress}
                compact
              />
            </section>
          )}
        </div>
      </div>
      {confirm && (
        <Modal
          title={confirm.label}
          icon="shield"
          close={() => setConfirm(undefined)}
          footer={
            <>
              <Button onClick={() => setConfirm(undefined)}>取消</Button>
              <Button className="primary" disabled={active} onClick={() => start(confirm)}>
                发起审批
              </Button>
            </>
          }
        >
          <div className="jbody stack gap16">
            <Notice title={riskNames[confirm.risk][0]} tone="amber">
              请核对提交内容。运行时会在调用工具前展示最终参数。
            </Notice>
            {spec.fields.map((f) => (
              <div className="stack tight" key={f.id}>
                <small>{f.label}</small>
                <div className="wrap">{fields[f.id] || '—'}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}

type Question = { text: string; run?: string; pending?: boolean }

function RecordAssistant({
  panelId,
  worker,
  item,
  disabled,
}: {
  panelId: string
  worker: string
  item: PanelItem
  disabled: boolean
}) {
  const { refreshRuns, report, setModal, library } = useDesk()
  const { id } = item
  const [threads, setThreads] = useState(new Map<string, Question>())
  const thread = threads.get(id) ?? { text: '这张单还缺什么？' }
  const record = { panelId, recordId: id, title: item.title }
  function change(patch: Partial<Question>) {
    setThreads((old) => new Map(old).set(id, { ...(old.get(id) ?? thread), ...patch }))
  }
  const finish = useCallback(() => {
    setThreads((old) => {
      const entry = old.get(id)
      return entry?.pending ? new Map(old).set(id, { ...entry, pending: false }) : old
    })
  }, [id])
  async function ask() {
    if (disabled || thread.pending || !thread.text.trim()) return
    change({ pending: true, run: undefined })
    try {
      const { id: run } = await api.call('start', { worker, record, task: thread.text.trim() })
      change({ run })
      void refreshRuns().catch(report)
    } catch (e) {
      change({ pending: false })
      report(e)
    }
  }
  return (
    <section className="biz-card stack gap12 record-assistant" aria-label="当前单据助手">
      <div className="split">
        <h3>当前单据助手</h3>
        <Pill tone="purple" icon="panel">
          {id}
        </Pill>
      </div>
      <small className="break">按服务端保存的「{item.title}」核对，不含未提交的修改。</small>
      <input
        className="jinput"
        aria-label="单据问题"
        maxLength={2000}
        value={thread.text}
        disabled={disabled || thread.pending}
        onChange={(e) => change({ text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void ask()
          }
        }}
      />
      <div className="r wrap">
        <Button
          className="tonal"
          icon="spark"
          onClick={ask}
          disabled={!thread.text.trim() || disabled || thread.pending}
        >
          {thread.pending ? '正在核对…' : '问这张单'}
        </Button>
        {!!library.roles.length && (
          <Button icon="hub" onClick={() => setModal({ kind: 'recordPlan', record })} disabled={disabled}>
            组队核对
          </Button>
        )}
      </div>
      {thread.run && <RunPane compact label="单据核对" id={thread.run} key={thread.run} onFinish={finish} />}
    </section>
  )
}
