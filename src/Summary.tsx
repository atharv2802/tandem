import { useLayoutEffect, useState, type ReactNode } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  Eye,
  EyeOff,
  ReceiptText,
  Sparkles,
  X,
} from 'lucide-react'
import {
  AreaChart,
  Area,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { net, oddities, shiftMonth, summarize, groupPurchases } from './analytics'
import { localTime, monthTitle, type Capture, type Entry, type Member } from './data'
import { Avatar, MerchantIcon } from './shared'
import { LAND, still } from './Scene'
import MonthReceipt from './MonthReceipt'

export type Selection = Partial<
  Record<'merchant' | 'account' | 'category' | 'payer' | 'kind' | 'from' | 'to' | 'query', string>
>
const palette = [
  '#16806b',
  '#eea469',
  '#ae99df',
  '#68b3d6',
  '#e1c565',
  '#d683a3',
  '#7196b6',
  '#8dba76',
  '#c89078',
  '#9071b6',
  '#419da3',
  '#d19946',
  '#d26373',
  '#5496cc',
  '#8f9299',
]
const percent = (amount: number, total: number) => Math.round((100 * amount) / total)
const wholeRupees = (n: number) => Math.round(n / 100) * 100
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })
function heading(title: string, link: string, onClick: () => void) {
  return (
    <div className="pair">
      <h2>{title}</h2>
      <button className="link" onClick={onClick}>
        {link}
        <ArrowRight />
      </button>
    </div>
  )
}
export default function Summary({
  entries,
  captures,
  members,
  month,
  today,
  analytics,
  hidden,
  gain,
  landed,
  mask,
  fmt,
  list,
  details,
  sort,
  open,
}: {
  entries: Entry[]
  captures: Capture[]
  members: Member[]
  month: string
  today: string
  analytics: boolean
  hidden: boolean
  gain: number // how much of the total has only just arrived
  landed?: object // set once those payments start to fall
  mask: () => void
  fmt: (n: number) => string
  list: (rows: Entry[]) => ReactNode
  details: () => void
  sort: () => void // opens Review
  open: (selection?: Selection) => void
}) {
  // Hold new payments back from the total, then count them in as they land.
  const [counted, setCounted] = useState(0)
  useLayoutEffect(() => {
    setCounted(landed && still() ? 1 : 0)
    if (!landed || still()) return
    const began = performance.now() + LAND
    let frame = requestAnimationFrame(function step(now) {
      const time = Math.min(1, Math.max(0, now - began) / 700)
      setCounted(1 - (1 - time) ** 3)
      if (time < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [landed])
  const [receipt, setReceipt] = useState('') // the month being printed
  const [highlight, setHighlight] = useState('')
  const [dailyMode, setDaily] = useState(false)
  const [by, setBy] = useState<'category' | 'account'>('category')
  const daily = analytics && dailyMode
  const { current, previous, baseline, trend, bills, estimate } = summarize(entries, month, today)
  const { total, rows, purchases, days, length, average } = current
  const gross = net(purchases)
  const refunds = rows.some((e) => e.kind === 'Refund')
  const groups = groupPurchases(purchases, 'category')
  const hasPrior = previous.rows.some((e) => e.kind !== 'Transfer')
  const thisLabel = monthTitle(month).split(' ')[0]
  const priorLabel = monthTitle(previous.month).split(' ')[0]
  function compare(value: number, base: number) {
    if (hidden) return null
    if (base <= 0) return <span>No comparison available</span>
    const change = percent(value - base, base)
    return (
      <>
        <span className={change > 0 ? 'delta up' : 'delta'}>
          {change > 0 ? <ArrowUpRight /> : change < 0 ? <ArrowDownRight /> : null}
          {Math.abs(change)}%
        </span>
        <span>
          vs {priorLabel.slice(0, 3)} 1–{baseline.days}
        </span>
      </>
    )
  }
  const due = days < length ? bills.filter((b) => !b.payments.length) : []
  const [checked, setChecked] = useState<string[]>(() => JSON.parse(localStorage.checked ?? '[]'))
  const odd = today.startsWith(month)
    ? oddities(entries, bills, today).filter((o) => !checked.includes(o.entry.id))
    : []
  function accept(id: string) {
    const next = [id, ...checked].slice(0, 100)
    localStorage.checked = JSON.stringify(next)
    setChecked(next)
  }
  const dayName = (day: number, of = month) => `${day} ${monthTitle(of).slice(0, 3)}`
  /* Bills still to come, payments worth a second look, and where the month is heading. */
  function ahead() {
    // The first few days say too little about the rest of the month.
    const heading = days >= 5 && days < length && estimate > 0
    if (!heading && !due.length && !odd.length) return null
    return (
      <section className="panel ahead">
        <h2>Looking ahead</h2>
        {odd.map(({ entry: e, times, usual }) => {
          const day = e.paid_at.slice(0, 10)
          return (
            <div className="odd" key={e.id}>
              <button
                className="row"
                onClick={() =>
                  open({
                    merchant: e.merchant,
                    from: times ? day : shiftMonth(month, -3) + '-01',
                    to: times ? day : today,
                  })
                }
              >
                <MerchantIcon {...e} />
                <span className="label">
                  <span>
                    {times
                      ? `${e.merchant}, paid ${times === 2 ? 'twice' : times + ' times'}?`
                      : `${e.merchant} is higher`}
                  </span>
                  <small>
                    {times
                      ? `${times} payments of ${fmt(e.amount)} on ${dayName(Number(day.slice(8)), day.slice(0, 7))}`
                      : `${fmt(e.amount)}, usually about ${fmt(wholeRupees(usual!))}`}
                  </small>
                </span>
              </button>
              <button className="link" onClick={() => accept(e.id)}>
                <X />
                It’s fine
              </button>
            </div>
          )
        })}
        {due.map((b) => (
          <button
            className="row"
            key={b.name}
            onClick={() =>
              open({ merchant: b.name, from: shiftMonth(month, -3) + '-01', to: today })
            }
          >
            <MerchantIcon merchant={b.name} category={b.category} />
            <span className="label">
              <span>{b.name}</span>
              <small>
                Usually by {dayName(Math.min(b.day, length))}
                {b.day < days && <span className="reviewReason">Not seen yet</span>}
              </small>
            </span>
            <span className="money">~{fmt(wholeRupees(b.amount))}</span>
          </button>
        ))}
        {heading && (
          <div className="insight">
            <Sparkles size={18} />
            <span>
              Heading for about <b>{fmt(wholeRupees(estimate))}</b> by {dayName(length)}, from your
              pace so far{due.length > 0 && ' and the bills still to come'}.
            </span>
          </div>
        )}
      </section>
    )
  }
  function dayFilter(day: number) {
    if (!Number.isInteger(day) || day < 1 || day > days) return
    const date = month + '-' + String(day).padStart(2, '0')
    open({ from: date, to: date })
  }
  function chart() {
    return (
      <section className="panel chartPanel">
        <div>
          {analytics ? (
            <div className="pair">
              <h2>Spending trend</h2>
              <div className="segments">
                {['Cumulative', 'Daily'].map((label, i) => (
                  <button
                    key={label}
                    aria-pressed={daily === !!i}
                    className={daily === !!i ? 'on' : ''}
                    onClick={() => setDaily(!!i)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            heading('Spending trend', 'Analytics', details)
          )}
          <div className="legend">
            <span>
              <i className="key" />
              {thisLabel}
            </span>
            {hasPrior && (
              <span>
                <i className="key before" />
                {priorLabel}
              </span>
            )}
          </div>
        </div>
        <div className="graph">
          {!hasPrior && !purchases.length && !refunds ? (
            <p className="empty">Add an expense to see your spending trend.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={trend}
                throttledEvents={[]}
                margin={{ top: 12, right: 12, left: hidden ? 12 : 0, bottom: 0 }}
                onClick={(state) => {
                  if (state.activeLabel != null) dayFilter(Number(state.activeLabel))
                }}
              >
                <defs>
                  <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor="#31a67c" stopOpacity=".23" />
                    <stop offset="1" stopColor="#31a67c" stopOpacity=".015" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--edge)" strokeDasharray="3 4" />
                <XAxis
                  dataKey="day"
                  ticks={[1, 5, 10, 15, 20, 25, 30]}
                  tickFormatter={(d) => (d === 1 ? thisLabel.slice(0, 3) + ' 1' : d)}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--dim)', fontSize: 11 }}
                  height={24}
                  tickMargin={9}
                />
                <YAxis
                  hide={hidden}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--dim)', fontSize: 11 }}
                  width={49}
                  tickFormatter={(n) => '₹' + compact.format(n / 100)}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--dim)', strokeDasharray: '3 4' }}
                  content={({ active, label }) => {
                    const item = trend[Number(label) - 1]
                    if (!active || !item) return null
                    const a = daily ? item.daily : item.total,
                      b = daily ? item.before : item.previous
                    return (
                      <div className="tip">
                        {a != null && (
                          <div>
                            {thisLabel.slice(0, 3)} {label} · {fmt(a)}
                          </div>
                        )}
                        {hasPrior && b != null && (
                          <div>
                            {priorLabel.slice(0, 3)} {label} · {fmt(b)}
                          </div>
                        )}
                      </div>
                    )
                  }}
                />
                {hasPrior && (
                  <Area
                    type="monotone"
                    dataKey={daily ? 'before' : 'previous'}
                    isAnimationActive={false}
                    stroke="#a9b6af"
                    strokeWidth={2}
                    strokeDasharray="4 5"
                    fill="none"
                  />
                )}
                <Area
                  type="monotone"
                  dataKey={daily ? 'daily' : 'total'}
                  isAnimationActive={false}
                  stroke="var(--green)"
                  strokeWidth={2.8}
                  fill="url(#wash)"
                  dot={({ cx, cy, index }) =>
                    index === days - 1 ? (
                      <g key={index}>
                        <circle className="endPoint" cx={cx} cy={cy} r={9} fill="#4caa8435" />
                        <circle
                          cx={cx}
                          cy={cy}
                          r={5}
                          fill="var(--green)"
                          stroke="var(--paper)"
                          strokeWidth={2}
                        />
                      </g>
                    ) : (
                      <g key={index} />
                    )
                  }
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>
    )
  }
  const paid = (items: Entry[], m: Member) => net(items.filter((e) => e.payer === m.id))
  const empty = <p className="empty">No purchases recorded this month.</p>
  const note = refunds && (
    <p className="muted note">
      Totals and trends include refunds. Category, account and merchant breakdowns show purchases
      before refunds.
    </p>
  )
  if (!analytics) {
    const amounts = members.map((m) => paid(rows, m))
    const split = amounts.every((n) => n >= 0) && total > 0
    const selected = groups.find((g) => g.name === highlight)
    function showCategory(category: string) {
      setHighlight('')
      open({ category, kind: 'Expense' })
    }
    let offset = 0
    return (
      <>
        <section className="wallet">
          <div className="flex kicker">
            Household spending
            <button aria-label={hidden ? 'Show amounts' : 'Hide amounts'} onClick={mask}>
              {hidden ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <h2 className={total >= 10000000 || total <= -10000000 ? 'sum large' : 'sum'}>
            {fmt(total - (counted ? Math.round((gain * (1 - counted)) / 100) * 100 : gain))}
          </h2>
          <div className="compare flex">
            {compare(total, baseline.total)}
            {purchases.length > 0 && (
              <button onClick={() => setReceipt(month)}>
                <ReceiptText />
                Receipt
              </button>
            )}
          </div>
          <div className="split">
            {split && (
              <div className="splitbar">
                {amounts.map((amount, i) => (
                  <i key={i} style={{ flex: amount }} />
                ))}
              </div>
            )}
            <div className="pair">
              {members.map((m, i) => (
                <button className="who" key={m.id} onClick={() => open({ payer: m.id })}>
                  <Avatar member={m} alt={i > 0} />
                  <div>
                    <b>
                      {m.name}{' '}
                      {split && (
                        <span>
                          ·{' '}
                          {i === 1 && amounts.length === 2
                            ? 100 - percent(amounts[0], total)
                            : percent(amounts[i], total)}
                          %
                        </span>
                      )}
                    </b>
                    <strong>{fmt(amounts[i])}</strong>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
        {today.startsWith(month) && days <= 7 && previous.purchases.length > 0 && (
          <section className="panel ready">
            <button className="row" onClick={() => setReceipt(previous.month)}>
              <span className="logo">
                <ReceiptText />
              </span>
              <span className="label">
                <span>Your {priorLabel} receipt is ready</span>
                <small>Tap to print it</small>
              </span>
              <ArrowRight />
            </button>
          </section>
        )}
        {ahead()}
        <div className="grid low">
          <section className="panel">
            {heading('Recent transactions', 'View all', () => open())}
            {list(rows.slice(0, 6))}
          </section>
          <section className="panel">
            {heading('By category', 'Details', details)}
            {!groups.length ? (
              empty
            ) : (
              <>
                <div
                  className="mix"
                  onMouseLeave={() => setHighlight('')}
                  onBlur={() => setHighlight('')}
                >
                  <div className="donut">
                    <svg viewBox="0 0 120 120" aria-hidden>
                      {groups.map(({ name, total }, i) => {
                        const start = offset,
                          span = (total / gross) * 100
                        offset += span
                        return (
                          <circle
                            key={name}
                            cx="60"
                            cy="60"
                            r="50"
                            pathLength="100"
                            stroke={palette[i % palette.length]}
                            strokeWidth={selected?.name === name ? 19 : 15}
                            opacity={!selected || selected.name === name ? 1 : 0.35}
                            onMouseEnter={() => setHighlight(name)}
                            onClick={() => showCategory(name)}
                            strokeDasharray={Math.max(0.1, span - 0.65) + ' 100'}
                            strokeDashoffset={-start}
                            fill="none"
                          />
                        )
                      })}
                    </svg>
                    <div>
                      <b>{selected ? percent(selected.total, gross) + '%' : purchases.length}</b>
                      <small>
                        {selected?.name ?? (purchases.length === 1 ? 'payment' : 'payments')}
                      </small>
                    </div>
                  </div>
                  <div className="list">
                    {groups.map(({ name, total }, i) => (
                      <button
                        key={name}
                        className={selected?.name === name ? 'item highlighted' : 'item'}
                        onMouseEnter={() => setHighlight(name)}
                        onFocus={() => setHighlight(name)}
                        onClick={() => showCategory(name)}
                      >
                        <i className="dot" style={{ background: palette[i % palette.length] }} />
                        {name}
                        <b>{fmt(total)}</b>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="insight">
                  <Sparkles size={18} />
                  <span>
                    <b>{groups[0].name}</b> accounts for {percent(groups[0].total, gross)}% of your
                    purchases this month.
                  </span>
                </div>
              </>
            )}
          </section>
        </div>
        {chart()}
        {note}
        {receipt && (
          <MonthReceipt
            entries={entries}
            month={receipt}
            today={today}
            hidden={hidden}
            fmt={fmt}
            unread={
              captures.filter((c) => localTime(new Date(c.created_at)).startsWith(receipt)).length
            }
            sort={sort}
            close={() => setReceipt('')}
          />
        )}
      </>
    )
  }
  const merchants = groupPurchases(purchases, 'merchant').slice(0, 5)
  const bars = by === 'category' ? groups : groupPurchases(purchases, 'account')
  const max = Math.max(...current.daily.map(Math.abs))
  function metric(label: string, value: string, detail: ReactNode) {
    return (
      <section className="panel">
        <p>{label}</p>
        <div className="big">{value}</div>
        <small>{detail}</small>
      </section>
    )
  }
  return (
    <>
      <div className="metrics">
        {metric('Total spent', fmt(total), compare(total, baseline.total))}
        {metric('Daily average', fmt(wholeRupees(average)), compare(average, baseline.average))}
        {metric(
          'Payments',
          String(purchases.length),
          compare(purchases.length, baseline.purchases.length),
        )}
        {days < length
          ? metric(
              'Month-end estimate',
              fmt(wholeRupees(estimate)),
              due.length
                ? `Daily pace plus ${due.length} ${due.length === 1 ? 'bill' : 'bills'} to come`
                : 'At this daily pace',
            )
          : metric(
              'Average payment',
              purchases.length ? fmt(wholeRupees(gross / purchases.length)) : '—',
              'Before refunds',
            )}
      </div>
      <div className="grid analysis">
        {chart()}
        <section className="panel">
          <div className="pair">
            <h2>Who paid</h2>
            <select
              className="dimension"
              aria-label="Group payments by"
              value={by}
              onChange={(e) => setBy(e.target.value === 'account' ? 'account' : 'category')}
            >
              <option value="category">By category</option>
              <option value="account">By account</option>
            </select>
          </div>
          <div className="legend">
            {members.map((m, i) => (
              <span key={m.id}>
                <i className="dot" style={{ background: i ? '#b49bde' : '#22916f' }} />
                {m.name} · {fmt(paid(purchases, m))}
              </span>
            ))}
          </div>
          <div className="bars">
            {bars.length
              ? bars.map(({ name, items, total }) => (
                  <button
                    className="bar"
                    key={name}
                    onClick={() => open({ [by]: name || '__missing', kind: 'Expense' })}
                  >
                    <div className="barlabel">
                      <span>{name || 'Unassigned'}</span>
                      <b>{fmt(total)}</b>
                    </div>
                    <div className="stack" style={{ width: (100 * total) / bars[0].total + '%' }}>
                      {members.map((m) => {
                        const amount = paid(items, m)
                        return (
                          <i
                            key={m.id}
                            title={m.name + ' · ' + fmt(amount)}
                            style={{ flex: amount }}
                          />
                        )
                      })}
                    </div>
                  </button>
                ))
              : empty}
          </div>
        </section>
      </div>
      <div className="grid">
        <section className="panel">
          <h2>Spending calendar</h2>
          <div className="heat">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length }, (_, i) => {
              const amount = current.daily[i],
                ratio = amount ? Math.abs(amount) / max : 0
              const tint = amount < 0 ? '#995236' : '#12795b'
              return (
                <button
                  key={i}
                  disabled={i >= days}
                  title={i < days ? fmt(amount) : undefined}
                  aria-label={thisLabel + ' ' + (i + 1)}
                  style={{
                    gridColumn: i === 0 ? current.offset + 1 : undefined,
                    background: amount
                      ? 'color-mix(in srgb, ' + tint + ' ' + (15 + 85 * ratio) + '%, var(--soft))'
                      : 'var(--soft)',
                    color: amount ? (ratio > 0.45 ? 'white' : 'var(--ink)') : undefined,
                  }}
                  onClick={() => dayFilter(i + 1)}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <small>
            Stronger greens mean more spent.{refunds && ' Brown marks net refunds.'} Select a day to
            see transactions.
          </small>
        </section>
        <section className="panel">
          {heading('Frequent merchants', 'All payments', () => open({ kind: 'Expense' }))}
          {merchants.length
            ? merchants.map(({ name, items, total }) => (
                <button
                  key={name}
                  className="row"
                  onClick={() => open({ merchant: name, kind: 'Expense' })}
                >
                  <MerchantIcon {...items[0]} />
                  <span className="label">
                    <span>{name}</span>
                    <small>
                      {items.length} {items.length === 1 ? 'payment' : 'payments'} ·{' '}
                      {fmt(Math.round(total / items.length))} average
                    </small>
                  </span>
                  <b>{fmt(total)}</b>
                </button>
              ))
            : empty}
        </section>
      </div>
      {note}
    </>
  )
}
