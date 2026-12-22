import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, invoke, people } from '../local/db.mjs'
const db = await createDb()
after(() => db.close())
const call = (...args) => invoke(db, ...args)
const ledger = (u = 0) => call(u, 'ledger')
const token = (u) => call(u, 'phone_token', { issue: true })
const sample = {
  success: true,
  amount: 80.55,
  merchant: 'Test',
  category: 'Fuel',
  bank: 'Bank of India',
  date: '2026-12-21',
  time: '09:14',
  transaction_reference: '000000000001',
  needs_review: false,
}
const submit = (credential, changes = {}) =>
  call(-1, 'record_expense', { credential, receipt: { ...sample, ...changes } }, 'service_role')
test('household-only data and restricted upload', async () => {
  await assert.rejects(call(-1, 'ledger', {}, 'anon'), /permission denied/)
  await assert.rejects(ledger(2), /membership/)
  await assert.rejects(
    call(0, 'record_expense', { receipt: sample, credential: 'test' }),
    /permission denied/,
  )
  assert.equal(await submit('bad'), 'unauthorized')
  assert.equal((await ledger()).entries.length, 0)
})
test('validate successful outgoing dictionary and reject bad values', async () => {
  const key = await token(0)
  for (const bad of [
    { amount: 0 },
    { amount: -1 },
    { amount: 1.001 },
    { date: '2026-02-30' },
    { time: '25:19' },
    { payer: people[1] },
    { transaction_reference: null },
    { transaction_reference: 123456789012 },
  ])
    assert.equal(await submit(key, bad), 'invalid')
  assert.equal(await submit(key, { success: false }), 'skipped')
  assert.equal((await ledger()).entries.length, 0)
})
test('two phone identities, three accounts, reference uniqueness and owner edits', async () => {
  const a = await token(0),
    b = await token(1)
  assert.deepEqual(await Promise.all([submit(a), submit(a)]), ['saved', 'duplicate'])
  for (const [i, label] of ['Primary', 'Secondary'].entries())
    assert.equal(
      await submit(b, { account_label: label, transaction_reference: '00000000000' + (i + 2) }),
      'saved',
    )
  const { entries } = await ledger()
  assert.deepEqual((await ledger(1)).entries, entries)
  assert.equal(entries.length, 3)
  assert.deepEqual(entries.map((e) => e.account).sort(), ['Bank of India', 'Primary', 'Secondary'])
  const entry = entries.find((e) => e.payer === people[0])
  assert.equal(entry.amount, 8055)
  const update = { item: { ...entry, merchant: 'Park', category: 'Parking' }, remember: true }
  await assert.rejects(call(1, 'save_entry', update), /Cannot edit/)
  await assert.rejects(call(1, 'delete_entry', { entry_id: entry.id }), /Cannot delete/)
  await call(0, 'save_entry', update)
  assert.equal(await submit(a), 'duplicate')
  assert.equal((await ledger()).entries.find((e) => e.id === entry.id).category, 'Parking')
  assert.equal(
    await submit(b, { transaction_reference: '000000000004', account_label: 'Primary' }),
    'saved',
  )
  assert.equal(
    (await ledger(1)).entries.find((e) => e.reference === '000000000004').merchant,
    'Park',
  )
  await call(0, 'forget_merchant', { original_label: 'test' })
  assert.equal((await ledger()).rules.length, 0)
  assert.equal(await submit(b, { transaction_reference: '000000000005' }), 'review')
  await call(1, 'phone_token', { issue: false })
  assert.equal(await submit(b), 'unauthorized')
})
test('manual transactions and account changes', async () => {
  await call(0, 'save_profile', { display_name: 'A', labels: ['Other bank'] })
  const item = {
    amount: 100,
    merchant: 'Manual',
    kind: 'Expense',
    category: 'Food',
    paid_at: '2026-12-20T12:00',
    account: 'Cash',
  }
  await call(0, 'save_entry', { item, remember: false })
  const entry = (await ledger()).entries.find((e) => !e.captured)
  assert.equal(entry.amount, 100)
  await call(0, 'delete_entry', { entry_id: entry.id })
  assert.ok(!(await ledger()).entries.some((e) => e.id === entry.id))
})
test('conflicting receipts preserve the original amount and payer, and request a review', async () => {
  const key = await token(0)
  const original = { transaction_reference: '001000000042', account_label: 'Other bank' }
  assert.equal(await submit(key, original), 'saved')
  assert.equal(await submit(key, { ...original, amount: 90 }), 'duplicate')
  const e = (await ledger()).entries.find((e) => e.reference === original.transaction_reference)
  assert.equal(e.amount, 8055)
  assert.equal(e.payer, people[0])
  assert.match(e.review, /duplicate/)
})
