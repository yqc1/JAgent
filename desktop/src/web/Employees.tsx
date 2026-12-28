import { useState } from 'react'
import { workKinds, type WebEmployee, type WebMode } from '../../shared/web-employee'
import { TextEmployee } from './TextEmployee'
import { useDesk } from '../controller'
import { Button, Hit, Icon, Notice, Pill } from '../ui'

function Employee({ employee }: { employee: WebEmployee }) {
  const { setModal, roster, report } = useDesk()
  const [confirm, setConfirm] = useState(false)
  const { source, target, id } = employee
  const kind = workKinds[employee.mode]
  return (
    <article className="web-member">
      <div className="r gap12">
        <span className="web-emblem">
          <Icon name={kind.icon} size={21} />
        </span>
        <div className="stack tight grow">
          <h3 className="wrap">{employee.name}</h3>
          <small>
            {kind.label} · {employee.automatic ? '按职责参与' : '仅本机使用'}
          </small>
        </div>
        <Button className="tonal small" icon="play" onClick={() => setModal({ kind: 'web', employee })}>
          交给他做
        </Button>
      </div>
      <p className="employee-duty">{employee.duty}</p>
      <details>
        <summary>查看工作范围</summary>
        {source && (
          <p className="wrap">
            只读 · {new URL(source.start).host} · {source.fields.map((f) => f.label).join('、')}
          </p>
        )}
        {target && (
          <p className="wrap">
            填入 · {new URL(target.start).host} · {target.fields.map((f) => f.label).join('、')}
          </p>
        )}
        {source &&
          target &&
          target.fields.map((f, i) => (
            <p className="wrap" key={f.label}>
              {source.fields[employee.mapping[i]].label} → {f.label}
            </p>
          ))}
        {confirm ? (
          <div className="r gap8 wrap">
            <small>移除后需重新配置。</small>
            <Button className="small" onClick={() => setConfirm(false)}>
              保留
            </Button>
            <Button
              className="small danger"
              onClick={() => {
                try {
                  roster.remove(id)
                } catch (err) {
                  report(err)
                }
              }}
            >
              确认移除
            </Button>
          </div>
        ) : (
          <div className="r gap8">
            <Button
              className="small"
              onClick={() =>
                setModal({
                  kind: 'web',
                  mode: employee.mode,
                  replace: employee,
                })
              }
            >
              重新配置
            </Button>
            <Button className="textbtn small" onClick={() => setConfirm(true)}>
              移除员工
            </Button>
          </div>
        )}
      </details>
    </article>
  )
}

function ImportReview() {
  const { roster, report } = useDesk()
  const [busy, waiting] = useState(false)
  const recovery = roster.recovery
  if (!recovery)
    return (
      <Notice title="暂时无法加载员工档案" tone="amber">
        本机已有记录已保留。
        <Button className="small ghost" onClick={() => void roster.refresh()}>
          重试
        </Button>
      </Notice>
    )
  const { entries, invalid, overflow } = recovery
  return (
    <Notice title="升级前的员工档案需要核对" tone="amber">
      <div className="stack gap10">
        <span>
          有 {invalid + overflow} 项待处理。格式、名称或敏感信息异常 {invalid} 项，超出容量 {overflow} 项。
        </span>
        <span>原始记录保留在本机。仅导入下方档案。未通过检查的员工请重新创建。</span>
        {entries.length > 0 && (
          <details>
            <summary>查看可导入的 {entries.length} 位员工</summary>
            {entries.map((e) => (
              <div className="wrap" key={e.id}>
                {e.name} · {e.active ? (e.automatic ? '按职责参与' : '仅点名时参与') : '停用'}
              </div>
            ))}
          </details>
        )}
        <div>
          <Button
            className="small tonal"
            disabled={busy}
            onClick={async () => {
              if (busy) return
              waiting(true)
              try {
                await roster.recover()
              } catch (error) {
                report(error)
                await roster.refresh()
              } finally {
                waiting(false)
              }
            }}
          >
            {entries.length ? '仅导入通过检查的 ' + entries.length + ' 位员工' : '保留原记录，使用空名册'}
          </Button>
        </div>
      </div>
    </Notice>
  )
}

export function Employees() {
  const { roster, setModal } = useDesk()
  const count = roster.people.length + roster.entries.length
  function create(mode: WebMode) {
    setModal({ kind: 'web', mode })
  }
  return (
    <section className="library box-scroll web-team">
      <div className="page-limit">
        <div className="web-intro">
          <div className="stack gap6">
            <div className="r gap8">
              <h1>我的员工</h1>
              {count > 0 && <Pill tone="purple">{count} 位</Pill>}
            </div>
            <p>告诉主 Agent 你的日常工作，确认员工档案后加入。也可以在这里直接创建。</p>
          </div>
          <Button
            className="primary"
            icon="userplus"
            disabled={roster.damaged}
            onClick={() => setModal({ kind: 'person' })}
          >
            创建员工
          </Button>
        </div>
        {roster.damaged && <ImportReview />}
        {count > 0 && (
          <div className="web-members">
            {roster.people.map((person) => (
              <TextEmployee key={person.id} person={person} />
            ))}
            {roster.entries.map((e) => (
              <Employee key={e.id} employee={e} />
            ))}
          </div>
        )}
        <div className="web-new">
          <div className="web-start">
            <div className="r gap8">
              <h2>从业务系统创建网页员工</h2>
              <Pill tone="purple">预览</Pill>
            </div>
          </div>
          <p>输入网址，自己登录，选择允许使用的字段。</p>
          <div className="web-kinds">
            {(Object.keys(workKinds) as WebMode[]).map((mode) => {
              const kind = workKinds[mode]
              return (
                <Hit
                  key={mode}
                  className={'web-kind ' + mode}
                  disabled={roster.damaged}
                  onClick={() => create(mode)}
                >
                  <span className="web-emblem">
                    <Icon name={kind.icon} size={21} />
                  </span>
                  <span className="web-kind-label">
                    {kind.label}
                    <Icon name="right" />
                  </span>
                  <span className="web-hint">{kind.desc}</span>
                </Hit>
              )
            })}
          </div>
          <div className="web-footnote">
            <Icon name="shield" />
            <span>
              可授权主 Agent
              查看员工名称、职责和工作类型。网页记录留在本机，填入前请核对，部分网站会自动保存。
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
