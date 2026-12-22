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
const post = (body, credential = token, classify = async () => undefined) =>
  handleReceipt(
    new Request('http://test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential },
      body: JSON.stringify(body),
    }),
    async (credential, receipt, try_ai) =>
      try_ai === undefined
        ? {
            status: await invoke(db, -1, 'record_expense', { credential, receipt }, 'service_role'),
          }
        : invoke(db, -1, 'record_upi', { credential, receipt, try_ai }, 'service_role'),
    classify,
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

import { upiFilter } from '../supabase/functions/record-expense/format.ts'
import { parseUPI } from '../supabase/functions/record-expense/upi.ts'
import { onRequestPost } from '../functions/api/category.ts'

const screen = `3:18
94
+ Paid Successfully

Share Help
Amount
·80
Rupees Eighty Only
UPIlntent
a Fuel Edit
Split this Payment
To
Parkplus
UPI ID: example@axisbank
From
Example Sender
UPI ID: sender@ptyes
Bank Of India - 9876
Paid at 09:14 AM, 21 Dec 2026
UPI Ref No: 000000000101 Copy
AB
Payment Details`
function upi(input) {
  const matches = input.match(new RegExp(upiFilter.slice('(?im)'.length), 'gimu'))
  return { receipt_text: matches?.join('\n') ?? '' }
}
test('UPI keeps the printed time and strips both UPI addresses and the sender', async () => {
  const request = upi(screen)
  assert.doesNotMatch(request.receipt_text, /9876|@|Sender|3:18/)
  const calls = []
  const classify = async (name) => {
    calls.push(name)
    return 'Food'
  }
  const result = await (await post(request, token, classify)).json()
  assert.equal(result.status, 'saved')
  assert.match(result.message, /₹80 · Parkplus · Parking · Bank of India/)
  assert.equal((await (await post(request, token, classify)).json()).status, 'duplicate')
  const food = screen
    .replace('·80', '·100')
    .replace('Eighty', 'One Hundred')
    .replace('a Fuel Edit', '* Food\n\nEdit')
    .replace('Parkplus', 'Q00000000 ybl')
    .replace('09:14 AM', '01:32 PM')
    .replace('101 Copy', '102 Copy')
  const review = await (await post(upi(food), token, classify)).json()
  assert.equal(review.status, 'review')
  assert.match(review.message, /₹100 · Q00000000 ybl · Food/)
  assert.deepEqual(calls, [])
  const { entries } = await invoke(db, 0, 'ledger')
  const park = entries.find((e) => e.reference === '000000000101')
  assert.equal(park.amount, 8000)
  assert.equal(park.paid_at, '2026-12-21T09:14:00')
  assert.equal(entries.find((e) => e.reference === '000000000102').paid_at, '2026-12-21T13:32:00')
})
test('rejects unverifiable amounts, statuses, references, dates, raw OCR and extra fields', async () => {
  const before = (await invoke(db, 0, 'ledger')).entries.length
  for (const body of [
    ...['Pending', 'Payment Failed', 'Received Successfully'].map((s) =>
      upi(screen.replace('Paid Successfully', s)),
    ),
    ...[
      ['Eighty', 'Eight'],
      ['·80', '·800'],
      ['·80', '-80'],
      ['·80', '8,0'],
      ['Eighty Only', ''],
      ['21 Dec', '31 Feb'],
      ['09:14', '13:55'],
      ['101 Copy', '10 Copy'],
      ['·80', '·80\nAmount\n·900'],
    ].map(([a, b]) => upi(screen.replace(a, b))),
    { receipt_text: screen },
    { ...upi(screen), payer: 'fake' },
    { ...upi(screen), account_label: '9876' },
    { ...upi(screen), app: 'BHIM' },
  ])
    assert.equal((await post(body)).status, 422, JSON.stringify(body))
  assert.equal((await invoke(db, 0, 'ledger')).entries.length, before)
})
test('commas, paise, noon and midnight', () => {
  for (const [period, expected] of [
    ['AM', '00:14'],
    ['PM', '12:14'],
  ]) {
    const input = screen
      .replace('09:14 AM', '12:14 ' + period)
      .replace('·80', '₹1,280.50')
      .replace('Eighty', 'One Thousand Two Hundred and Eighty and Fifty Paise')
    const { receipt } = parseUPI(upi(input).receipt_text)
    assert.equal(receipt.time, expected)
    assert.equal(receipt.amount, 1280.5)
  }
})
test('auth, duplicates and shared rules precede AI, and saved corrections win', async () => {
  const requests = []
  const ai = async (...args) => {
    requests.push(args)
    return 'Food'
  }
  const input = screen
    .replace('Parkplus', 'Example Diner')
    .replace('a Fuel Edit', '* Food')
    .replace('101 Copy', '103 Copy')
  await assert.rejects(
    invoke(db, 0, 'record_upi', { credential: token, receipt: {}, try_ai: true }),
    /permission denied/,
  )
  assert.equal((await post(upi(input), '0'.repeat(64), ai)).status, 401)
  assert.deepEqual(requests, [])
  assert.equal((await (await post(upi(input), token, ai)).json()).status, 'saved')
  assert.equal((await (await post(upi(input), token, ai)).json()).status, 'duplicate')
  const item = (await invoke(db, 0, 'ledger')).entries.find((e) => e.reference === '000000000103')
  await invoke(db, 0, 'save_entry', {
    item: { ...item, merchant: 'New name', category: 'Groceries' },
    remember: true,
  })
  const result = await (await post(upi(input.replace('103 Copy', '104 Copy')), token, ai)).json()
  assert.match(result.message, /New name · Groceries/)
  assert.deepEqual(requests, [['Example Diner']])
})
test('invalid, conflicting or unavailable AI never loses a valid payment', async () => {
  for (const [i, ai] of [
    async () => {
      throw Error('offline')
    },
    async () => 'not a category',
    async () => 'Food',
  ].entries()) {
    const input = screen
      .replace('Parkplus', 'Test restaurant')
      .replace('101 Copy', String(105 + i) + ' Copy')
    const result = await (await post(upi(input), token, ai)).json()
    assert.equal(result.status, 'review')
    assert.match(result.message, i === 2 ? /Food/ : /Fuel/)
  }
})
test('Pages accepts only authenticated merchant names and restricts model output', async () => {
  let calls = 0
  const env = {
    TANDEM_CATEGORY_KEY: 'test',
    AI: {
      run: async () => {
        calls++
        return { response: 'arbitrary model output' }
      },
    },
  }
  const call = (body, token) =>
    onRequestPost({
      env,
      request: new Request('https://example.com', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body,
      }),
    })
  assert.equal((await call('Cafe', 'other')).status, 401)
  assert.equal((await call(screen, 'test')).status, 400)
  assert.equal((await call('test@bank', 'test')).status, 400)
  assert.equal(await (await call('Cafe', 'test')).text(), 'Unknown')
  assert.equal(calls, 1)
})

