import { useCallback, useEffect, useRef, useState } from 'react'
import { fieldErrors } from '../../../sdk/shared/fields'
import type { Fields, PanelAction, PanelItem, PanelView, RunView } from '../../shared/contracts'
import { api, useDesk } from '../controller'
import { riskNames } from '../model'
import { Button, cx, Empty, Field, Hit, IB, Icon, Modal, Notice, Pill, Select } from '../ui'
import { RunPane } from '../Runs'
import { panelBody } from './registry'
import type { Activity } from './activity'
import { amend, panelDraft, reconcile, serverValue, recordChanged, type Drafts } from './drafts'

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
  const { panel, panels, showPanel } = useDesk()
  const title = panels.find((p) => p.id === panel)?.title
  const options: [string, string][] = panels.map((p) => [p.id, p.title])
  return (
    <div className="bizPage box-scroll">
      <div className="biz-limit">
        <div className="split bizHead">
          <div className="r gap12">
            <span className="square purple">
              <Icon name="panel" size={25} />
            </span>
            <div className="stack tight">
              <h1>{title || '业务面板'}</h1>
              <small>{panels.find((p) => p.id === panel)?.description}</small>
            </div>
          </div>
          {options.length > 1 && (
            <Select label="切换业务面板" value={panel} change={showPanel} items={options} />
          )}
        </div>
        <Operation key={panel} id={panel} />
      </div>
    </div>
  )
}
function Operation({ id }: { id: string }) {
  const { runtime, report, refreshRuns, openRun } = useDesk()
  const [view, setView] = useState<PanelView>()
  const [selected, setSelected] = useState('')
  const [drafts, setDrafts] = useState<Drafts>(() => new Map())
  const [refreshing, setRefreshing] = useState(false)
  const [active, setActive] = useState(false)
  const [confirm, setConfirm] = useState<PanelAction>()
  const [execution, setExecution] = useState<{ id: string; basis?: PanelItem }>()
  const run = execution?.id
  const [progress, setProgress] = useState<Activity>()
  const [invalid, setInvalid] = useState<Fields>({})
  const [failed, setFailed] = useState(false)
  const ticket = useRef(0)
  const busy = useRef(false)
  const load = useCallback(async () => {
    const operation = ++ticket.current
    setRefreshing(true)
    setConfirm(undefined)
    try {
      const next = await api.call('panel', { id })
      if (operation !== ticket.current) return
      setFailed(false)
      setView(next)
      setInvalid({})
      setSelected((previous) => previous || next.items[0]?.id || '')
      setDrafts((previous) => reconcile(previous, next))
    } catch (e) {
      if (operation !== ticket.current) return
      setFailed(true)
      report(e)
    } finally {
      if (operation === ticket.current) setRefreshing(false)
    }
  }, [id, report])
  useEffect(() => {
    void load()
    return () => {
      ticket.current++
    }
  }, [load])
  const complete = useCallback(
    (result: RunView) => {
      setActive(false)
      busy.current = false
      if (result.result?.status === 'SUCCEEDED') void load()
    },
    [load],
  )
  if (!view)
    return (
      <Empty title={failed ? '面板加载失败' : '正在读取业务数据…'}>
        {failed && (
          <Button disabled={refreshing} onClick={load}>
            重试
          </Button>
        )}
      </Empty>
    )
  const { spec, items } = view
  const { item, missing, values: fields, conflicts } = panelDraft(drafts, view, selected)
  const locked = active || refreshing || failed
  const blocked = locked || missing || conflicts.size > 0
  const Body = panelBody(id)
  const formOnly = !items.length && !Body && !Object.keys(spec.flow).length
  const required = spec.fields.filter((f) => f.required)
  const ready = required.filter((f) => fields[f.id]?.trim()).length
  function pick(record: PanelItem) {
    if (locked) return
    setSelected(record.id)
    setExecution(undefined)
    setProgress(undefined)
    setInvalid({})
  }
  function update(key: string, value: string, keep = false) {
    if (locked || missing || spec.recordField === key || !spec.fields.some((f) => f.id === key)) return
    setDrafts((previous) => amend(previous, selected, key, serverValue(item, key), value, keep))
    setInvalid({})
    setExecution(undefined)
    setProgress(undefined)
  }
  function submit(action: PanelAction) {
    if (blocked || action.risk === 'DENY') return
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
    if (blocked || action.risk === 'DENY' || busy.current) return
    busy.current = true
    setActive(true)
    setConfirm(undefined)
    try {
      const data = Object.fromEntries(
        spec.fields.filter((f) => fields[f.id]?.trim()).map((f) => [f.id, fields[f.id]]),
      )
      const record = spec.recordField && item ? { panelId: id, recordId: item.id } : undefined
      const response = await api.call('act', { id, action: action.id, fields: data, record })
      if ('field' in response) {
        busy.current = false
        setActive(false)
        if (spec.fields.some((f) => f.id === response.field)) {
          setInvalid({ [response.field]: response.error })
          requestAnimationFrame(() => document.getElementById('panel-' + response.field)?.focus())
        } else report(response.error)
        return
      }
      setExecution({ id: response.id, basis: action.risk === 'READ' ? item : undefined })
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
          <small>{runtime.name}</small>
        </div>
        <IB icon="refresh" label="刷新业务数据" onClick={load} disabled={active || refreshing} />
      </div>
      {failed && (
        <div className="biz-reload" role="alert">
          <span>未能刷新业务数据，草稿已保留。请重试后再操作。</span>
          <Button disabled={refreshing} onClick={load} className="small tonal">
            重新加载
          </Button>
        </div>
      )}
      {missing && (
        <div className="biz-reload" role="status">
          当前记录已不可用，请刷新或选择其他记录。
        </div>
      )}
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
                      disabled={locked}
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
            {item && !missing && spec.assistant && (
              <RecordAssistant panelId={id} worker={spec.assistant} item={item} disabled={locked} />
            )}
            {Body && !missing && (
              <div className="biz-card">
                <Body view={view} item={item} fields={fields} readOnly={locked} setField={update} />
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
              const fixed = spec.recordField === f.id
              const props = {
                id: key,
                value: fields[f.id] ?? '',
                placeholder: f.hint ?? '',
                disabled: locked || missing,
                readOnly: fixed,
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
                    ) : fixed && !missing ? (
                      '请在业务记录中切换'
                    ) : undefined
                  }
                >
                  {f.kind === 'CHOICE' ? (
                    <Select
                      label={f.label}
                      value={props.value}
                      id={key}
                      disabled={props.disabled || fixed}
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
                  {conflicts.has(f.id) && (
                    <div className="biz-conflict" role="group" aria-label={f.label + '变更'}>
                      <b role="status">
                        <Icon name="triangle" size={15} /> {f.label}已更新，请核对后再操作
                      </b>
                      <div className="biz-latest">{serverValue(item, f.id) || '（已清空）'}</div>
                      <div className="r wrap gap8">
                        <Button
                          className="small tonal"
                          disabled={locked}
                          onClick={() => update(f.id, serverValue(item, f.id))}
                        >
                          采用最新值
                        </Button>
                        <Button
                          className="small ghost"
                          disabled={locked}
                          onClick={() => update(f.id, fields[f.id], true)}
                        >
                          保留我的输入
                        </Button>
                      </div>
                    </div>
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
                  disabled={blocked || action.risk === 'DENY'}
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
          {run && !missing && (
            <section className="biz-card stack gap12">
              <div className="split">
                <h3>执行结果</h3>
                <IB label="查看运行详情" icon="expand" onClick={() => openRun(run)} />
              </div>
              {recordChanged(execution?.basis, item) && (
                <div role="status">
                  <Notice title="单据已更新，以下是此前的分析" tone="amber" icon="triangle">
                    请按最新记录重新分析后再采纳。
                  </Notice>
                </div>
              )}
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
              <Button className="primary" disabled={blocked} onClick={() => start(confirm)}>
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

type Question = { text: string; run?: string; pending?: boolean; basis?: PanelItem }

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
    change({ pending: true, run: undefined, basis: item })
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
      {thread.run && recordChanged(thread.basis, item) && (
        <div role="status">
          <Notice title="单据已更新，以下是此前的回答" tone="amber" icon="triangle">
            请按最新记录重新提问。
          </Notice>
        </div>
      )}
      {thread.run && <RunPane compact label="单据核对" id={thread.run} key={thread.run} onFinish={finish} />}
    </section>
  )
}
