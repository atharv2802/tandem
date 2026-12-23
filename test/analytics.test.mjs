import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize, net, groupPurchases, oddities } from '../src/analytics.ts'

function entry(date, amount, kind = 'Expense', merchant = 'Shop', category = 'Food') {
  return { paid_at: date + 'T12:30:00', amount, kind, merchant, category }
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

const bill = (date, amount, merchant = 'Power', category = 'Utilities') =>
  entry(date, amount, 'Expense', merchant, category)
const names = (entries, today) =>
  summarize(entries, today.slice(0, 7), today).bills.map((b) => b.name)

test('a bill repeats once a month, around the same day, for about the same amount', () => {
  const today = '2026-04-20'
  const past = [bill('2026-03-10', 200000), bill('2026-02-08', 160000)]
  const { bills } = summarize(past, '2026-04', today)
  assert.deepEqual(
    bills.map(({ name, amount, day, payments }) => [name, amount, day, payments.length]),
    [['Power', 180000, 10, 0]],
  )
  // One forgotten capture does not break the pattern, across a new year too.
  assert.deepEqual(names([bill('2026-03-10', 100), bill('2026-01-10', 100)], today), ['Power'])
  assert.deepEqual(names([bill('2025-12-31', 100), bill('2025-11-30', 100)], '2026-01-05'), [
    'Power',
  ])
  // Once is not a pattern, and neither is a bill that stopped.
  assert.deepEqual(names([bill('2026-03-10', 100)], today), [])
  assert.deepEqual(names([bill('2026-01-10', 100), bill('2025-12-10', 100)], today), [])
  // Different weeks, several visits a month, or a different amount are just shopping.
  assert.deepEqual(names([bill('2026-03-20', 100), bill('2026-02-08', 100)], today), [])
  const visits = [bill('2026-03-10', 100), bill('2026-03-11', 100), bill('2026-02-10', 100)]
  assert.deepEqual(names(visits, today), [])
  const food = (a, b) => [
    bill('2026-03-10', a, 'Cafe', 'Food'),
    bill('2026-02-10', b, 'Cafe', 'Food'),
  ]
  assert.deepEqual(names(food(200, 160), today), [])
  assert.deepEqual(names(food(200, 199), today), ['Cafe'])
})
test('the month-end estimate counts each bill once and keeps the everyday pace', () => {
  const past = [
    bill('2026-03-02', 300000, 'Home', 'Rent'),
    bill('2026-02-02', 300000, 'Home', 'Rent'),
  ]
  const daily = entry('2026-04-10', 10000)
  const estimate = (extra) =>
    summarize([...past, daily, ...extra], '2026-04', '2026-04-10').estimate
  assert.equal(estimate([]), 330000) // rent still to come
  assert.equal(estimate([bill('2026-04-02', 310000, 'Home', 'Rent')]), 340000) // rent paid
  assert.equal(summarize([daily], '2026-04', '2026-04-10').estimate, 30000)
})
test('a second look needs the same shop, day and amount, or a bill well above usual', () => {
  const today = '2026-04-10'
  const find = (entries) =>
    oddities(entries, summarize(entries, '2026-04', today).bills, today).map(
      (o) => o.times ?? o.usual,
    )
  const twice = (date, amount, category) => [
    entry(date, amount, 'Expense', 'Shop', category),
    entry(date, amount, 'Expense', 'Shop', category),
  ]
  assert.deepEqual(find(twice('2026-04-09', 50000)), [2])
  assert.deepEqual(find(twice('2026-03-30', 50000)), [2])
  assert.deepEqual(find([...twice('2026-04-09', 50000), entry('2026-04-09', 50000)]), [3])
  assert.deepEqual(find(twice('2026-03-20', 50000)), [])
  assert.deepEqual(find(twice('2026-04-09', 2000)), [])
  assert.deepEqual(find(twice('2026-04-09', 50000, 'Transport')), [])
  assert.deepEqual(find([entry('2026-04-08', 50000), entry('2026-04-09', 50000)]), [])
  const past = [bill('2026-03-05', 100000), bill('2026-02-05', 100000)]
  assert.deepEqual(find([...past, bill('2026-04-05', 150000)]), [100000])
  assert.deepEqual(find([...past, bill('2026-04-05', 120000)]), [])
})
