import { useState } from 'react'
import { type Employee, type EmployeeIdea } from '../../shared/employees'
import { useDesk, type Overlay } from '../controller'
import { Button, Check, Field, Icon, Modal, Notice, Pill, errorText } from '../ui'

export function TextEmployee({ person }: { person: Employee }) {
  const { roster, setModal, report } = useDesk()
  const [removing, ask] = useState(false)
  function toggle() {
    try {
      roster.savePerson({ ...person, active: !person.active }, person)
    } catch (e) {
      report(e)
    }
  }
  return (
    <article className="web-member text-employee">
      <div className="r gap12">
        <span className="web-emblem">
          <Icon name="person" size={21} />
        </span>
        <div className="stack tight grow">
          <h3 className="wrap">{person.name}</h3>
          <small>
            文字工作 · {person.active ? (person.triggers.length ? '按职责接活' : '仅点名时参与') : '已停用'}
          </small>
        </div>
        <Button className="tonal small" onClick={() => setModal({ kind: 'person', person })}>
          编辑职责
        </Button>
      </div>
      <p className="employee-duty">{person.duty}</p>
      <div className="web-phrase">
        在会话里说 <b>“@{person.name}”</b>
        {person.triggers.length ? ' 或提到 ' + person.triggers.join('、') : ''}
      </div>
      <details>
        <summary>查看工作范围</summary>
        {person.rules && <p className="employee-duty">{person.rules}</p>}
        <p>使用本轮模型。限本轮任务、自己的职责和所需的上游报告，无法访问历史对话、业务网页或工具。</p>
        {removing ? (
          <div className="r gap8 wrap">
            <small>移除后不再接活。</small>
            <Button className="small" onClick={() => ask(false)}>
              保留
            </Button>
            <Button
              className="small danger"
              onClick={() => {
                try {
                  roster.removePerson(person.id)
                } catch (e) {
                  report(e)
                }
              }}
            >
              确认移除
            </Button>
          </div>
        ) : (
          <div className="r gap8">
            <Button className="small" onClick={toggle}>
              {person.active ? '停用' : '启用'}
            </Button>
            <Button className="small textbtn" onClick={() => ask(true)}>
              移除员工
            </Button>
          </div>
        )}
      </details>
    </article>
  )
}

