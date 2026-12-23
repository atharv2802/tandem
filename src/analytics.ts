import type { Entry, Saving } from './data'

const signedAmount = (e: Entry) =>
  e.kind === 'Transfer' ? 0 : e.kind === 'Refund' ? -e.amount : e.amount
export const net = (rows: Entry[]) => rows.reduce((sum, e) => sum + signedAmount(e), 0)

export const put = (rows: Saving[]) =>
  rows.reduce((sum, s) => sum + (s.kind === 'Taken out' ? -s.amount : s.amount), 0)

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
  // The month-end estimate: everyday spending at its pace so far, plus each bill once.
  const bills = monthlyBills(entries, month)
  const billed = net(bills.flatMap((b) => b.payments))
  const due = bills.filter((b) => !b.payments.length).reduce((sum, b) => sum + b.amount, 0)
  const estimate = ((current.total - billed) / current.days) * current.length + billed + due
  return { current, previous, baseline, trend, bills, estimate }
}

export interface Bill {
  name: string
  category: string
  amount: number // the usual amount
  day: number // usually paid by this day of the month
  payments: Entry[] // this month's
}
/* A bill was paid once a month, around the same day, in at least two of the last three months.
   Utilities and subscriptions may vary. Anything else must cost nearly the same each time. */
function monthlyBills(entries: Entry[], month: string): Bill[] {
  const months = [0, 1, 2, 3].map((n) => shiftMonth(month, -n))
  const recent = entries.filter(
    (e) => e.kind === 'Expense' && months.includes(e.paid_at.slice(0, 7)),
  )
  return groupPurchases(recent, 'merchant')
    .flatMap(({ name, items }) => {
      const payments = items.filter((e) => e.paid_at.startsWith(month))
      const past = items.filter((e) => !e.paid_at.startsWith(month))
      if (past.length < 2 || new Set(past.map((e) => e.paid_at.slice(0, 7))).size < past.length)
        return []
      const { category } = past[0]
      const days = past.map((e) => Number(e.paid_at.slice(8, 10)))
      const amounts = past.map((e) => e.amount)
      const day = Math.max(...days)
      const leeway = ['Utilities', 'Subscriptions'].includes(category) ? 2 : 1.1
      if (day - Math.min(...days) > 7 || Math.max(...amounts) > Math.min(...amounts) * leeway)
        return []
      return { name, category, amount: net(past) / past.length, day, payments }
    })
    .sort((a, b) => a.day - b.day)
}

export interface Oddity {
  entry: Entry
  times?: number // the same shop and amount, this many times in one day
  usual?: number // a bill well above its usual amount
}
/* Payments from the last two weeks that deserve a second look. */
export function oddities(entries: Entry[], bills: Bill[], today: string): Oddity[] {
  const since = new Date(Date.parse(today) - 14 * 86400000).toISOString().slice(0, 10)
  const recent = entries.filter((e) => e.kind === 'Expense' && e.paid_at >= since)
  const odd: Oddity[] = []
  for (const { items } of groupPurchases(recent, 'merchant')) {
    const same = new Map<string, Entry[]>()
    for (const e of items) {
      // A return trip often costs the same, and so does a second cup of tea.
      if (e.amount < 10000 || ['Transport', 'Parking'].includes(e.category)) continue
      const key = e.paid_at.slice(0, 10) + e.amount
      same.set(key, [...(same.get(key) ?? []), e])
    }
    for (const [entry, ...more] of same.values())
      if (more.length) odd.push({ entry, times: more.length + 1 })
  }
  for (const { amount: usual, payments } of bills)
    for (const entry of payments)
      if (entry.paid_at >= since && entry.amount > usual * 1.3 && entry.amount - usual >= 10000)
        odd.push({ entry, usual })
  return odd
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
