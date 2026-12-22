import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, net, groupPurchases } from '../src/analytics.ts'

function entry(date, amount, kind = 'Expense', merchant = 'Shop') {
  return { paid_at: date + 'T12:30:00', amount, kind, merchant }
}

test('month-to-date includes refunds, excludes transfers and compares matching dates', () => {
  const entries = [
    entry('2026-01-01', 12345),
    entry('2026-01-02', 1000, 'Refund'),
    entry('2026-01-02', 30000, 'Transfer'),
    entry('2025-12-01', 3000),
    entry('2025-12-03', 5000),
  ]
  const { current, baseline, previous, trend } = summarize(entries, '2026-01', '2026-01-02')
  assert.equal(current.total, 11345)
  assert.equal(current.average, 5672.5)
  assert.equal(net(current.purchases), 12345)
  assert.equal(current.purchases.length, 1)
  assert.equal(baseline.total, 3000)
  assert.equal(previous.total, 8000)
  assert.equal(trend[1].daily, -1000)
  assert.equal(trend[1].total, 11345)
  assert.equal(trend[2].total, undefined)
  assert.equal(trend[2].previous, 8000)
})
test('shorter months and completed months use their actual day counts', () => {
  const entries = [entry('2024-01-31', 999), entry('2024-02-29', 550)]
  const march = summarize(entries, '2024-03', '2024-03-31')
  assert.equal(march.baseline.days, 29)
  assert.equal(march.baseline.total, 550)
  assert.equal(march.trend[29].previous, undefined)
  const feb = summarize(entries, '2024-02', '2024-03-01')
  assert.equal(feb.current.days, 29)
  assert.equal(feb.current.offset, 3)
  assert.equal(feb.baseline.days, 31)
  assert.equal(feb.baseline.total, 999)
  assert.equal(feb.trend[28].total, 550)
  assert.equal(feb.trend[29].total, undefined)
})
test('frequent merchants sort by visits then amount and retain exact names', () => {
  const rows = [
    entry('2026-01-01', 50),
    entry('2026-01-02', 10),
    entry('2026-01-02', 200, 'Expense', 'Shop B'),
    entry('2026-01-03', 300, 'Expense', 'Cafe'),
  ]
  assert.deepEqual(
    groupPurchases(rows, 'merchant').map((g) => [g.name, g.total]),
    [
      ['Shop', 60],
      ['Cafe', 300],
      ['Shop B', 200],
    ],
  )
})
