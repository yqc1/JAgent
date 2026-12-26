import { useRef, useState } from 'react'
import {
  choicesFor,
  describeStep,
  executionLabel,
  planCommand,
  stepProblem,
  toggleCapability,
} from '../../sdk/shared/plan'
import type { Assignment, RecordReference, TeamStep, TeamPlan } from '../shared/contracts'
import { api, useDesk } from './controller'
import { Button, errorText, Face, Field, Modal, Notice, Pill, Select } from './ui'

function PlanRow({
  step,
  locked,
  edit,
}: {
  step: TeamStep
  locked: boolean
  edit: (next: TeamStep) => void
}) {
  const { library, modelName } = useDesk()
  const { spec, id } = step
  const { role, after, focus, review } = describeStep(step, library)
  const { tools, skills, models } = choicesFor(step, library)
  const issue = stepProblem(step, library)
  function patch(update: Partial<Assignment>) {
    edit({ ...step, spec: { ...spec, ...update } })
  }
  return (
    <li className="team-plan-row">
      <Face id={spec.agent} roles={library.roles} size={30} />
      <div className="stack grow">
        <div className="r wrap">
          <b className="break">{spec.title || '未命名任务'}</b>
          <small>{id}</small>
          {review && <Pill tone="amber">人工复核</Pill>}
        </div>
        <small className="break">
          {role} · {after} · {executionLabel(modelName(spec.model))}
        </small>
        <span className="break sm">{focus}</span>
        <details>
          <summary>
            工具 {spec.tools.length} · 技能 {spec.skills.length} · 查看与调整
          </summary>
          <div className="stack gap12 team-plan-controls">
            <Field label="任务名称" id={'team-title-' + id}>
              <input
                className="jinput"
                id={'team-title-' + id}
                value={spec.title}
                maxLength={80}
                disabled={locked}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </Field>
            <Field label="提示词" id={'team-prompt-' + id}>
              <textarea
                className="jinput"
                id={'team-prompt-' + id}
                value={spec.prompt}
                rows={3}
                maxLength={16000}
                disabled={locked}
                onChange={(e) => patch({ prompt: e.target.value })}
              />
            </Field>
            <div className="team-plan-budget">
              {models.length > 1 && (
                <Field label="执行模型" id={'team-model-' + id}>
                  <Select
                    id={'team-model-' + id}
                    label="执行模型"
                    value={spec.model}
                    disabled={locked}
                    items={models.map((m) => [m, modelName(m)] as const)}
                    change={(model) => patch({ model })}
                  />
                </Field>
              )}
              <Field label="工具调用上限" id={'team-calls-' + id}>
                <input
                  type="number"
                  className="jinput"
                  min={0}
                  max={256}
                  id={'team-calls-' + id}
                  value={Number.isFinite(spec.maxCalls) ? spec.maxCalls : ''}
                  disabled={locked}
                  onChange={(e) => patch({ maxCalls: e.target.valueAsNumber })}
                />
              </Field>
              <Field label="时限（分钟）" id={'team-time-' + id}>
                <input
                  type="number"
                  className="jinput"
                  min={1}
                  max={120}
                  id={'team-time-' + id}
                  value={Number.isFinite(spec.deadline) ? spec.deadline : ''}
                  disabled={locked}
                  onChange={(e) => patch({ deadline: e.target.valueAsNumber })}
                />
              </Field>
            </div>
            {(['tools', 'skills'] as const).map((k) => {
              const options = k === 'tools' ? tools : skills
              return (
                <div
                  role="group"
                  className="stack"
                  aria-label={k === 'tools' ? '可用工具' : '可用技能'}
                  key={k}
                >
                  <b className="sm">{k === 'tools' ? '工具' : '技能'}</b>
                  <div className="r wrap">
                    {options.length ? (
                      options.map((x) => (
                        <label key={x.id} className="team-plan-choice" title={x.description}>
                          <input
                            type="checkbox"
                            checked={spec[k].includes(x.id)}
                            disabled={locked}
                            onChange={() => edit(toggleCapability(step, library, k, x.id))}
                          />
                          {x.label}
                          {'version' in x ? ' · v' + x.version : ''}
                        </label>
                      ))
                    ) : (
                      <small>无可选项</small>
                    )}
                  </div>
                </div>
              )
            })}
            {!!spec.context.length && (
              <small>参考资料 · {spec.context.map((k) => library.contexts[k] ?? k).join('、')}</small>
            )}
          </div>
        </details>
        {issue && (
          <span role="alert" className="team-plan-issue">
            {issue}
          </span>
        )}
      </div>
    </li>
  )
}

