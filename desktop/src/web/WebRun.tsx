import { useState } from 'react'
import {
  draftValues,
  employeeMessage,
  isPractice,
  mappedValues,
  sameRecord,
  summarize,
  workKinds,
  type WebEmployee,
  type WebPage,
  type Sheet,
  type PageKind,
} from '../../shared/web-employee'
import { api, useDesk } from '../controller'
import { Button, Field, Icon, Modal, Notice, Pill, Select } from '../ui'
import type { WebSession } from './session'
import { WindowLink } from './WindowLink'

interface Props {
  employee: WebEmployee
  session: WebSession
  original: string
  complete: () => void
  close: () => void
  finished: boolean
  closing: boolean
  keep: () => void
}
interface Review {
  handle: string
  approval: string
  values: string[]
}

function Overview({ sheet, source }: { sheet: Sheet; source: WebPage }) {
  const { fields } = source
  const preferred = fields.findIndex((f) => f.label.includes('状态'))
  const [column, select] = useState(preferred === -1 ? fields.length - 1 : preferred)
  const groups = summarize(sheet, column)
  return (
    <>
      <div className="split gap10">
        <strong>当前页 · {sheet.rows.length} 条记录</strong>
        <div className="r gap8">
          <small>按列汇总</small>
          <Select
            label="汇总列"
            items={fields.map((f, i) => [String(i), f.label])}
            value={String(column)}
            change={(i) => select(Number(i))}
          />
        </div>
      </div>
      <div className="web-groups">
        {groups.map(([value, count]) => (
          <div key={value}>
            <span>{value}</span>
            <strong>{count} 条</strong>
          </div>
        ))}
      </div>
      <div className="web-table box-scroll">
        <table>
          <thead>
            <tr>
              {fields.map((f) => (
                <th key={f.label}>{f.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => (
                  <td key={j}>{value || '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function WebRun({ employee, session, original, complete, finished, close, closing, keep }: Props) {
  const { setModal } = useDesk()
  const { source, target, mode, mapping } = employee
  const { busy, error, run, fail } = session
  const practice = isPractice(employee)
  const [options, updateOptions] = useState<{ handle: string; items: Map<string, string[]> }>()
  const [sheet, setSheet] = useState<Sheet>()
  const [index, pick] = useState(-1)
  const [review, setReview] = useState<Review>()
  const [values, setValues] = useState(() => {
    return target ? draftValues(target.fields, employeeMessage(employee, original) ?? '') : []
  })
  const chosen = sheet?.rows[index]
  const ready = target && values.length === target.fields.length && values.every((v) => v.trim())
  const canRead = !!source && (practice || session.opened.source === source.start)
  const canFill = !!target && (practice || session.opened.target === target.start)
  const kind = workKinds[mode]
  async function scan(place: PageKind, page: WebPage) {
    if (practice && session.opened[place] !== page.start) await session.open(place, page.start)
    return session.scan(place, page.start, page)
  }
  const dropdowns = target?.fields.filter((f) => f.type === 'select') ?? []
  async function getOptions() {
    if (!target || !dropdowns.length) return
    const { handle, ticket } = await scan('target', target)
    const lists = await api.web('options', { handle, ticket, fields: dropdowns })
    updateOptions({ handle, items: new Map(dropdowns.map((field, i) => [field.label, lists[i]])) })
    if (lists.some((choices) => !choices.length)) fail('部分字段选项过多或有重复项，请对照原网页填写。')
  }
  async function records() {
    const current = await scan('source', source!)
    return api.web('read', { handle: current.handle, ticket: current.ticket, fields: source!.fields })
  }
  async function read() {
    pick(-1)
    setSheet(undefined)
    setValues([])
    const snapshot = await records()
    if (!snapshot.rows.length) throw Error('当前页没有可读取的记录。')
    setSheet(snapshot)
    if (!target) complete()
  }
  function choose(n: number) {
    pick(n)
    fail('')
    setValues(mappedValues(sheet!.rows[n], mapping))
  }
  async function verifyRow() {
    if (!source) return
    const next = (await records()).rows[index]
    if (!sameRecord(chosen, next)) {
      setSheet(undefined)
      pick(-1)
      setValues([])
      throw Error('来源记录已变化。请重新读取并选择。')
    }
  }
  async function preview() {
    if (!target || !ready) return
    await verifyRow()
    const { handle, ticket } = await scan('target', target)
    const approval = await api.web('preview', { handle, ticket, fields: target.fields, values })
    setReview({ handle, approval, values: [...values] })
  }
  async function back() {
    if (!review) return
    setReview(undefined)
    await api.web('discard', { handle: review.handle })
  }
  async function fill() {
    if (!review) return
    const { handle, approval } = review
    try {
      await verifyRow()
      if (!session.active()) return
      await api.web('fill', { handle, approval })
      complete()
    } catch (err) {
      setReview(undefined)
      await api.web('discard', { handle }).catch(() => {})
      throw err
    }
  }
  function footer() {
    if (closing)
      return (
        <>
          <span className="grow">关窗后可能失去未提交的内容。</span>
          <Button onClick={keep}>继续查看</Button>
          <Button className="danger" onClick={() => setModal(null)}>
            关闭业务窗口
          </Button>
        </>
      )
    if (finished && target)
      return (
        <>
          <Button className="ghost" onClick={close}>
            结束本次
          </Button>
          <span className="grow" />
          <Button className="primary" onClick={() => session.show('target', target.start)}>
            查看目标网页
          </Button>
        </>
      )
    return (
      <>
        <Button className="ghost" disabled={busy} onClick={close}>
          {finished ? '完成' : '停止本次'}
        </Button>
        <span className="grow" />
        {source && !review && (
          <Button
            className={sheet ? 'tonal' : 'primary'}
            disabled={!canRead || busy}
            onClick={() => run(read)}
          >
            {sheet ? '重新读取' : '读取授权列'}
          </Button>
        )}
        {target &&
          (!source || sheet) &&
          (review ? (
            <>
              <Button disabled={busy} onClick={() => run(back)}>
                返回修改
              </Button>
              <Button className="primary" disabled={busy} icon="check" onClick={() => run(fill)}>
                确认填入
              </Button>
            </>
          ) : (
            <Button
              className="primary"
              disabled={busy || !canFill || !ready}
              icon="right"
              onClick={() => run(preview)}
            >
              预览填入
            </Button>
          ))}
      </>
    )
  }
  return (
    <Modal
      className="web-dialog"
      title={employee.name}
      subtitle={practice ? '离线练习' : kind.label}
      icon={kind.icon}
      close={close}
      footer={footer()}
    >
      <div className="jbody box-scroll web-body" aria-busy={busy}>
        {review && target ? (
          <div className="stack gap12">
            <div className="r gap10">
              <span className="web-emblem">
                <Icon name={finished ? 'check' : kind.icon} size={22} />
              </span>
              <div className="stack tight">
                <h2>{finished ? '已填入，未点击提交' : '核对即将填入的内容'}</h2>
                <small className="wrap">
                  {source ? new URL(source.start).host + ' → ' : ''}
                  {new URL(target.start).host}
                </small>
              </div>
            </div>
            {source && chosen && (
              <span className="wrap">
                来源第 {index + 1} 条 · {chosen.slice(0, 2).join(' · ')}
              </span>
            )}
            <div className="web-field-list">
              {target.fields.map((field, i) => (
                <div className="web-field web-value" key={field.label}>
                  <span>{field.label}</span>
                  <strong>{review.values[i]}</strong>
                </div>
              ))}
            </div>
            {finished ? (
              <Notice title={practice ? '练习结束，看看填写结果' : '请接手检查原网页'} icon="check">
                {practice
                  ? '这是练习系统，已禁用提交。'
                  : '请在业务窗口核对并自行决定是否提交，网页也可能自动保存输入。'}
              </Notice>
            ) : (
              <Notice tone="amber" title="仅填入空白字段，不点击提交" icon="shield">
                请核对目标单据和每项内容，网页可能自动保存或提交输入。两分钟内有效。
              </Notice>
            )}
          </div>
        ) : (
          <>
            {source && (
              <>
                {!practice && <WindowLink kind="source" session={session} start={source.start} />}
                {!sheet ? (
                  <div className="stack gap10">
                    <h2>{practice ? '读取练习订单' : '请先登录并打开列表页'}</h2>
                    <small>只读下列字段，最多 50 行。读取的内容仅在本次操作中使用。</small>
                    <div className="r gap6 wrap">
                      {source.fields.map((f) => (
                        <Pill key={f.label} tone="blue">
                          {f.label}
                        </Pill>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {sheet.more && (
                      <Notice tone="amber" title="仅显示当前页前 50 行">
                        可在来源系统筛选后重新读取。
                      </Notice>
                    )}
                    {!target ? (
                      <Overview source={source} sheet={sheet} />
                    ) : (
                      <>
                        <Field label="选择一条记录" id="web-row">
                          <Select
                            label="选择记录"
                            id="web-row"
                            disabled={busy}
                            value={String(index)}
                            items={[
                              ['-1', '请选择要转填的记录', true],
                              ...sheet.rows.map(
                                (row, i) => [String(i), i + 1 + ' · ' + row.slice(0, 2).join(' · ')] as const,
                              ),
                            ]}
                            change={(key) => choose(Number(key))}
                            describe={(key) => ({ note: sheet.rows[Number(key)]?.slice(2).join(' · ') })}
                          />
                        </Field>
                        {chosen && (
                          <div className="web-field-list">
                            {target.fields.map((f, i) => (
                              <div key={f.label} className="web-field web-value">
                                <span>{f.label}</span>
                                <strong>{values[i] || '来源为空，请选其他记录'}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {target && (!source || chosen) && (
              <>
                {!practice && <WindowLink kind="target" session={session} start={target.start} />}
                {!source && (
                  <>
                    <div className="split gap10">
                      <b className="grow">准备录入的资料</b>
                      {!!dropdowns.length && (
                        <Button className="small" disabled={busy || !canFill} onClick={() => run(getOptions)}>
                          {options ? '更新网页选项' : '读取网页选项'}
                        </Button>
                      )}
                      {practice && values.every((v) => !v) && (
                        <Button
                          className="small tonal"
                          onClick={() =>
                            setValues(
                              draftValues(
                                target.fields,
                                '客户名称：春山书店；来源渠道：展会；跟进备注：周五确认到货时间',
                              ),
                            )
                          }
                        >
                          填入示例资料
                        </Button>
                      )}
                    </div>
                    <div className="stack gap12">
                      {target.fields.map((f, i) => {
                        const items =
                          options && options.handle === session.id('target')
                            ? options.items.get(f.label)
                            : undefined
                        const props = {
                          id: 'web-value-' + i,
                          className: 'jinput',
                          autoComplete: 'off',
                          maxLength: 500,
                          disabled: busy,
                          value: values[i],
                          placeholder:
                            f.type === 'select'
                              ? '与网页选项文字一致'
                              : f.type === 'date'
                                ? 'YYYY-MM-DD'
                                : '输入' + f.label,
                          onChange: (e: { target: { value: string } }) =>
                            setValues(values.map((v, k) => (i === k ? e.target.value : v))),
                        }
                        return (
                          <Field key={f.label} label={f.label} id={props.id}>
                            {items?.length ? (
                              <Select
                                label={f.label}
                                id={props.id}
                                disabled={busy}
                                value={values[i]}
                                change={(value) => setValues(values.map((v, k) => (i === k ? value : v)))}
                                items={[
                                  ['', '请选择' + f.label, true],
                                  ...(values[i] && !items.includes(values[i])
                                    ? [[values[i], '未匹配 · ' + values[i], true] as const]
                                    : []),
                                  ...items.map((s) => [s, s] as const),
                                ]}
                              />
                            ) : f.type === 'textarea' ? (
                              <textarea {...props} rows={3} />
                            ) : (
                              <input {...props} />
                            )}
                          </Field>
                        )
                      })}
                    </div>
                    <small>
                      下次在会话里说“{employee.trigger}”，另起一行按“{target.fields[0].label}
                      ：内容”的格式提供资料。
                    </small>
                  </>
                )}
                <small>
                  {!practice && '请在目标窗口打开空白表单。'}
                  预览不写入。网页内会比对同表单的其他控件，防止填错单据。
                </small>
              </>
            )}
          </>
        )}
        {busy && <small role="status">正在核对网页…</small>}
        {error && (
          <div className="web-error" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
