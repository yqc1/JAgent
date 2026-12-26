import type { PanelExtension, PanelProps } from '../sdk'
import { Trend } from '../Trend'
import { Options } from '../../ui'

function StockHistory({ item, fields, readOnly, setField }: PanelProps) {
  if (!item || item.values.sku !== fields.sku) return null
  let counts: unknown
  try {
    counts = JSON.parse(item.metadata.orders)
  } catch {
    return null
  }
  if (!Array.isArray(counts) || counts.length !== 7 || counts.some((n) => !Number.isFinite(n) || n < 0))
    return null
  return (
    <section className="stack">
      <div className="split">
        <h3>近七天出库</h3>
        <span className="bigNum">
          {item.metadata.units} <small>件可售</small>
        </span>
      </div>
      <Trend values={counts} />
      {!readOnly && (
        <div className="split">
          <small>常用覆盖周期</small>
          <Options
            label="常用覆盖周期"
            items={[
              ['7', '7 天'],
              ['14', '14 天'],
              ['21', '21 天'],
            ]}
            value={fields.days}
            change={(v) => setField('days', v)}
          />
        </div>
      )}
    </section>
  )
}

export default { panelId: 'inventory', Body: StockHistory } satisfies PanelExtension
