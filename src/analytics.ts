import type { Entry } from './data'

const signedAmount = (e: Entry) =>
  e.kind === 'Transfer' ? 0 : e.kind === 'Refund' ? -e.amount : e.amount
export const net = (rows: Entry[]) => rows.reduce((sum, e) => sum + signedAmount(e), 0)

export function shiftMonth(month: string, step: number) {
  const date = new Date(month + '-01T00:00Z')
  date.setUTCMonth(date.getUTCMonth() + step)
  return date.toISOString().slice(0, 7)
}

function period(entries: Entry[], month: string, cutoff?: number) {
  const first = new Date(month + '-01T00:00Z')
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const days = Math.min(cutoff ?? length, length)
  const rows = entries.filter(
    (e) => e.paid_at.startsWith(month) && Number(e.paid_at.slice(8, 10)) <= days,
  )
  const purchases = rows.filter((e) => e.kind === 'Expense')
  const daily = Array<number>(days).fill(0)
  for (const e of rows) daily[Number(e.paid_at.slice(8, 10)) - 1] += signedAmount(e)
  const total = net(rows)
  return {
    month,
    length,
    days,
    rows,
    purchases,
    daily,
    total,
    average: total / days,
    offset: (first.getUTCDay() + 6) % 7,
  }
}

export function summarize(entries: Entry[], month: string, today: string) {
  const cutoff = today.startsWith(month) ? Number(today.slice(8, 10)) : undefined
  const current = period(entries, month, cutoff)
  const previous = period(entries, shiftMonth(month, -1))
  const baseline =
    cutoff && cutoff < previous.days ? period(previous.rows, previous.month, cutoff) : previous
  let sum = 0,
    prior = 0
  const trend = Array.from({ length: Math.max(current.length, previous.length) }, (_, i) => {
    const daily = current.daily[i],
      before = previous.daily[i]
    return {
      day: i + 1,
      daily,
      before,
      total: i < current.days ? (sum += daily) : undefined,
      previous: i < previous.days ? (prior += before) : undefined,
    }
  })
  return { current, previous, baseline, trend }
}

export function groupPurchases(rows: Entry[], field: 'category' | 'merchant' | 'account') {
  const grouped = new Map<string, Entry[]>()
  for (const row of rows) {
    const key = row[field]
    const group = grouped.get(key)
    if (group) group.push(row)
    else grouped.set(key, [row])
  }
  return Array.from(grouped, ([name, items]) => ({ name, items, total: net(items) })).sort(
    (a, b) => (field === 'merchant' ? b.items.length - a.items.length : 0) || b.total - a.total,
  )
}