export function TeamPlanner({ record }: { record?: RecordReference }) {
  const { board, planners, library, modelName, setModal, command, inspect, busy, toast, setFilter } =
    useDesk()
  const [model, choose] = useState('')
  const [goal, write] = useState(record ? '核对当前单据并汇总处理建议' : '')
  const [draft, preview] = useState<TeamPlan>()
  const [planning, wait] = useState(false)
  const [failure, show] = useState('')
  const sending = useRef(false)
  const locked = busy || planning
  const stale = draft && (draft.boardId !== board.id || draft.expectedVersion !== board.version)
  const valid = draft && !stale && draft.steps.every((step) => !stepProblem(step, library))
  const reset = () => {
    preview(undefined)
    show('')
  }
  async function plan() {
    if (sending.current || locked || !goal.trim()) return
    sending.current = true
    reset()
    wait(true)
    try {
      preview(
        await api.call('plan', { boardId: board.id, record, goal: goal.trim(), model: model || undefined }),
      )
    } catch (e) {
      show(errorText(e))
    } finally {
      wait(false)
      sending.current = false
    }
  }
  function edit(next: TeamStep) {
    preview((old) => old && { ...old, steps: old.steps.map((it) => (it.id === next.id ? next : it)) })
  }
  async function dispatch(start: boolean) {
    if (!valid || !draft || locked || sending.current) return
    sending.current = true
    try {
      const result = await command(planCommand(draft, start), draft.expectedVersion)
      if (result) {
        setFilter('all')
        inspect(draft.steps[0].id)
        toast('已创建 ' + draft.steps.length + ' 项任务' + (start ? '，已启动就绪任务' : '，等待派发'))
      }
    } finally {
      sending.current = false
    }
  }
  return (
    <Modal
      title="一句话组队"
      subtitle={record?.recordId}
      icon="spark"
      className="team-plan"
      close={() => {
        if (!busy) setModal(null)
      }}
      footer={
        draft ? (
          <>
            <Button disabled={!valid || locked} onClick={() => dispatch(false)}>
              仅创建任务
            </Button>
            <Button
              disabled={!valid || locked}
              className="primary"
              icon="check"
              onClick={() => dispatch(true)}
            >
              创建并执行
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="stack gap16 jbody box-scroll">
        <Field label="协作目标" id="team-goal">
          <textarea
            id="team-goal"
            className="jinput"
            rows={2}
            maxLength={2000}
            data-initial-focus=""
            disabled={locked}
            placeholder="例如，核对库存与在途采购，给出补货建议"
            value={goal}
            onChange={(e) => {
              write(e.target.value)
              reset()
            }}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                void plan()
              }
            }}
          />
        </Field>
        <div className="r wrap">
          {!!planners.length && (
            <Select
              label="规划方式"
              value={model}
              disabled={locked}
              change={(id) => {
                choose(id)
                reset()
              }}
              items={[['', '本地规划'], ...planners.map((m) => [m, modelName(m)] as const)]}
            />
          )}
          <small className="grow">
            {model
              ? '目标和角色简介将发送给所选模型，可能产生费用。'
              : '本地生成，不调用模型。确认前不会派发。'}
          </small>
          <Button
            className={draft && !stale ? 'tonal' : 'primary'}
            icon="spark"
            disabled={!goal.trim() || locked}
            onClick={plan}
          >
            {planning ? '正在规划…' : draft ? '重新规划' : '生成分工'}
          </Button>
        </div>
        {failure && (
          <span role="alert" className="team-plan-issue">
            {failure}
          </span>
        )}
        {stale && (
          <div role="alert">
            <Notice title="协作空间已更新" tone="amber">
              请重新规划后再派发。
            </Notice>
          </div>
        )}
        {draft && (
          <>
            <div className="split wrap" aria-live="polite">
              <b>{draft.steps.length} 项任务 · 仅组内通信</b>
              <Pill tone="green" icon="shield">
                只读与草稿权限
              </Pill>
            </div>
            <ol className="team-plan-rows">
              {draft.steps.map((step) => (
                <PlanRow key={step.id} step={step} locked={locked} edit={edit} />
              ))}
            </ol>
            <small>仅创建后可继续改派角色。立即执行将并行启动就绪任务，模型调用可能产生费用。</small>
          </>
        )}
      </div>
    </Modal>
  )
}