export function EmployeeForm({ config }: { config: Extract<Overlay, { kind: 'person' }> }) {
  const { roster, setModal, toast, chatDrafts, editDraft } = useDesk()
  const { person, idea, sourceText, chatKey } = config
  const initial = person ?? idea
  const [name, rename] = useState(initial?.name ?? '')
  const [duty, describe] = useState(initial?.duty ?? '')
  const [rules, instruct] = useState(initial?.rules ?? '')
  const [tags, tag] = useState(initial?.triggers.join('、') ?? '')
  const [active, toggle] = useState(person?.active ?? true)
  const [message, fail] = useState('')
  const [cancel, ask] = useState(false)
  const dirty =
    name !== (initial?.name ?? '') ||
    duty !== (initial?.duty ?? '') ||
    rules !== (initial?.rules ?? '') ||
    tags !== (initial?.triggers.join('、') ?? '') ||
    active !== (person?.active ?? true)
  const close = () => setModal(null)
  function save() {
    try {
      const entry = roster.savePerson(
        {
          name,
          duty,
          rules,
          triggers: tags
            .split(/[、,，；;\n]/)
            .map((t) => t.trim())
            .filter(Boolean),
          id: person?.id ?? crypto.randomUUID(),
          active,
        },
        person,
      )
      if (chatKey && sourceText) {
        const note = chatDrafts.get(chatKey)
        if (note?.text === sourceText) editDraft(chatKey, { ...note, text: '' }, note)
      }
      toast(entry.name + (person ? ' · 职责已更新' : ' 已加入我的员工'))
      close()
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <Modal
      className="web-dialog"
      title={person ? '编辑员工职责' : idea ? '确认这位员工的职责' : '创建文字员工'}
      subtitle="文字工作"
      icon="person"
      close={() => (dirty ? ask(true) : close())}
      footer={
        cancel ? (
          <>
            <span className="grow">放弃未保存的修改？</span>
            <Button onClick={() => ask(false)}>继续编辑</Button>
            <Button className="danger" onClick={close}>
              放弃修改
            </Button>
          </>
        ) : (
          <>
            <Button className="ghost" onClick={() => (dirty ? ask(true) : close())}>
              {person ? '取消' : '暂不创建'}
            </Button>
            <span className="grow" />
            <Button icon="check" disabled={!name.trim() || !duty.trim()} className="primary" onClick={save}>
              {person ? '保存修改' : '确认创建员工'}
            </Button>
          </>
        )
      }
    >
      <div className="jbody box-scroll web-body">
        <Field id="staff-name" label="员工名称">
          <input
            className="jinput"
            id="staff-name"
            data-initial-focus
            maxLength={40}
            value={name}
            placeholder="例如，周报助理"
            onChange={(e) => rename(e.target.value)}
          />
        </Field>
        <Field id="staff-duty" label="日常职责">
          <textarea
            className="jinput"
            id="staff-duty"
            maxLength={600}
            rows={2}
            placeholder="把我提供的零散进展整理成一份周报。"
            value={duty}
            onChange={(e) => describe(e.target.value)}
          />
        </Field>
        <Field
          id="staff-tags"
          label="接活关键词"
          hint="用顿号分隔，最多 8 个。请求开头提到关键词时自动参与，留空时用 @员工名称 点名。"
        >
          <input
            className="jinput"
            id="staff-tags"
            maxLength={330}
            placeholder="周报、本周进展、这周的进展"
            value={tags}
            onChange={(e) => tag(e.target.value)}
          />
        </Field>
        <Field id="staff-rules" label="工作要求（可选）">
          <textarea
            className="jinput"
            id="staff-rules"
            rows={3}
            maxLength={1600}
            placeholder="交付格式、需要核对的事项、不能做什么…"
            value={rules}
            onChange={(e) => instruct(e.target.value)}
          />
        </Field>
        <Check label="启用员工" checked={active} change={toggle}>
          启用员工
        </Check>
        <Notice title="主 Agent 负责复核和交付" icon="shield">
          在本机保存这些设置。派活时，本条消息和职责会发给当前会话的模型，可能产生额外费用。员工没有工具、网页权限或历史会话。请勿填写密钥和业务原文。
        </Notice>
        {message && (
          <div className="web-error" role="alert">
            {message}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function Idea({ idea, dismiss }: { idea: EmployeeIdea; dismiss: () => void }) {
  const { setModal } = useDesk()
  return (
    <div className="employee-tip">
      <span className="web-emblem">
        <Icon name="person" size={19} />
      </span>
      <div className="stack tight grow">
        <strong>把这类工作教给{idea.name || '一位员工'}？</strong>
        <small>{idea.duty || '先写清职责，下次再遇到同类工作就能自动分配。'}</small>
      </div>
      <Button className="ghost small" onClick={dismiss}>
        这次不用
      </Button>
      <Button className="tonal small" onClick={() => setModal({ kind: 'person', idea })}>
        查看建议
      </Button>
    </div>
  )
}

export function StaffRouting({ employees, skip }: { employees: Employee[]; skip: () => void }) {
  return (
    <div role="status" className="staff-routing">
      <div className="r gap6 wrap">
        <Icon name="flow" size={15} />
        {employees.map((e) => (
          <Pill key={e.id} tone="purple">
            {e.name}
          </Pill>
        ))}
        <span>
          {employees.length > 1
            ? '主 Agent 先分工，再汇总 · 预计 ' + (employees.length + 2) + ' 次模型调用'
            : '接收本条消息，主 Agent 复核 · 预计 2 次模型调用'}
        </span>
      </div>
      <Button className="small ghost" onClick={skip}>
        本次主 Agent 独立处理
      </Button>
    </div>
  )
}