test('different UPI layouts use one contract with no app name', async () => {
  const layouts = [
    [
      `Transaction Successful
09:39 pm on 7 Jan 2026
Paid to
Metro Cafe
₹1,234.50
bank@upi
Debited from
HDFC Bank XX1234
UPI transaction ID
000000000301`,
      'Metro Cafe',
      1234.5,
      '2026-01-07',
      '21:39',
      'HDFC Bank',
    ],
    [
      `To: Blinkit
₹210
Completed
21 December 2026, 10:02 AM
UPI Transaction ID: 000000000302
From: Example Sender
example@upi
Bank of India - 9988`,
      'Blinkit',
      210,
      '2026-12-21',
      '10:02',
      'Bank of India',
    ],
    [
      `Payment Successful!
Amount: INR 700
Beneficiary: Smith Store
UTR: 000000000303
Transaction Date: 23/12/2026 15:44:31
Reference note
test@bank`,
      'Smith Store',
      700,
      '2026-12-23',
      '15:44',
      '',
    ],
    [
      `Money sent successfully
Rs. 95.00
Sent to: Local Market
2026-12-01 at 8:05 am
RRN
000000000304`,
      'Local Market',
      95,
      '2026-12-01',
      '08:05',
      '',
    ],
  ]
  for (const [input, merchant, amount, date, time, bank] of layouts) {
    const body = upi(input)
    assert.deepEqual(Object.keys(body), ['receipt_text'])
    assert.doesNotMatch(body.receipt_text, /@|Sender|XX1234|9988/)
    const result = parseUPI(body.receipt_text)
    assert.ok(result, body.receipt_text)
    const r = result.receipt
    assert.deepEqual(
      [r.merchant, r.amount, r.date, r.time, r.bank],
      [merchant, amount, date, time, bank],
    )
    assert.match((await (await post(body)).json()).status, /^(saved|review)$/)
  }
})
test('conflicting statuses, credits, missing outgoing evidence and multiple amounts are rejected', () => {
  for (const text of [
    'Pending',
    'Transaction Failed',
    'Received from Private Person',
    'Payment reversed',
    'Credited to account',
    '₹99',
    'UTR: 999999999999',
  ]) {
    const body = upi(screen + '\n' + text)
    assert.doesNotMatch(body.receipt_text, /Private Person/)
    assert.equal(parseUPI(body.receipt_text), undefined, text)
  }
  assert.equal(
    parseUPI(
      upi(
        screen
          .replace('Paid Successfully', 'Transaction Successful')
          .replace('To\nParkplus', 'From\nUnknown'),
      ).receipt_text,
    ),
    undefined,
  )
})

test('a second phone can supply a local account alias without sending bank digits', async () => {
  const second = await invoke(db, 1, 'phone_token', { issue: true })
  const input = screen
    .replace('Bank Of India - 9876', 'Other Bank - 8765')
    .replace('101 Copy', '401 Copy')
  const body = { ...upi(input), account_label: 'Secondary' }
  const result = await (await post(body, second)).json()
  assert.equal(result.status, 'saved')
  const entry = (await invoke(db, 0, 'ledger')).entries.find((e) => e.reference === '000000000401')
  assert.equal(entry.account, 'Secondary')
  assert.equal(entry.payer, (await invoke(db, 1, 'ledger')).me)
})
