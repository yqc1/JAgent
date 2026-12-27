import { useRef, useState } from 'react'
import type { Assignment, Role } from '../shared/contracts'
import { useDesk, type Overlay } from './controller'
import {
  colors,
  distinct,
  failNames,
  formatNames,
  interpolate,
  newAssignment,
  unfinishedDeps,
  requires,
  riskNames,
  safeTemplate,
  sensitive,
  switchRole,
  taskBy,
  toggle,
  wouldCycle,
  type Editor,
} from './model'
import {
  Button,
  Check,
  cx,
  Face,
  Field,
  Hit,
  Icon,
  KV,
  Modal,
  Notice,
  Options,
  Pill,
  Select,
  State,
} from './ui'

const steps = ['任务与角色', '工具与技能', '提示词', '依赖与通信', '核对指派']
const channels = { team: '全体开放成员', limited: '指定任务', lead: '主协调与我' }
const toolIcon: Record<string, string> = {
  stock: 'box',
  out: 'chart',
  inbound: 'sheet',
  calc: 'table',
  policy: 'book',
  docs: 'file',
  write: 'upload',
  notify: 'broadcast',
  admin: 'lock',
}
const toOptions = <K extends string>(labels: Record<K, string>) => Object.entries(labels) as [K, string][]
export function templates(key: string): Assignment[] {
  try {
    const data = JSON.parse(localStorage.getItem('presets:' + key) || '[]')
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}
export function writeTemplates(key: string, items: Assignment[]) {
  localStorage.setItem('presets:' + key, JSON.stringify(items.slice(0, 25)))
}
export function AssignmentDialog({ modal }: { modal: Extract<Overlay, { kind: 'assign' }> }) {
  const {
    board,
    library,
    runtime,
    variables,
    command,
    inspect,
    setModal,
    toast,
    addr,
    busy,
    modelName,
    modelDetails,
  } = useDesk()
  const existing = modal.task ? taskBy(board, modal.task) : undefined
  const [base] = useState(() => existing?.revision)
  const [nextId] = useState(() => existing?.id ?? 'T-' + String(board.tasks.length + 1).padStart(2, '0'))
  const [initial] = useState(() => {
    const preset = modal.preset === undefined ? undefined : templates(runtime.namespace)[modal.preset]
    const first = library.roles.find((r) => r.id === (modal.role ?? 'iris')) ?? library.roles[0]
    return existing?.spec ?? preset ?? newAssignment(first, library, !modal.role)
  })
  const [state, setState] = useState<Editor>({ spec: initial, memory: {}, confirmed: false })
  const [step, setStep] = useState(0)
  const [expand, setExpand] = useState(false)
  const [preview, setPreview] = useState(false)
  const [discard, setDiscard] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const { spec, confirmed } = state
  const role = library.roles.find((r) => r.id === spec.agent) ?? library.roles[0]
  const choices = ['iris', 'flux', 'orion']
    .map((id) => library.roles.find((r) => r.id === id))
    .filter((r): r is Role => !!r)
  const ordered = distinct([...choices, ...library.roles])
  const visible = expand
    ? ordered
    : ordered.indexOf(role) > 2
      ? [role, ...ordered.slice(0, 2)]
      : ordered.slice(0, 3)
  const tools = library.tools.filter((t) => role.tools.includes(t.id))
  const selected = tools.filter((t) => spec.tools.includes(t.id))
  const skills = library.skills.filter((t) => role.skills.includes(t.id))
  const needed = requires(spec, library)
  const risk = selected.filter(sensitive)
  const result = interpolate(spec, variables)
  const peers = board.tasks.filter((t) => t !== existing)
  const canReach = (id: string) => {
    const t = taskBy(board, id)
    return (
      !!t &&
      (spec.channel === 'team' || spec.recipients.includes(id)) &&
      (t.spec.channel === 'team' || t.spec.recipients.includes(nextId))
    )
  }
  const issues = [
    !spec.title.trim() || !spec.goal.trim()
      ? '请填写任务名称和目标'
      : !Number.isInteger(spec.maxCalls) ||
          spec.maxCalls < 0 ||
          spec.maxCalls > 256 ||
          !Number.isInteger(spec.deadline) ||
          spec.deadline < 1 ||
          spec.deadline > 120
        ? '请检查工具次数和时限'
        : role.id !== spec.agent || !role.models.includes(spec.model)
          ? '原模型不可用，请重新选择角色'
          : '',
    selected.length !== spec.tools.length || selected.some((t) => t.risk === 'DENY')
      ? '有未授权的工具，请重新选择'
      : needed.length
        ? '技能缺少 ' + needed.map((id) => tools.find((t) => t.id === id)?.label ?? id).join('、')
        : spec.tools.includes('open_skill') && !spec.skills.length
          ? '请勾选技能或关闭 open_skill'
          : risk.length && !confirmed
            ? '请确认敏感能力的使用规则'
            : '',
    !spec.prompt.trim()
      ? '请填写提示词'
      : result.missing.length
        ? '未知变量 · ' + result.missing.join('、')
        : '',
    spec.channel === 'limited' && !spec.recipients.length
      ? '至少选一个通信任务'
      : spec.deps.some((id) => !canReach(id))
        ? '前置任务需要双方开放通信'
        : !['me', 'atlas', 'none'].includes(spec.reviewer) && !canReach(spec.reviewer)
          ? '复核人不在可达范围'
          : '',
  ]
  const issue = issues.findIndex(Boolean)
  const dirty = JSON.stringify(spec) !== JSON.stringify(initial) || confirmed
  function patch(part: Partial<Assignment>) {
    setState((current) => ({
      ...current,
      spec: { ...current.spec, ...part },
      confirmed: part.tools ? false : current.confirmed,
    }))
  }
  function close() {
    if (busy) return
    if (discard) {
      setDiscard(false)
      return
    }
    if (dirty) setDiscard(true)
    else setModal(null)
  }
  function useRole(r: Role) {
    setState((prev) => switchRole(prev, r))
  }
  function addVar(key: string) {
    const text = '{{' + key + '}}'
    const start = input.current?.selectionStart ?? spec.prompt.length
    const end = input.current?.selectionEnd ?? start
    patch({ prompt: spec.prompt.slice(0, start) + text + spec.prompt.slice(end) })
    setPreview(false)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(start + text.length, start + text.length)
    })
  }
  async function assign() {
    if (issue >= 0) {
      setStep(issue)
      return
    }
    if (base !== existing?.revision) {
      toast('指派版本已变化，请关闭后重新打开。', true)
      return
    }
    const value = await command({ type: 'assign', input: { task: existing?.id, spec, confirmed } })
    if (value) {
      const task = existing?.id ?? value.board.tasks.at(-1)!.id
      inspect(task)
      const count = unfinishedDeps(value.board, taskBy(value.board, task)!).length
      toast(`${task} 已交给 ${role.label}，接收后${count ? `等待 ${count} 项前置任务` : '开始执行'}`)
    }
  }
  function save() {
    if (issue >= 0) {
      setStep(issue)
      toast(issues[issue], true)
      return
    }
    const safe = safeTemplate(spec, library)
    const others = templates(runtime.namespace).filter((s) => s.title !== safe.title)
    writeTemplates(runtime.namespace, [safe, ...others])
    toast('已保存本地模板，已移除敏感工具、资料和任务关系')
  }
  const roleStep = (
    <div className="fields">
      <div>
        <div className="split">
          <h4>选择协作 Agent</h4>
          {ordered.length > 3 && (
            <Button className="textbtn" onClick={() => setExpand(!expand)}>
              {expand ? '收起角色' : '全部角色'}
              <Icon name={expand ? 'up' : 'down'} size={13} />
            </Button>
          )}
        </div>
        <div className="role-row sp12">
          {visible.map((r) => (
            <Hit
              key={r.id}
              aria-pressed={role.id === r.id}
              onClick={() => useRole(r)}
              className={cx('role-tile', colors[r.avatar], role.id === r.id && 'picked')}
            >
              <Face roles={library.roles} id={r.id} size={38} />
              <span className="stack tight grow">
                <b className="clip">{r.label}</b>
                <small className="clip">{r.specialty}</small>
              </span>
              {role.id === r.id && <Icon name="check" size={16} />}
            </Hit>
          ))}
        </div>
        <small className="suggest r">
          切换角色会保留各自的工具、技能和提示词。目标与依赖在本次指派中共享。
        </small>
      </div>
      <div className="fields two">
        <Field label="任务名称" id="assign-title">
          <input
            id="assign-title"
            className="jinput"
            maxLength={80}
            placeholder="例如 核对采购凭据"
            value={spec.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </Field>
        <Field label="模型" id="assign-model">
          <Select
            id="assign-model"
            describe={modelDetails}
            label="模型"
            value={spec.model}
            items={role.models.map((id) => [id, modelName(id)])}
            change={(model) => patch({ model })}
          />
        </Field>
      </div>
      <Field label="本次目标" id="assign-goal">
        <textarea
          id="assign-goal"
          className="jinput"
          maxLength={8000}
          rows={3}
          placeholder="需要核对什么、交付什么、哪些部分等待人工判断？"
          value={spec.goal}
          onChange={(e) => patch({ goal: e.target.value })}
        />
      </Field>
      <div className="fields budget">
        <Field label="交付格式">
          <Select
            label="交付格式"
            value={spec.format}
            describe={(key) => ({
              icon: { summary: 'list', markdown: 'file', json: 'code', table: 'table' }[key],
            })}
            items={toOptions(formatNames)}
            change={(format) => patch({ format })}
          />
        </Field>
        <Field label="工具调用上限（次）" id="assign-budget">
          <input
            type="number"
            min="0"
            max="256"
            className="jinput"
            id="assign-budget"
            value={spec.maxCalls || 0}
            onChange={(e) => patch({ maxCalls: Number(e.target.value) })}
          />
        </Field>
        <Field label="时限（分钟）" id="assign-time">
          <input
            type="number"
            min="1"
            max="120"
            className="jinput"
            id="assign-time"
            value={spec.deadline || ''}
            onChange={(e) => patch({ deadline: Number(e.target.value) })}
          />
        </Field>
      </div>
      <div className="fields two">
        <Field label="遇到失败时">
          <Select
            label="遇到失败时"
            items={toOptions(failNames)}
            value={spec.onError}
            change={(onError) => patch({ onError })}
          />
        </Field>
        <Field label="执行规则">
          <small>以宿主预算为上限。无工具调用且无写权限时，失败才可自动重试。</small>
        </Field>
      </div>
    </div>
  )
  const rightsStep = (
    <div className="fields">
      <div className="rights-grid">
        <div className="stack gap10">
          <div className="split">
            <h4>工具权限</h4>
            <small>已选 {spec.tools.length} 项</small>
          </div>
          <div className="grant-box">
            {tools.map((t) => {
              const on = spec.tools.includes(t.id)
              const [label, tone] = riskNames[t.risk]
              return (
                <div key={t.id} className={cx('grant-row', on && 'selected')} title={t.description}>
                  <Check
                    label={t.label}
                    checked={on}
                    disabled={t.risk === 'DENY'}
                    change={() => patch({ tools: toggle(spec.tools, t.id) })}
                  >
                    <span className="r">
                      <Icon name={toolIcon[t.id] ?? 'tool'} size={15} />
                      <span className="clip">{t.label}</span>
                    </span>
                  </Check>
                  <Pill tone={tone} className="open">
                    {label}
                  </Pill>
                </div>
              )
            })}
            {!tools.length && (
              <div className="grant-row">
                <small>该角色未启用工具</small>
              </div>
            )}
          </div>
        </div>
        <div className="stack gap10">
          <div className="split">
            <h4>技能</h4>
            <small>已选 {spec.skills.length} 项</small>
          </div>
          <div className="grant-box">
            {skills.map((skill) => {
              const on = spec.skills.includes(skill.id),
                missing = on && skill.requires.some((t) => !spec.tools.includes(t))
              return (
                <div key={skill.id} className={cx('grant-row skill', on && 'selected', missing && 'missing')}>
                  <Check
                    label={skill.label}
                    checked={on}
                    change={() => patch({ skills: toggle(spec.skills, skill.id) })}
                  >
                    <span className="stack tight">
                      <b>
                        {skill.label} <small title={skill.version}>v{skill.version.slice(0, 8)}</small>
                      </b>
                      <small>{skill.description}</small>
                    </span>
                  </Check>
                  {on && <Icon name={missing ? 'triangle' : 'bolt'} size={15} />}
                </div>
              )
            })}
            {!skills.length && (
              <div className="grant-row">
                <small>该角色未注册技能</small>
              </div>
            )}
          </div>
          {!!needed.length && (
            <div className="stack resolve-call">
              <small>{issues[1]}</small>
              <Button
                className="tonal"
                icon="add"
                onClick={() => patch({ tools: distinct([...spec.tools, ...needed]) })}
              >
                补齐所需工具
              </Button>
            </div>
          )}
          {!!risk.length && (
            <div className="grant-risk">
              <Check
                label="确认敏感能力"
                checked={confirmed}
                change={(v) => setState({ ...state, confirmed: v })}
              >
                我已了解，启用{risk.map((r) => r.label).join('、')}只允许发起请求。实际调用仍需逐次确认。
              </Check>
            </div>
          )}
        </div>
      </div>
    </div>
  )
  const promptStep = (
    <div className="fields promptArea">
      <div className="split">
        <h4>本次提示词</h4>
        <Options
          label="提示词视图"
          className="segments compact"
          value={preview ? 'preview' : 'edit'}
          items={[
            ['edit', '编辑'],
            ['preview', '变量预览'],
          ]}
          change={(v) => setPreview(v === 'preview')}
        />
      </div>
      {preview ? (
        <div className="prompt-preview wrap">{result.preview}</div>
      ) : (
        <textarea
          ref={input}
          aria-label="本次提示词"
          className="jinput"
          rows={6}
          maxLength={16000}
          value={spec.prompt}
          onChange={(e) => patch({ prompt: e.target.value })}
        />
      )}
      <div className="r gap6 wrap">
        <small>插入变量</small>
        {[...Object.keys(variables), 'goal'].map((v) => (
          <Hit className="var-pill" key={v} title={variables[v] ?? spec.goal} onClick={() => addVar(v)}>
            {'{{' + v + '}}'}
          </Hit>
        ))}
      </div>
      <h4>上下文资料</h4>
      <div className="context-grid">
        {Object.entries(library.contexts).map(([id, title]) => (
          <Check
            key={id}
            label={title}
            checked={spec.context.includes(id)}
            change={() => patch({ context: toggle(spec.context, id) })}
          >
            {title}
          </Check>
        ))}
      </div>
      <Notice title="随指派保存提示词快照">
        执行时附上已选资料、前置任务输出和本任务收到的消息。引用的文件正文不会自动加入提示词。
      </Notice>
    </div>
  )
  const routeStep = (
    <div className="fields">
      <h4>前置任务</h4>
      {peers.length ? (
        <div className="peer-grid">
          {peers.map((t) => {
            const selected = spec.deps.includes(t.id)
            const cycle = wouldCycle(board, existing?.id, t.id)
            return (
              <div key={t.id} className={cx('peer-choice', selected && 'checked')}>
                <Check
                  label={'依赖 ' + t.id}
                  checked={selected}
                  disabled={cycle}
                  change={() => patch({ deps: toggle(spec.deps, t.id) })}
                >
                  <span className="stack tight">
                    <b className="clip">{t.spec.title}</b>
                    <small>
                      {t.id} · {addr(t.id)}
                    </small>
                  </span>
                </Check>
                {cycle ? <small>循环依赖</small> : <State value={t.status} />}
              </div>
            )
          })}
        </div>
      ) : (
        <small>这是第一项任务，可以独立执行。</small>
      )}
      <div className="channel-options stack">
        <h4>通信范围</h4>
        <Options
          label="通信范围"
          value={spec.channel}
          items={toOptions(channels)}
          change={(channel) => patch({ channel, recipients: channel === 'limited' ? spec.recipients : [] })}
        />
      </div>
      {spec.channel === 'limited' && (
        <div className="context-grid">
          {peers.map((t) => (
            <Check
              key={t.id}
              label={'开放 ' + t.id}
              checked={spec.recipients.includes(t.id)}
              change={() => patch({ recipients: toggle(spec.recipients, t.id) })}
            >
              {t.id} · {addr(t.id)}
            </Check>
          ))}
        </div>
      )}
      <small>两个任务都开放时才能私聊。主协调与负责人始终可达，团队广播只送达开放成员。</small>
      <Field label="交付复核" hint="可将请求发给复核任务。当前本机工作区由负责人做出最终通过或退回决定。">
        <Select
          label="交付复核"
          value={spec.reviewer}
          items={[
            ['me', '我 · 工作区负责人'],
            ['atlas', 'Atlas · 主协调'],
            ['none', '无需复核'],
            ...peers.map(
              (t) => [t.id, t.id + ' · ' + addr(t.id), !canReach(t.id)] as [string, string, boolean],
            ),
          ]}
          change={(reviewer) => patch({ reviewer })}
        />
      </Field>
    </div>
  )
  const confirmStep = (
    <div className="stack gap16 recap">
      <h3>确认交给 {role.label}</h3>
      <p className="wrap">{spec.goal}</p>
      <KV label="工具">{selected.map((t) => t.label).join('、') || '无'}</KV>
      <KV label="技能">
        {skills
          .filter((s) => spec.skills.includes(s.id))
          .map((t) => t.label + ' v' + t.version)
          .join('、') || '无'}
      </KV>
      <KV label="资料">{spec.context.map((id) => library.contexts[id]).join('、') || '无'}</KV>
      <KV label="前置任务">{spec.deps.join('、') || '无'}</KV>
      <KV label="交付格式">{formatNames[spec.format]}</KV>
      <KV label="失败策略">{failNames[spec.onError]}</KV>
      <div className="prompt-preview wrap">{result.preview}</div>
      <Notice
        title={existing ? '改派会生成新版本，旧结果和下游草稿失效' : '指派后进入待接收状态'}
        icon="shield"
      >
        接收后才会调度执行。涉及写入、外发或命令执行时还需逐次审批。
      </Notice>
    </div>
  )
  const content = [roleStep, rightsStep, promptStep, routeStep, confirmStep]
  const footer = (
    <>
      <Button className="ghost" icon="copy" onClick={save}>
        存为模板
      </Button>
      <span className="grow" />
      <Button className="ghost" onClick={close}>
        取消
      </Button>
      {step > 0 && <Button onClick={() => setStep(step - 1)}>上一步</Button>}
      <Button
        icon={step === 4 ? 'userplus' : 'forward'}
        disabled={busy}
        className="primary"
        onClick={() => {
          if (step === 4) {
            void assign()
            return
          }
          if (issues[step]) {
            toast(issues[step], true)
            return
          }
          if (step === 3 && issue >= 0) {
            setStep(issue)
            return
          }
          setStep(step + 1)
        }}
      >
        {step === 4 ? (existing ? '确认改派' : '确认指派') : step === 3 ? '核对指派' : '下一步'}
      </Button>
    </>
  )
  return (
    <Modal
      title={existing ? '重新指派' : '指派协作 Agent'}
      subtitle={nextId}
      icon="userplus"
      className="assignment"
      close={close}
      footer={footer}
    >
      <div className="jbody">
        <div className="wizard-grid">
          <div className="wizard-main">
            <div className="wizard-tabs">
              <Options
                label="指派步骤"
                className="tabs"
                value={step === 4 ? '' : String(step)}
                change={(id) => setStep(Number(id))}
                items={steps
                  .slice(0, 4)
                  .map((title, i) => [String(i), title, ['person', 'tool', 'spark', 'branch'][i]])}
              />
            </div>
            <div className="formContent box-scroll" key={step}>
              {content[step]}
            </div>
          </div>
          <aside className="assignment-aside box-scroll">
            <div className={cx('identity-live', colors[role.avatar])}>
              <span className="stellar">
                <i />
                <i />
                <i />
                <Face id={role.id} roles={library.roles} size={98} />
              </span>
              <div className="identity-label">
                <h2>{role.label}</h2>
                <span>{role.specialty}</span>
              </div>
              <div className="identity-id r">
                {nextId}
                <span>v{(base ?? 0) + 1}</span>
              </div>
            </div>
            <div className="live-copy">
              <div className="split">
                <b>本次指派</b>
                <small>{steps[step]}</small>
              </div>
              <h3 className="summary-title wrap">{spec.title || '未命名任务'}</h3>
              <div className="stack live-kv">
                <KV label="模型">{modelName(spec.model)}</KV>
                <KV label="调用预算">
                  {spec.maxCalls} 次 · {spec.deadline} 分钟
                </KV>
                <KV label="前置任务">{spec.deps.join('、') || '无'}</KV>
                <KV label="通信范围">{channels[spec.channel]}</KV>
                <KV label="复核">{spec.reviewer === 'none' ? '无需复核' : addr(spec.reviewer)}</KV>
              </div>
              <div className="divider" />
              <div className="stats-row">
                {[
                  ['工具', spec.tools.length],
                  ['技能', spec.skills.length],
                  ['上下文', spec.context.length + spec.deps.length],
                ].map(([label, count]) => (
                  <div className="stack tight" key={label}>
                    <b>{count}</b>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
              {issue >= 0 ? (
                <Hit className="hint-button" onClick={() => setStep(issue)}>
                  <Notice title={steps[issue] + ' · 需处理'} tone="amber" icon="triangle">
                    {issues[issue]}
                  </Notice>
                </Hit>
              ) : (
                <Notice icon="shield" tone="green" title="配置检查通过">
                  {risk.length ? '敏感工具仍需逐次确认。' : '本次不含写入和外发权限。'}
                </Notice>
              )}
            </div>
          </aside>
        </div>
      </div>
      {discard && (
        <Modal
          title="放弃本次编辑？"
          className="small-dialog"
          icon="triangle"
          close={() => setDiscard(false)}
          footer={
            <>
              <Button onClick={() => setDiscard(false)}>继续编辑</Button>
              <Button className="primary" onClick={() => setModal(null)}>
                放弃编辑
              </Button>
            </>
          }
        >
          <div className="jbody">未提交的角色设置和任务内容将丢失，已经保存的模板会保留。</div>
        </Modal>
      )}
    </Modal>
  )
}
