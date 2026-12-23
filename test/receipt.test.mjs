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
    (credential) => invoke(db, -1, 'phone_authorized', { credential }, 'service_role'),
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
function upi(receipt_text) {
  return { receipt_text }
}
test('a footer bank does not hide the masked account or leak its digits', async () => {
  const input = screen.replace('101 Copy', '611 Copy') + '\nView Payment Location\nIV YES BANK'
  const result = await (await post(upi(input))).json()
  assert.equal(result.status, 'saved')
  assert.match(result.message, /₹80 · Parkplus · Parking · Bank of India/)
  assert.doesNotMatch(JSON.stringify(parseUPI(input)), /9876|YES BANK/)
  assert.equal(parseUPI('YES BANK\n' + input).receipt.bank, 'Bank Of India')
  assert.equal((await (await post(upi(input))).json()).status, 'duplicate')
})
test('ambiguous banks stay blank without requiring review', async () => {
  for (const [i, banks] of [
    'Bank Of India\nYES BANK',
    'Bank Of India - 9876\nHDFC Bank XX1234',
  ].entries()) {
    const input = screen
      .replace('Bank Of India - 9876', banks)
      .replace('101 Copy', 612 + i + ' Copy')
    const result = await (await post(upi(input))).json()
    assert.equal(result.status, 'saved')
    assert.equal(parseUPI(input).receipt.bank, '')
  }
})
test('reference labels tolerate line breaks, punctuation, grouped digits and a section heading', async () => {
  const withRef = (value) => upi(screen.replace('UPI Ref No: 000000000101 Copy', value))
  for (const [reference, status] of [
    ['UPI Ref. No.\n000000000614', 'saved'],
    ['UPI Transaction ID: 0000 0000 0614', 'duplicate'],
    ['UPI Transaction Details\nUTR: 000000000614', 'duplicate'],
    ['UPI Ref. No.\n0000 0000 614', 'invalid'],
    ['UPI Transaction ID: 0000 0000 06145', 'invalid'],
    ['UPI Transaction ID: 0000 0000 O614', 'invalid'],
    ['UTR: 000000000614\nUPI Ref. No.\n0000 0000 0615', 'invalid'],
  ]) {
    assert.equal((await (await post(withRef(reference))).json()).status, status, reference)
  }
})
test('rejections identify the unreadable field without echoing receipt data', async () => {
  for (const [from, to, reason] of [
    ['101 Copy', '10 Copy', /12-digit UPI reference/i],
    ['21 Dec', '31 Feb', /date and time/i],
    ['Eighty', 'Eight', /amount/i],
    ['Paid Successfully', 'Pending', /pending, failed or incoming/i],
    ['·80', '·80\nAmount\n₹800', /multiple amounts/i],
  ]) {
    const response = await post(upi(screen.replace(from, to)))
    assert.equal(response.status, 422)
    const { message } = await response.json()
    assert.match(message, reason)
    assert.doesNotMatch(message, /Parkplus|9876|@|000000000|Eighty|₹/)
  }
})
test('UPI keeps the printed time and strips both UPI addresses and the sender', async () => {
  const request = upi(screen)
  assert.doesNotMatch(JSON.stringify(parseUPI(screen)), /9876|@|Sender|3:18/)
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
test('rejects unverifiable amounts, statuses, references, dates and extra fields', async () => {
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
      ['101 Copy', '000 Copy'],
      ['·80', '·80\nAmount\n·900'],
    ].map(([a, b]) => upi(screen.replace(a, b))),
    { receipt_text: [screen] },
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

const summary = `9:15 A
23
paytm
80
Paid Successfully
23 Dec, 09:14 AM • Ref.No: 0654
PL
Example Technologies P...
V
Balance
Share
SCRATCH & WIN
Cover helps with the bills.
Cashback`
const expanded = summary.replace('Ref.No:', 'Ref. No:').replace(
  'P...\nV',
  `Pvt
Ltd
UPI Reference No.
0000 0001 0654 I
From
Sample Sender
UPI ID : sample@example
Bank A/c : Bank of India - 1234
Message
UPIIntent`,
)
const captureTime = new Date('2026-12-23T03:45:00Z')
test('compact success uses the receipt minute and keeps the short reference distinct', () => {
  for (const input of [
    summary,
    summary.replace('\n80\n', '\n₹ 80\n').replace('Ref.No:', 'Ref. No:'),
  ]) {
    const parsed = parseUPI(input, captureTime)
    assert.equal(parsed.receipt?.amount, 80, parsed.error)
    assert.equal(parsed.receipt.date, '2026-12-23')
    assert.equal(parsed.receipt.time, '09:14')
    assert.equal(parsed.receipt.short_reference, '0654')
    assert.equal(parsed.receipt.transaction_reference, undefined)
    assert.equal(parsed.receipt.bank, '')
    assert.equal(parsed.receipt.merchant, 'Example Technologies P...')
    assert.equal(parsed.receipt.needs_review, true)
    assert.equal(parsed.tryAI, false)
  }
  const full = parseUPI(expanded, captureTime)
  assert.equal(full.receipt?.transaction_reference, '000000010654', full.error)
  assert.equal(full.receipt.bank, 'Bank of India')
  assert.equal(full.receipt.merchant, 'Example Technologies Pvt Ltd')
  assert.doesNotMatch(JSON.stringify(full), /1234|@|Sender|Cashback/)
  const midnight = parseUPI(summary.replace('23 Dec', '31 Dec'), new Date('2026-12-31T18:35:00Z'))
  assert.equal(midnight.receipt?.date, '2026-12-31')
})
test('short references require an unambiguous recent outgoing summary', () => {
  for (const input of [
    summary.replace('Paid Successfully', 'Received Successfully'),
    summary.replace('Paid Successfully', 'Pending'),
    summary.replace('23 Dec', '21 Dec'),
    summary.replace('23 Dec', '31 Feb'),
    summary.replace('09:14', '13:14'),
    summary.replace('0654', '065'),
    summary.replace('80\n', ''),
    summary.replace('paytm\n80\n', ''),
    summary.replace('80\n', '.80\n'),
    summary.replace('80\n', '55\n80\n'),
    summary.replace('80\n', '₹55\n80\n'),
    summary + '\nOTP 123456',
    summary + '\nUPI PIN',
    summary + '\nRefund pending',
    summary + '\n' + summary,
    expanded.replace('0001 0654', '0001 0655'),
    expanded.replace('0001 0654', '0001 064'),
    screen.replace('000000000101', '0654'),
  ])
    assert.ok(parseUPI(input, captureTime).error, input)
})

test('both orders of compact and expanded capture count once and retain real references', async () => {
  const now = new Date(Date.now() + 330 * 60000)
  const day = now.getUTCDate() + ' ' + now.toLocaleString('en', { month: 'short', timeZone: 'UTC' })
  const capture = async (text) => (await post(upi(text.replace('23 Dec', day)))).json()
  const compact = await capture(summary)
  assert.equal(compact.status, 'review')
  assert.match(compact.message, /₹80/)
  const original = (await invoke(db, 0, 'ledger')).entries.find((e) => e.short_reference === '0654')
  assert.equal(original.reference, null)
  assert.equal(original.account, '')
  assert.equal(original.amount, 8000)
  assert.equal((await capture(summary)).status, 'duplicate')
  assert.equal((await capture(expanded)).status, 'duplicate')
  assert.equal((await capture(summary)).status, 'duplicate')
  const full = expanded.replaceAll('0654', '0655')
  assert.equal((await capture(full)).status, 'review')
  assert.equal((await capture(summary.replace('0654', '0655'))).status, 'duplicate')
  const rows = (await invoke(db, 0, 'ledger')).entries.filter(
    (e) => e.reference?.endsWith('0654') || e.reference?.endsWith('0655') || e.short_reference,
  )
  assert.equal(rows.length, 2)
  const updated = rows.find((e) => e.id === original.id)
  assert.equal(updated.reference, '000000010654')
  assert.equal(updated.account, 'Bank of India')
  assert.doesNotMatch(updated.review, /Choose account/)
  assert.equal(updated.merchant, 'Example Technologies Pvt Ltd')
  assert.equal((await capture(full.replace('0001', '0002'))).status, 'review')
})

test('matching endings on two phones stay separate and edits survive recapture', async () => {
  const other = await invoke(db, 1, 'phone_token', { issue: true })
  const compact = parseUPI(summary.replace('0654', '0891'), captureTime).receipt
  const full = parseUPI(expanded.replaceAll('0654', '0891'), captureTime).receipt
  const upload = (credential, receipt) =>
    invoke(db, -1, 'record_upi', { credential, receipt, try_ai: false }, 'service_role')
  assert.equal((await upload(token, compact)).status, 'review')
  assert.equal((await upload(other, compact)).status, 'review')
  const { entries, me } = await invoke(db, 0, 'ledger')
  const same = entries.filter((e) => e.short_reference === '0891')
  assert.equal(same.length, 2)
  const item = same.find((e) => e.payer === me)
  await invoke(db, 0, 'save_entry', {
    item: {
      ...item,
      merchant: 'Corrected',
      account: 'Bank of India',
      paid_at: '2026-12-23T09:15:00',
    },
    remember: false,
  })
  assert.equal((await upload(token, full)).status, 'duplicate')
  assert.equal((await upload(token, compact)).status, 'duplicate')
  const edited = (await invoke(db, 0, 'ledger')).entries.find((e) => e.id === item.id)
  assert.equal(edited.merchant, 'Corrected')
  assert.equal(edited.reference, '000000010891')
  assert.equal(edited.review, '')
})

const transfer = `Transaction Successful
09:39 pm on 7 Jan 2026
Paid to
Metro Cafe
₹80
Debited from
HDFC Bank XX1234
UTR: 000000000616`

test('receipt headings tolerate navigation icons and a timestamp on the same line', async () => {
  for (const title of [
    '‹ Transaction Successful',
    '< Transaction Successful',
    '← Transaction Successful ✓',
    'Payment Successful ✔️',
    '✅ Transaction Successful',
    'Transaction Successful 09:39 pm on 7 Jan 2026',
  ]) {
    const text = title.includes('09:39')
      ? transfer.replace('Transaction Successful\n09:39', 'Transaction Successful 09:39')
      : transfer.replace('Transaction Successful', title)
    const result = parseUPI(text)
    assert.equal(result.receipt?.time, '21:39', title)
    assert.equal(result.receipt.amount, 80)
    assert.equal(result.receipt.transaction_reference, '000000000616')
  }
  const result = await post(upi('‹ ' + transfer))
  assert.equal((await result.json()).status, 'review')
})

test('a visible reference never overrides a negative status, and a missing one is fine', async () => {
  for (const heading of [
    'Transaction Not\nSuccessful',
    'Not\nTransaction Successful',
    'Transaction Unsuccessful',
    'Transaction Pending',
    'Transaction Failed',
    'Payment Successful\nReceived from',
    '‹ Transaction Successful\nRefund pending',
    '‹ Transaction Successful\nUPI PIN',
    '‹ Transaction Successful\nOTP 123456',
  ]) {
    const response = await post(upi(transfer.replace('Transaction Successful', heading)))
    assert.equal(response.status, 422, heading)
  }
  for (const heading of ['Transaction details', '']) {
    const { receipt } = parseUPI(transfer.replace('Transaction Successful', heading))
    assert.equal(receipt?.amount, 80, heading)
    assert.equal(receipt.transaction_reference, '000000000616')
  }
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
    assert.doesNotMatch(JSON.stringify(parseUPI(input)) ?? '', /@|Sender|XX1234|9988/)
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
    assert.ok(parseUPI(body.receipt_text).error, text)
  }
  assert.match(
    parseUPI(
      upi(
        screen
          .replace('Paid Successfully', 'Transaction Successful')
          .replace('To\nParkplus', 'From\nUnknown'),
      ).receipt_text,
    ).error,
    /who you paid/,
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

test('phone authorization precedes body processing, even for invalid input', async () => {
  await assert.rejects(
    invoke(db, 0, 'phone_authorized', { credential: token }),
    /permission denied/,
  )
  const revoked = await invoke(db, 1, 'phone_token', { issue: true })
  await invoke(db, 1, 'phone_token', { issue: false })
  const request = new Request('https://example.test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + revoked },
    body: 'untrusted body',
  })
  const result = await handleReceipt(request, assert.fail, assert.fail, (credential) =>
    invoke(db, -1, 'phone_authorized', { credential }, 'service_role'),
  )
  assert.equal(result.status, 401)
  assert.equal(request.bodyUsed, false)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal((await post(upi('a'.repeat(17000)))).status, 413)
  assert.equal((await post(upi('₹'.repeat(6000)))).status, 413)
  assert.equal((await post(screen)).status, 422)
})

test('older filtered Shortcut output is still accepted', async () => {
  const input = `+ Paid Successfully
Amount
·80
Rupees Eighty Only
a Fuel Edit
To
Parkplus
Bank Of India
Paid at 09:14 AM, 21 Dec 2026
UPI Ref No: 000000000501 Copy`
  assert.equal((await (await post(upi(input))).json()).status, 'saved')
})

test('only allowlisted fields reach storage and AI sees only recipient text', async () => {
  const input =
    screen.replace('Parkplus', 'Example Coffee Shop').replace('101 Copy', '502 Copy') +
    '\nAccount number: 503412340000\nprivate message\nBalance: 20,000\nSender mobile 9876543210'
  const calls = []
  const result = await post(upi(input), token, async (...args) => {
    calls.push(args)
    return 'Food'
  })
  assert.deepEqual(calls, [['Example Coffee Shop']])
  const entry = (await invoke(db, 0, 'ledger')).entries.find((e) => e.reference === '000000000502')
  assert.equal(entry.merchant, 'Example Coffee Shop')
  assert.doesNotMatch(
    JSON.stringify([entry, await result.json()]),
    /private message|@|Sender|9876|503412340000|20,000|Share Help/,
  )
  for (const label of [
    '+91 9034 567 123',
    'Account 342',
    'abcd@bank',
    'From Private Sender',
    '0101 1234',
    'Sender mobile',
    'UPI ID',
  ]) {
    const parsed = parseUPI(screen.replace('Parkplus', label))
    assert.ok(!parsed?.tryAI, label)
    assert.ok(!parsed?.receipt.merchant, label)
  }
})

test('AI can extract a verbatim payee and category but never supply payment facts', async () => {
  const input = `12:38
Payment status: Successful
You paid ₹245 to Olive Cafe via UPI
example@bank
From: Example Sender
Bank of India - 9876
Date & time: 15 Dec 2026, 08:33 PM
RRN: 000000000503`
  const modelInputs = []
  const classify = async (payee, extract) => {
    assert.equal(extract, true)
    const response = await onRequestPost({
      request: new Request('https://example.test', {
        method: 'POST',
        headers: { Authorization: 'Bearer internal', 'Content-Type': 'application/json' },
        body: JSON.stringify({ payee }),
      }),
      env: {
        TANDEM_CATEGORY_KEY: 'internal',
        AI: {
          run: async (_, options) => {
            modelInputs.push(options.messages[1].content)
            return { response: 'Olive Cafe\nFood' }
          },
        },
      },
    })
    return await response.text()
  }
  const result = await (await post(upi(input), token, classify)).json()
  assert.deepEqual(modelInputs, [JSON.stringify({ merchant: 'Olive Cafe via UPI' })])
  assert.equal(result.status, 'review')
  assert.match(result.message, /Olive Cafe · Food/)
  const entry = (await invoke(db, 0, 'ledger')).entries.find((e) => e.reference === '000000000503')
  assert.equal(entry.amount, 24500)
  assert.equal(entry.paid_at, '2026-12-15T20:33:00')
  const fake = async () => 'Invented Diner\nShopping\n₹500'
  const review = await (await post(upi(input.replace('0503', '0504')), token, fake)).json()
  assert.equal(review.status, 'review')
  assert.doesNotMatch(review.message, /Invented|Shopping|500/)
  for (const [a, b] of [
    ['₹245', ''],
    ['000000000503', 'invalid'],
    ['Successful', 'Failed'],
  ]) {
    assert.equal((await post(upi(input.replace(a, b)), token, classify)).status, 422)
  }
  assert.equal(modelInputs.length, 1)
})

test('no save or AI on mixed receipts, conflicting amounts, nonpayments or sensitive screens', async () => {
  const before = (await invoke(db, 0, 'ledger')).entries.length
  let calls = 0
  for (const extra of [
    'UPI PIN',
    'OTP 123456',
    'Your payment has failed',
    'Cashback received',
    'Amount debited: ₹900',
    'UPI Reference ID: 000000000991',
    'Transaction amount: 50',
    'or pay INR 3.75',
    'Payment date: 5 March 2026 12:00 PM',
    screen,
  ]) {
    const response = await post(
      upi(screen.replace('Parkplus', 'Cafe') + '\n' + extra),
      token,
      async () => {
        calls++
        return 'Food'
      },
    )
    assert.equal(response.status, 422, extra)
  }
  assert.equal(calls, 0)
  assert.equal((await invoke(db, 0, 'ledger')).entries.length, before)
})

test('a lost server response or revoked credential cannot bypass authentication or leak text', async () => {
  const makeRequest = () =>
    new Request('https://example.test', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(
        upi(screen.replace('101 Copy', '599 Copy').replace('Parkplus', 'Example Tea Shop')),
      ),
    })
  const fail = async () => {
    throw new Error('private text: ' + screen)
  }
  const failed = await handleReceipt(makeRequest(), fail, assert.fail, async () => true)
  assert.equal(failed.status, 503)
  assert.doesNotMatch(await failed.text(), /private text|9876|Sender/)
  const temp = await invoke(db, 1, 'phone_token', { issue: true })
  const result = await post(
    upi(screen.replace('101 Copy', '599 Copy').replace('Parkplus', 'Example Tea Shop')),
    temp,
    async () => {
      await invoke(db, 1, 'phone_token', { issue: false })
      return 'Food'
    },
  )
  assert.equal(result.status, 401)
  assert.equal(
    (await invoke(db, 0, 'ledger')).entries.some((e) => e.reference === '000000000599'),
    false,
  )
})
