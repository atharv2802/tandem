import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { BarChart, Bar, ResponsiveContainer, Tooltip, XAxis, Cell } from 'recharts'
import { net, money, type Entry, type Member } from './data'
import { Avatar } from './shared'
const colors = [
  '#168366',
  '#dec060',
  '#ee906b',
  '#829ad4',
  '#b8a7d8',
  '#67bcb7',
  '#91ac77',
  '#cd95a6',
]
export default function Summary({
  rows,
  month,
  members,
  payer,
  open,
}: {
  rows: Entry[]
  month: string
  members: Member[]
  payer: string
  open: (by: string, c: string) => void
}) {
  const [by, setBy] = useState('category')
  const spend = rows.filter((e) => e.kind === 'Expense')
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()
  const daily = Array.from({ length: days }, (_, i) => ({ day: i + 1, value: 0 }))
  const totals = new Map<string, number>()
  for (const e of spend) {
    daily[Number(e.paid_at.slice(8, 10)) - 1].value += e.amount
    const key = by === 'merchant' ? e.merchant : by === 'account' ? e.account : e.category
    totals.set(key, (totals.get(key) ?? 0) + e.amount)
  }
  const visits = new Map<string, number>()
  if (by === 'merchant')
    for (const e of spend) visits.set(e.merchant, (visits.get(e.merchant) ?? 0) + 1)
  const sorted = [...totals].sort(
    (a, b) => (visits.get(b[0]) ?? 0) - (visits.get(a[0]) ?? 0) || b[1] - a[1],
  )
  const groups = sorted.slice(0, 5)
  if (sorted.length > 5) groups.push(['Other', sorted.slice(5).reduce((sum, t) => sum + t[1], 0)])
  const total = net(spend)
  let angle = 0
  const fill = groups
    .map(([, n], i) => {
      const start = angle
      angle += (360 * n) / total
      return colors[i] + ' ' + start + 'deg ' + angle + 'deg'
    })
    .join(',')
  const max = Math.max(...daily.map((d) => d.value))
  return (
    <div className="summary">
      <section className="hero">
        <svg className="curves" viewBox="0 0 360 225" preserveAspectRatio="none" aria-hidden>
          {Array.from({ length: 29 }, (_, i) => (
            <path
              key={i}
              d={`M ${30 + i * 6} -25 C ${230 + i * 6} 50 ${70 + i * 8} 195 400 ${85 + i * 5}`}
              fill="none"
              stroke="currentColor"
              strokeWidth=".9"
            />
          ))}
        </svg>
        <p>{payer ? 'Personal' : 'Household'} spending</p>
        <h2>{money(net(rows))}</h2>
        <div className="share">
          {members
            .filter((m) => !payer || m.id === payer)
            .map((m) => (
              <div key={m.id}>
                <Avatar member={m} alt={m !== members[0]} />
                {m.name} <strong>{money(net(rows.filter((e) => e.payer === m.id)))}</strong>
              </div>
            ))}
        </div>
        <div className="trend">
          <div>Daily expenses</div>
          <ResponsiveContainer width="100%" height={108} minWidth={0}>
            <BarChart data={daily} margin={{ left: 0, right: 0, top: 5, bottom: 0 }}>
              <XAxis
                dataKey="day"
                ticks={[1, 5, 10, 15, 20, 25, days]}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: '#b5d1c7' }}
                interval={0}
                height={22}
              />
              <Tooltip
                cursor={{ fill: '#ffffff12' }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <div className="tip">
                      Day {payload[0].payload.day} · {money(Number(payload[0].value))}
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="value" isAnimationActive={false} radius={[4, 4, 3, 3]} minPointSize={3}>
                {daily.map((d) => (
                  <Cell
                    key={d.day}
                    fill={!d.value ? '#609184' : d.value === max ? '#dafa8a' : '#94d3b6'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="panel breakdown">
        <div className="sectionHead">
          <h2>
            <select
              className="dimension"
              aria-label="Group expenses by"
              value={by}
              onChange={(e) => setBy(e.target.value)}
            >
              <option value="category">By category</option>
              <option value="account">By account</option>
              <option value="merchant">Top merchants</option>
            </select>
          </h2>
          <button aria-label="Browse expenses" onClick={() => open(by, '')}>
            <ArrowRight />
          </button>
        </div>
        {total ? (
          <div className="breakBody">
            <div className="donut" style={{ background: 'conic-gradient(' + fill + ')' }}>
              <div>
                <strong>{spend.length}</strong>expenses
              </div>
            </div>
            <div className="legend">
              {groups.map(([key, value], i) => (
                <button key={i} onClick={() => open(by, i === 5 ? '' : key || '__missing')}>
                  <i style={{ background: colors[i] }} />
                  <span>
                    {key || 'Unassigned'}
                    {visits.has(key) ? ' · ' + visits.get(key) : ''}
                  </span>
                  <strong>{money(value)}</strong>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="blank">Add a purchase to see the breakdown.</div>
        )}
        {net(rows) !== total && <small>Before refunds · {money(total)}</small>}
      </section>
    </div>
  )
}
