export function Trend({ values }: { values: number[] }) {
  const total = values.reduce((a, b) => a + b, 0)
  const average = total / values.length
  const top = Math.max(1, ...values) * 1.18
  const x = (i: number) => 32 + i * (464 / (values.length - 1))
  const y = (v: number) => 158 - (v * 130) / top
  const path = values.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join(' ')
  return (
    <figure className="chart-box">
      <svg
        viewBox="0 0 525 200"
        role="img"
        aria-label={'近七天出库 ' + values.join('、') + ' 件'}
        width="100%"
      >
        <defs>
          <linearGradient id="trendShade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity=".32" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[34, 75, 116, 158].map((v) => (
          <path key={v} d={`M20 ${v}H510`} stroke="var(--line)" />
        ))}
        <path d={path + ' V158 H32Z'} fill="url(#trendShade)" />
        <path d={`M20 ${y(average)}H510`} stroke="currentColor" strokeDasharray="4 5" opacity=".67" />
        <path d={path} stroke="currentColor" strokeWidth="2.7" strokeLinejoin="round" fill="none" />
        {values.map((v, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(v)} r="4.1" stroke="currentColor" strokeWidth="2" fill="var(--surface)" />
            <text x={x(i)} y={y(v) - 14} fill="var(--text)" textAnchor="middle" fontSize="14">
              {v}
            </text>
            <text x={x(i)} y="187" fontSize="12" textAnchor="middle" fill="var(--muted)">
              第 {i + 1} 天
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="r">
        <i className="dash-key" />
        <small>
          日均 {Number(average.toFixed(2))} 件 · 近 7 天合计 {total} 件
        </small>
      </figcaption>
    </figure>
  )
}
