import { useState } from 'react'
import type { Employee } from '../../shared/employees'
import { useDesk, type Overlay } from '../controller'
import { Button, Check, Field, Icon, Modal, Notice, errorText } from '../ui'

export function TextEmployee({ person }: { person: Employee }) {
  const { roster, setModal, report } = useDesk()
  const [removing, ask] = useState(false)
  const [busy, setBusy] = useState(false)
  async function toggle() {
    if (busy) return
    setBusy(true)
    try {
      await roster.savePerson({ ...person, active: !person.active }, person)
    } catch (e) {
      report(e)
    } finally {
      setBusy(false)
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
            本地员工 · {person.active ? (person.automatic ? '按职责参与' : '仅点名时参与') : '已停用'}
          </small>
        </div>
        <Button className="tonal small" disabled={busy} onClick={() => setModal({ kind: 'person', person })}>
          编辑职责
        </Button>
      </div>
      <p className="employee-duty">{person.duty}</p>
      {!person.automatic && (
        <div className="web-phrase">
          使用 <b>@{person.name}</b> 邀请这位员工
        </div>
      )}
      <details>
        <summary>查看工作范围</summary>
        {person.rules && <p className="employee-duty">{person.rules}</p>}
        <p>
          和主 Agent 共用当前工作目录。可查文件和
          Git，文件修改和终端命令受当前会话授权限制。员工看不到历史对话和网页登录状态。
        </p>
        {removing ? (
          <div className="r gap8 wrap">
            <small>移除后不再接活。</small>
            <Button className="small" onClick={() => ask(false)}>
              保留
            </Button>
            <Button
              className="small danger"
              disabled={busy}
              onClick={async () => {
                if (busy) return
                setBusy(true)
                try {
                  await roster.removePerson(person)
                } catch (e) {
                  report(e)
                } finally {
                  setBusy(false)
                }
              }}
            >
              确认移除
            </Button>
          </div>
        ) : (
          <div className="r gap8">
            <Button className="small" disabled={busy} onClick={toggle}>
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
  const [automatic, setAutomatic] = useState(person?.automatic ?? true)
  const [active, toggle] = useState(person?.active ?? true)
  const [message, fail] = useState('')
  const [cancel, ask] = useState(false)
  const dirty =
    name !== (initial?.name ?? '') ||
    duty !== (initial?.duty ?? '') ||
    rules !== (initial?.rules ?? '') ||
    automatic !== (person?.automatic ?? true) ||
    active !== (person?.active ?? true)
  const close = () => setModal(null)
  const [saving, setSaving] = useState(false)
  async function save() {
    if (saving) return
    setSaving(true)
    try {
      const entry = await roster.savePerson(
        {
          name,
          duty,
          rules,
          automatic,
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
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      className="web-dialog"
      title={person ? '编辑员工职责' : idea ? '确认这位员工的职责' : '创建员工'}
      subtitle="本地员工"
      icon="person"
      close={() => !saving && (dirty ? ask(true) : close())}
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
            <Button className="ghost" disabled={saving} onClick={() => (dirty ? ask(true) : close())}>
              {person ? '取消' : '暂不创建'}
            </Button>
            <span className="grow" />
            <Button
              icon="check"
              disabled={saving || !name.trim() || !duty.trim()}
              className="primary"
              onClick={save}
            >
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
            placeholder="员工名称"
            onChange={(e) => rename(e.target.value)}
          />
        </Field>
        <Field id="staff-duty" label="日常职责">
          <textarea
            className="jinput"
            id="staff-duty"
            maxLength={600}
            rows={2}
            placeholder="这位员工日常负责什么，应该交付什么结果？"
            value={duty}
            onChange={(e) => describe(e.target.value)}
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
        <Check label="允许主 Agent 按职责安排工作" checked={automatic} change={setAutomatic}>
          允许主 Agent 按职责安排工作
        </Check>
        <small>开启后，主 Agent 会收到员工名称和职责摘要。关闭后仅在你点名时参与。</small>
        <Check label="启用员工" checked={active} change={toggle}>
          启用员工
        </Check>
        <Notice title="主 Agent 负责复核和交付" icon="shield">
          员工可用当前目录的文件、Git
          和终端工具。文件修改和命令遵循当前会话的权限。任务、职责和工具结果可能发送给所选模型并产生费用。请勿填写密钥。创建后按需接活，不会定时运行。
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
