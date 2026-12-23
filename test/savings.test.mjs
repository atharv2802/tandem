import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, invoke, people } from '../local/db.mjs'
const db = await createDb()
after(() => db.close())
const call = (...args) => invoke(db, ...args)
const ledger = (u = 0) => call(u, 'ledger')
const item = { amount: 500000, saved_on: '2026-12-21', kind: 'Saved', place: 'Bank' }
const save = (u, changes = {}) => call(u, 'save_saving', { item: { ...item, ...changes } })

test('both people see savings, only the saver changes them, strangers get nothing', async () => {
  await assert.rejects(call(-1, 'save_saving', { item }, 'anon'), /permission denied/)
  await assert.rejects(call(-1, 'save_goal', { item: {} }, 'anon'), /permission denied/)
  await assert.rejects(save(2), /membership/)
  await assert.rejects(call(2, 'save_goal', { item: { name: 'Trip', target: 1 } }), /membership/)
  await assert.rejects(call(2, 'delete_goal', { goal_id: people[0] }), /membership/)
  // Nobody can save in the other person's name.
  await save(0, { saver: people[1] })
  const [mine] = (await ledger(1)).savings
  assert.deepEqual([mine.saver, mine.amount, mine.notes], [people[0], 500000, ''])
  await assert.rejects(save(1, { id: mine.id, amount: 1 }), /Cannot edit/)
  await assert.rejects(call(1, 'delete_saving', { saving_id: mine.id }), /Cannot delete/)
  for (const bad of [
    { amount: 0 },
    { amount: -5 },
    { kind: 'Gift' },
    { place: ' ' },
    { saved_on: null },
  ])
    await assert.rejects(save(0, bad))
  await save(0, { id: mine.id, amount: 750000, kind: 'Taken out' })
  const { savings, entries } = await ledger()
  assert.deepEqual([savings.length, savings[0].amount, savings[0].kind], [1, 750000, 'Taken out'])
  assert.equal(entries.length, 0)
  await call(0, 'delete_saving', { saving_id: mine.id })
  assert.equal((await ledger()).savings.length, 0)
})

test('either person can change a goal, and its savings outlive it', async () => {
  await call(0, 'save_goal', { item: { name: ' Cabin ', target: 3000000 } })
  const [goal] = (await ledger(1)).goals
  assert.equal(goal.name, 'Cabin')
  await call(1, 'save_goal', { item: { ...goal, target: 4000000 } })
  await save(1, { goal: goal.id })
  assert.deepEqual((await ledger()).goals, [{ ...goal, target: 4000000 }])
  await call(0, 'delete_goal', { goal_id: goal.id })
  const { goals, savings } = await ledger()
  assert.deepEqual([goals.length, savings.length, savings[0].goal], [0, 1, null])
  await call(1, 'delete_saving', { saving_id: savings[0].id })
})

test('a payment moved to savings stops counting as spending, once, and is still recognised', async () => {
  const credential = await call(0, 'phone_token', { issue: true })
  const receipt = {
    success: true,
    amount: 5000,
    merchant: 'Index Fund',
    category: 'Shopping',
    bank: 'Bank of India',
    date: '2026-12-21',
    time: '09:14',
    transaction_reference: '000000000021',
    needs_review: false,
  }
  const submit = () => call(-1, 'record_expense', { credential, receipt }, 'service_role')
  assert.equal(await submit(), 'saved')
  const [payment] = (await ledger()).entries
  await assert.rejects(save(1, { entry: payment.id }), /Cannot move/)
  await save(0, { entry: payment.id, place: 'SIP' })
  await assert.rejects(save(0, { entry: payment.id }), /unique/)
  assert.equal(await submit(), 'duplicate')
  const after = await ledger()
  assert.deepEqual([after.entries.length, after.entries[0].kind], [1, 'Transfer'])
  assert.deepEqual([after.savings.length, after.savings[0].entry], [1, payment.id])
  await call(0, 'delete_entry', { entry_id: payment.id })
  assert.equal((await ledger()).savings[0].entry, null)
})
