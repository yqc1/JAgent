import { useState } from 'react'
import { workKinds, isPractice, type WebEmployee, type WebMode } from '../../shared/web-employee'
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
            {kind.label} · {isPractice(employee) ? '离线练习' : '当前工作区'}
          </small>
        </div>
        <Button className="tonal small" icon="play" onClick={() => setModal({ kind: 'web', employee })}>
          交给他做
        </Button>
      </div>
      <div className="web-phrase">
        在会话里说 <b>“{employee.trigger}”</b>
      </div>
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
            <small>移除后需重新示范。</small>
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
                  practice: isPractice(employee),
                })
              }
            >
              重新示范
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

export function Employees() {
  const { roster, setModal } = useDesk()
  const count = roster.people.length + roster.entries.length
  function create(mode: WebMode, practice = false) {
    setModal({ kind: 'web', mode, practice })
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
            <p>日常工作交给主 Agent。你决定谁加入，他负责分工和复核。</p>
          </div>
          <Button
            className="primary"
            icon="userplus"
            disabled={roster.damaged}
            onClick={() => setModal({ kind: 'person' })}
          >
            创建文字员工
          </Button>
        </div>
        {roster.damaged && (
          <Notice title="暂时无法加载员工档案" tone="amber">
            本机已有记录已保留。
          </Notice>
        )}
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
            <Button
              className="small tonal"
              icon="play"
              disabled={roster.damaged}
              onClick={() => create('transfer', true)}
            >
              用示例试一遍
            </Button>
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
            <span>网页员工在本机处理，不发给模型。填入前请核对，部分网站会自动保存。</span>
          </div>
        </div>
      </div>
    </section>
  )
}
