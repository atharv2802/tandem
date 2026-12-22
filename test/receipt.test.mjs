import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { handleReceipt } from '../supabase/functions/record-expense/receipt.ts'
import { createDb, invoke } from '../local/db.mjs'
const db = await createDb()
after(() => db.close())
const token = await invoke(db, 0, 'phone_token', { issue: true })
const receipt = {
  success: true,
  amount: 80,
  merchant: 'Parkplus',
  category: 'Parking',
  bank: 'Bank of India',
  date: '2026-12-21',
  time: '09:14',
  transaction_reference: '000000000009',
  needs_review: false,
}
const post = (body, credential = token) =>
  handleReceipt(
    new Request('http://test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential },
      body: JSON.stringify(body),
    }),
    (credential, receipt) =>
      invoke(db, -1, 'record_expense', { credential, receipt }, 'service_role'),
  )
test('receipt HTTP handler and database, using fictional shortcut payloads', async () => {
  assert.equal((await post(receipt, '')).status, 401)
  assert.equal((await post(receipt, '0'.repeat(64))).status, 401)
  assert.equal((await post({ ...receipt, amount: -80 })).status, 422)
  assert.deepEqual(await (await post(receipt)).json(), { status: 'saved' })
  assert.deepEqual(await (await post(receipt)).json(), { status: 'duplicate' })
  assert.deepEqual(
    await (
      await post({
        ...receipt,
        amount: 100,
        merchant: 'Q000000 ybl',
        category: 'Food',
        transaction_reference: '000000000010',
      })
    ).json(),
    { status: 'review' },
  )
  const { entries } = await invoke(db, 1, 'ledger')
  assert.equal(
    entries.reduce((n, e) => n + e.amount, 0),
    18000,
  )
})
