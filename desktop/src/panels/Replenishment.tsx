import { useState } from 'react'
import { useDesk } from '../controller'
import { Decision } from '../Inspector'
import { Button, Field, Hit, KV, Modal, Notice, Options, Pill } from '../ui'
import { Trend } from './Trend'

export function Replenishment() {
  const { board, command, busy, inspect, openFile, setModal, toast, supply } = useDesk()
  const { days, choice, approval, receipt, intent, quantity } = board.data
  const [note, setNote] = useState(board.data.note ?? '补充未来覆盖期内的可售库存，已扣除现有库存。')
  const [pendingPeriod, setPendingPeriod] = useState('')
  const approved = approval === 'approved'
  const pending = approval === 'pending'
  if (!supply)
    return (
      <Notice title="未收到补货数据" tone="amber">
        请更新或重新连接 Java 服务后再查看。
      </Notice>
    )
  const { demand, units, sku, orderId, inbound, orders, dailyAverage, sources, periods, warehouse, product } =
    supply
  const file = board.tasks.find((t) => t.id === sources.proposal)?.output
  const lines: [string, string, string, string][] = [
    ['目标需求', days + ' 天 · 日均 ' + dailyAverage + ' 件', sources.forecast, demand + ' 件'],
    ['可售库存', '已排除冻结量', sources.inventory, '− ' + units + ' 件'],
    [
      '在途采购',
      orderId,
      sources.purchase,
      choice ? (choice === 'include' ? '− ' + inbound + ' 件' : '未计入') : '待确认',
    ],
    ['建议补货', '测算草稿', sources.proposal, quantity ? quantity + ' 件' : '等待决定'],
  ]
  async function period(value: string) {
    if (approved || busy || days === value) return
    if ((pending || board.tasks.some((t) => !t.managed && t.spec.deps.length > 0)) && !pendingPeriod) {
      setPendingPeriod(value)
      return
    }
    const response = await command({ type: 'period', input: { days: Number(value) } })
    if (response) toast('已按 ' + value + ' 天重新测算')
    setPendingPeriod('')
  }
  async function request() {
    if (pending) {
      setModal({ kind: 'confirmPlan', intent })
      return
    }
    const response = await command({ type: 'request', input: { note } })
    if (response) setModal({ kind: 'confirmPlan', intent: response.board.data.intent })
  }
  return (
    <>
      <div className="split sku-line">
        <div className="r">
          <Pill tone="blue" icon="box">
            {sku}
          </Pill>
          <b>{product}</b>
          <small>{warehouse}</small>
        </div>
        <Pill tone={approved ? 'green' : 'amber'} icon={approved ? 'done' : 'shield'}>
          {approved ? '模拟申请已提交' : pending ? '申请待审批' : '离线示例 · 不连接 ERP'}
        </Pill>
      </div>
      <div className="biz-grid">
        <div className="stack gap16">
          <section className="biz-card">
            <div className="split">
              <h3>需求预测</h3>
              {approved ? (
                <Pill tone="purple">{days} 天</Pill>
              ) : (
                <Options
                  label="覆盖周期"
                  items={periods.map((days) => [String(days), days + ' 天'])}
                  value={days}
                  change={period}
                />
              )}
            </div>
            <div className="r sp12">
              <span className="bigNum">
                {demand} <small>件</small>
              </span>
              <span className="muted">预计 {days} 天需求</span>
            </div>
            <Trend values={orders} />
          </section>
          <section className="biz-card">
            <div className="split">
              <h3>测算依据</h3>
              <small>点击任务查看来源</small>
            </div>
            <div className="business-table" role="table" aria-label="测算依据">
              {lines.map(([name, explain, id, result]) => (
                <div role="row" key={id}>
                  <span role="cell">{name}</span>
                  <small role="cell">{explain}</small>
                  <Hit className="source-task" icon="out" size={13} onClick={() => inspect(id)}>
                    {id}
                  </Hit>
                  <b role="cell">{result}</b>
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="stack gap16">
          <section className="biz-card supplyCard">
            <div className="split">
              <h3>建议补货量</h3>
              <Pill icon="file" tone="purple">
                {approval === 'approved' ? '模拟回执' : '草稿'}
              </Pill>
            </div>
            <div className="supply-value">
              {quantity ?? '—'} <span>件</span>
            </div>
            <small>
              {choice
                ? choice === 'include'
                  ? '已计入在途 ' + inbound + ' 件'
                  : '未计入日期不确定的采购单'
                : '等待确认采购单 ' + orderId}
            </small>
            {choice ? (
              <div className="stack gap12 sp12">
                <div className="cover-stack">
                  <i className="green" style={{ flex: units }} />
                  {choice === 'include' && <i className="amber" style={{ flex: inbound }} />}
                  <i className="purple" style={{ flex: Number(quantity) }} />
                </div>
                <div className="r wrap">
                  <Pill className="open" tone="green" icon="dot">
                    可售 {units}
                  </Pill>
                  <Pill tone="amber" className="open" icon="dot">
                    在途 {choice === 'include' ? inbound : 0}
                  </Pill>
                  <Pill tone="purple" className="open" icon="dot">
                    补货 {quantity}
                  </Pill>
                </div>
                <div className="split">
                  <Button
                    className="textbtn"
                    icon="file"
                    disabled={!file}
                    onClick={() => file && openFile(file)}
                  >
                    查看草稿
                  </Button>
                  {!approved && (
                    <Button className="textbtn" icon="refresh" onClick={() => inspect(sources.purchase)}>
                      复查在途决定
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <Decision />
            )}
          </section>
          <section className="biz-card stack gap16">
            <div className="split">
              <h3>补货申请</h3>
              <small>{warehouse} · 采购组</small>
            </div>
            {quantity === '0' ? (
              <Notice title="已覆盖本期需求" tone="green" icon="done">
                当前无需补货，不能提交零数量申请。
              </Notice>
            ) : approved ? (
              <>
                <Notice title="已完成本地模拟" tone="green" icon="done">
                  未向 ERP 写入，未通知供应商。
                </Notice>
                <KV label="模拟编号">{receipt}</KV>
                <KV label="申请补货">{quantity} 件</KV>
              </>
            ) : (
              <>
                {approval === 'rejected' && (
                  <Notice title="上次申请已拒绝" tone="amber">
                    可以修改备注后重新申请。
                  </Notice>
                )}
                <Field label="申请备注" id="plan-note">
                  <textarea
                    id="plan-note"
                    className="jinput"
                    rows={3}
                    disabled={pending}
                    value={pending ? board.data.note : note}
                    maxLength={1000}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </Field>
                <Button icon="shield" className="primary" disabled={!quantity || busy} onClick={request}>
                  {pending ? '核对待审批申请' : '核对模拟申请'}
                </Button>
                <small>决定是否计入在途只影响测算。确认申请是单独的操作。</small>
              </>
            )}
          </section>
        </div>
      </div>
      {pendingPeriod && (
        <Modal
          title="重新测算？"
          icon="refresh"
          close={() => setPendingPeriod('')}
          footer={
            <>
              <Button onClick={() => setPendingPeriod('')}>取消</Button>
              <Button className="primary" onClick={() => period(pendingPeriod)}>
                确认重算
              </Button>
            </>
          }
        >
          <div className="jbody">
            切换到 {pendingPeriod} 天会使当前草稿和待批申请失效，相关下游任务需要重新运行。
          </div>
        </Modal>
      )}
    </>
  )
}
export function ConfirmPlan({ intent }: { intent: string }) {
  const { board, command, busy, setModal, toast, supply } = useDesk()
  const data = board.data
  const valid = !!supply && data.intent === intent && data.approval === 'pending'
  async function confirm(type: 'approve' | 'reject') {
    const ok = await command({ type, input: { intent } })
    if (ok) {
      setModal(null)
      toast(type === 'approve' ? '已在本地生成模拟回执' : '已拒绝本次申请')
    }
  }
  return (
    <Modal
      title="核对补货申请"
      icon="shield"
      close={() => setModal(null)}
      footer={
        valid ? (
          <>
            <Button className="danger" disabled={busy} onClick={() => confirm('reject')}>
              拒绝申请
            </Button>
            <Button className="primary" disabled={busy} onClick={() => confirm('approve')}>
              确认模拟提交
            </Button>
          </>
        ) : (
          <Button onClick={() => setModal(null)}>返回面板</Button>
        )
      }
    >
      <div className="jbody stack gap16">
        {valid ? (
          <>
            <Notice title="本次仅在离线工作区记录回执" tone="amber">
              提交后，本次计划将锁定。不会创建真实采购单。
            </Notice>
            <KV label="仓库与商品">
              {supply.warehouse} · {supply.sku}
            </KV>
            <KV label="覆盖周期">{data.days} 天</KV>
            <KV label="在途量">{data.choice === 'include' ? '计入 ' + supply.inbound + ' 件' : '不计入'}</KV>
            <KV label="补货数量">
              <b className="bigNum">{data.quantity} 件</b>
            </KV>
            <div className="wrap">{data.note}</div>
          </>
        ) : (
          <Notice title="申请已变化，请返回面板重新核对" tone="amber" />
        )}
      </div>
    </Modal>
  )
}
