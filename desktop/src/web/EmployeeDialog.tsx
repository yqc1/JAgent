import { useState } from 'react'
import { useDesk, type Overlay } from '../controller'
import { Button, Check, Field, Icon, Modal, Notice, Pill, Select } from '../ui'
import {
  isPractice,
  trainingSites,
  website,
  workKinds,
  type FieldShape,
  type PageKind,
  type WebMode,
  type WebPage,
} from '../../shared/web-employee'
import { useWebSession } from './session'
import { WindowLink, places } from './WindowLink'
import { WebRun } from './WebRun'

type WebDialog = Extract<Overlay, { kind: 'web' }>
const labels = {
  text: '文本',
  select: '下拉选择',
  number: '数字',
  date: '日期',
  textarea: '多行文本',
  column: '表格列',
}
const modes = Object.keys(workKinds) as WebMode[]

export function EmployeeDialog({ config }: { config: WebDialog }) {
  const { setModal, roster, toast, editDraft, chatDrafts } = useDesk()
  const session = useWebSession()
  const previousEmployee = config.replace
  const [employee, setEmployee] = useState(config.employee)
  const [mode, pick] = useState<WebMode>(config.mode ?? 'transfer')
  const [practice, setPractice] = useState(!!config.practice)
  const [name, rename] = useState<string>(previousEmployee?.name ?? workKinds[mode].name)
  const [trigger, setTrigger] = useState<string>(previousEmployee?.trigger ?? workKinds[mode].trigger)
  const [urls, updateUrls] = useState({
    source: config.addresses?.source ?? ((!practice && previousEmployee?.source?.start) || ''),
    target: config.addresses?.target ?? ((!practice && previousEmployee?.target?.start) || ''),
  })
  const [step, setStep] = useState<'setup' | PageKind | 'confirm'>('setup')
  const [scan, updateScan] = useState<WebPage>()
  const [source, saveSource] = useState<WebPage>()
  const [target, saveTarget] = useState<WebPage>()
  const [selected, setSelected] = useState<string[]>([])
  const [links, setLinks] = useState<Record<string, number>>({})
  const [removePrompt, askRemove] = useState<false | 'reset' | 'discard'>(false)
  const { run, busy, error, fail } = session
  const read = mode !== 'fill'
  const fill = mode !== 'read'
  const first = read ? 'source' : 'target'
  const fields = (scan?.fields ?? []).filter((f) => selected.includes(f.label))
  const url = (kind: PageKind) => (practice ? trainingSites[kind] : website(urls[kind]))
  const mapped = mode === 'transfer' && step === 'target'
  const ready =
    fields.length > 0 && fields.length <= 12 && (!mapped || fields.every((f) => links[f.label] >= 0))
  const [finished, finish] = useState(false)
  function complete() {
    finish(true)
    if (config.chatKey && config.text && chatDrafts.get(config.chatKey)?.text === config.text)
      editDraft(config.chatKey, { text: '', worker: 'assistant', model: '' })
  }
  function cancel() {
    if (busy) return
    if (
      (employee?.target && (finished || (!!session.opened.target && !isPractice(employee)))) ||
      (!employee && step !== 'setup')
    ) {
      askRemove('discard')
      return
    }
    setModal(null)
  }
  function setup() {
    askRemove(false)
    session.reset()
    setStep('setup')
    saveSource(undefined)
    saveTarget(undefined)
    updateScan(undefined)
    setLinks({})
    fail('')
  }
  async function recognize(kind: PageKind, previous?: WebPage) {
    const start = url(kind)
    const result = await session.scan(kind, start)
    updateScan({ start, fingerprint: result.fingerprint, fields: result.fields })
    setSelected(practice ? result.fields.map((f) => f.label) : [])
    const mapping: Record<string, number> = Object.create(null)
    if (kind === 'target' && previous)
      for (const field of result.fields) {
        const from = practice && field.label === '跟进备注' ? '跟进事项' : field.label
        mapping[field.label] = previous.fields.findIndex((f) => f.label === from)
      }
    setLinks(mapping)
  }
  async function visit(kind: PageKind, previous?: WebPage) {
    const start = url(kind)
    await session.open(kind, start)
    updateScan(undefined)
    setStep(kind)
    if (practice) await recognize(kind, previous)
  }
  function begin() {
    if (!name.trim() || !trigger.trim()) throw Error('请填写员工名称和接活用语。')
    if (
      roster.entries.some(
        (e) => e.id !== previousEmployee?.id && (e.name === name.trim() || e.trigger === trigger.trim()),
      ) ||
      roster.people.some((e) => e.name === name.trim() || e.triggers.includes(trigger.trim()))
    )
      throw Error('这个名称或接活用语已被使用，请换一个。')
    if (read) url('source')
    if (fill) url('target')
    return visit(first)
  }
  async function next() {
    if (!scan || !ready) return
    const page = { ...scan, fields }
    if (step === 'source') {
      saveSource(page)
      if (fill) {
        await visit('target', page)
        return
      }
    } else saveTarget(page)
    setStep('confirm')
  }
  async function create() {
    const saved = roster.create(
      {
        id: previousEmployee?.id ?? crypto.randomUUID(),
        name,
        trigger,
        mode,
        source,
        target,
        mapping: mode === 'transfer' ? target!.fields.map((f) => links[f.label]) : [],
      },
      previousEmployee?.id,
    )
    toast(saved.name + (previousEmployee ? ' · 已更新工作范围' : ' 已加入我的员工'))
    if (config.chatKey && config.text && chatDrafts.get(config.chatKey)?.text === config.text)
      editDraft(config.chatKey, { text: '', worker: 'assistant', model: '' }, chatDrafts.get(config.chatKey))
    setEmployee(saved)
  }
  if (employee)
    return (
      <WebRun
        employee={employee}
        original={config.text ?? ''}
        session={session}
        complete={complete}
        finished={finished}
        close={cancel}
        closing={!!removePrompt}
        keep={() => askRemove(false)}
      />
    )
  function address(kind: PageKind) {
    return (
      <Field label={places[kind] + '系统网址'} id={'web-' + kind}>
        <input
          className="jinput"
          type="url"
          disabled={busy}
          autoComplete="off"
          id={'web-' + kind}
          value={urls[kind]}
          maxLength={512}
          onChange={(e) => updateUrls({ ...urls, [kind]: e.target.value })}
          placeholder={kind === 'source' ? 'https://orders.example.com' : 'https://crm.example.com'}
        />
      </Field>
    )
  }
  function option(f: FieldShape) {
    const checked = selected.includes(f.label)
    return (
      <div className="web-field" key={f.label}>
        <Check
          label={'使用' + f.label}
          checked={checked}
          disabled={busy || (!checked && selected.length >= 12)}
          change={(on) => setSelected(on ? [...selected, f.label] : selected.filter((k) => k !== f.label))}
        >
          <span className="wrap">{f.label}</span>
        </Check>
        {checked && mapped && source ? (
          <div className="r gap8">
            <span className="web-hint">取自</span>
            <Select
              label={f.label + '的来源'}
              value={String(links[f.label] ?? -1)}
              items={[
                ['-1', '选择来源列', true],
                ...source.fields.map((s, i) => [String(i), s.label] as const),
              ]}
              disabled={busy}
              change={(id) => setLinks({ ...links, [f.label]: Number(id) })}
            />
          </div>
        ) : (
          <small>{labels[f.type]}</small>
        )}
      </div>
    )
  }
  const heading =
    step === 'source'
      ? '选择可读取的列'
      : step === 'target'
        ? '选择可以填写的字段'
        : step === 'confirm'
          ? '核对这位员工的工作范围'
          : '创建网页员工'
  function footer() {
    if (removePrompt)
      return (
        <>
          <span className="grow">
            {removePrompt === 'reset'
              ? '将关闭当前窗口。请先在业务系统中保存未完成的内容。'
              : '关闭练习或业务窗口，放弃这份设置？'}
          </span>
          <Button onClick={() => askRemove(false)}>继续设置</Button>
          <Button className="danger" onClick={removePrompt === 'reset' ? setup : () => setModal(null)}>
            {removePrompt === 'reset' ? '关闭并重设' : '放弃'}
          </Button>
        </>
      )
    return (
      <>
        {step === 'setup' ? (
          <Button
            className="ghost"
            disabled={busy}
            onClick={() => {
              setPractice(!practice)
              fail('')
            }}
          >
            {practice ? '改用自己的系统' : '用离线示例'}
          </Button>
        ) : (
          <Button className="ghost" disabled={busy} onClick={() => (practice ? setup() : askRemove('reset'))}>
            重新设置
          </Button>
        )}
        <span className="grow" />
        {step === 'setup' ? (
          <Button className="primary" icon="right" onClick={() => run(begin)} disabled={busy}>
            {practice ? '开始练习' : '打开业务窗口'}
          </Button>
        ) : step === 'confirm' ? (
          <Button className="primary" icon="check" disabled={busy} onClick={() => run(create)}>
            {previousEmployee ? '确认更新员工' : '确认创建员工'}
          </Button>
        ) : !scan ? (
          <Button className="primary" disabled={busy} onClick={() => run(() => recognize(step, source))}>
            {step === 'source' ? '识别表头' : '识别表单'}
          </Button>
        ) : (
          <Button className="primary" icon="right" disabled={busy || !ready} onClick={() => run(next)}>
            {step === 'source' && fill ? '继续设置目标' : '核对工作范围'}
          </Button>
        )}
      </>
    )
  }
  return (
    <Modal
      className="web-dialog"
      title={heading}
      icon={workKinds[mode].icon}
      subtitle={practice ? '离线练习' : undefined}
      close={cancel}
      footer={footer()}
    >
      <div key={step} className="jbody box-scroll web-body" aria-busy={busy}>
        <div className="web-steps">
          {(['setup', ...(read ? ['source'] : []), ...(fill ? ['target'] : []), 'confirm'] as const).map(
            (part, i) => (
              <span key={part} aria-current={part === step ? 'step' : undefined}>
                <i>{i + 1}</i>
                {part === 'setup'
                  ? '定职责'
                  : part === 'source'
                    ? '选来源'
                    : part === 'target'
                      ? '选目标'
                      : '确认'}
              </span>
            ),
          )}
        </div>
        {step === 'setup' && (
          <>
            <Field label="工作类型" id="web-mode">
              <Select
                label="工作类型"
                id="web-mode"
                value={mode}
                disabled={busy}
                items={modes.map((key) => [key, workKinds[key].label])}
                describe={(key) => ({ icon: workKinds[key].icon, note: workKinds[key].desc })}
                change={(key) => {
                  pick(key)
                  rename(workKinds[key].name)
                  setTrigger(workKinds[key].trigger)
                  fail('')
                }}
              />
            </Field>
            <div className="web-pair">
              <Field label="员工名称" id="web-name">
                <input
                  id="web-name"
                  className="jinput"
                  disabled={busy}
                  maxLength={40}
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                />
              </Field>
              <Field label="接活用语" id="web-command" hint="在会话里用这句话开头，自动交给他。">
                <input
                  id="web-command"
                  className="jinput"
                  disabled={busy}
                  maxLength={40}
                  value={trigger}
                  onChange={(e) => setTrigger(e.target.value)}
                />
              </Field>
            </div>
            {practice ? (
              <Notice title="用练习页面走一遍" icon="play">
                示例包含订单列表与客户跟进表，不需要登录，不会联系外部系统。
              </Notice>
            ) : (
              <>
                {read && address('source')}
                {fill && address('target')}
                <small>
                  仅填写可信系统的 HTTPS
                  入口，仅打开和保存域名与端口。请自行登录并进入业务页面。支持同源登录、标准表格和有标签的表单。
                </small>
              </>
            )}
          </>
        )}
        {(step === 'source' || step === 'target') && (
          <>
            {!practice ? (
              <WindowLink
                session={session}
                kind={step}
                start={url(step)}
                onReopen={() => {
                  updateScan(undefined)
                  setSelected([])
                  setLinks({})
                }}
              />
            ) : (
              <div className="split">
                <small>练习系统 · {step === 'source' ? '今日订单' : '新建客户跟进'}</small>
                <Button
                  className="small ghost"
                  disabled={busy}
                  icon="eye"
                  onClick={() => session.show(step, url(step))}
                >
                  查看练习网页
                </Button>
              </div>
            )}
            {!scan ? (
              <Notice title="请在独立窗口自己登录" icon="lock">
                打开{step === 'source' ? '要查询的单张列表' : '待填写的空白表单'}
                后回到这里。只识别字段名称和类型，不录制登录过程。
              </Notice>
            ) : (
              <>
                <div className="split gap10">
                  <b>{mapped ? '选择填入位置，并核对来源列' : '勾选允许使用的字段'}</b>
                  <small>{fields.length} / 12 项</small>
                </div>
                <div className="web-field-list">{scan.fields.map(option)}</div>
                <div className="split gap10">
                  <small>
                    {step === 'source'
                      ? '仅能读取当前页选中的列，最多 50 行。'
                      : '只填空白字段，不点击提交。网页可能自行保存输入。'}
                  </small>
                  {!practice && (
                    <Button
                      className="small"
                      disabled={busy}
                      onClick={() => run(() => recognize(step, source))}
                    >
                      重新识别
                    </Button>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {step === 'confirm' && (
          <>
            <div className="r gap10">
              <span className="web-emblem">
                <Icon name={workKinds[mode].icon} size={21} />
              </span>
              <div className="stack tight">
                <h2 className="wrap">{name}</h2>
                <small className="wrap">当你说“{trigger}”时自动接手</small>
              </div>
            </div>
            {source && (
              <div className="stack gap8">
                <b className="wrap">只读 · {new URL(source.start).host}</b>
                <div className="r gap6 wrap">
                  {source.fields.map((f) => (
                    <Pill key={f.label} tone="blue">
                      {f.label}
                    </Pill>
                  ))}
                </div>
              </div>
            )}
            {target && (
              <div className="stack gap8">
                <b className="wrap">填入 · {new URL(target.start).host}</b>
                <div className="web-field-list">
                  {target.fields.map((f) => (
                    <div key={f.label} className="web-field">
                      {source ? (
                        <>
                          <span>{source.fields[links[f.label]].label}</span>
                          <Icon name="right" />
                        </>
                      ) : (
                        <small>{labels[f.type]}</small>
                      )}
                      <b>{f.label}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <Notice icon="lock" title="仅保存工作设置">
              在本机保存名称、接活用语、系统入口和字段规则。不保存登录信息和业务记录。后续使用时需要自己登录。
            </Notice>
          </>
        )}
        {error && (
          <div className="web-error" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
