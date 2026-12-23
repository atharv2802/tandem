import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, invoke } from '../local/db.mjs'
import { handleReceipt } from '../supabase/functions/record-expense/receipt.ts'
import { readPayment } from '../supabase/functions/record-expense/vision.ts'

const db = await createDb()
after(() => db.close())
const token = await invoke(db, 0, 'phone_token', { issue: true })
const image =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const paid = `9:39
21
Paid
R60.00
Banking Name
Example Snacks
Transaction ID
000000000871
Date & Time
28th Nov 26,
04:42 pm
More details`
const transfer = `9:39
Transaction Successful
10 December 2026 at 3:23 PM
Paid to
Local Cafe
+91 ••••• •1234
·1,800
Banking Name : Different Name
Payment Details
Wallet Transaction ID
T123456789012345678
Debited from
XXXXX001234
UTR: 000000000872
·1,800
Powered by
YES BANK`
const response = {
  status: 'success',
  direction: 'outgoing',
  amount_inr: 60,
  printed_date: '28th Nov 26',
  time: '04:42 pm',
  merchant: 'Example Snacks',
  category: 'Food',
  bank: 'YES BANK',
  reference: 'T99999999',
}
const ledger = async () => (await invoke(db, 0, 'ledger')).entries
const calls = []
async function post(
  receipt_text,
  {
    picture = image,
    immediate = false,
    credential = token,
    read = async () => response,
    classify = async () => 'Food',
  } = {},
) {
  const service = (name, args) => invoke(db, -1, name, args, 'service_role')
  let job, id
  const res = await handleReceipt(
    new Request('http://test', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
      body: JSON.stringify({ receipt_text, receipt_image: picture }),
    }),
    (credential, receipt, try_ai) => service('record_upi', { credential, receipt, try_ai }),
    assert.fail,
    (credential) => service('phone_authorized', { credential }),
    {
      read: async (text, photo, retry) => {
        calls.push([text, photo])
        return read(retry)
      },
      classify,
      enqueue: async (args) => (id = await service('enqueue_capture', args)),
      finish: (args) => service('finish_capture', args),
      waitUntil: (task) => {
        job = task
      },
    },
  )
  if (res.status === 202) {
    assert.equal((await res.json()).status, 'captured')
    assert.ok(job)
  }
  return { status: res.status, job, id, outcome: immediate ? undefined : await job }
}
test('vision reads before saving and retries one unusable response', async () => {
  const before = calls.length
  let n = 0
  const result = await post(paid, {
    picture: image.slice(0, 40) + '\r\n' + image.slice(40),
    read: async (retry) => {
      assert.equal((await ledger()).length, 0)
      assert.equal(retry, n === 1)
      return n++ ? response : undefined
    },
  })
  assert.equal(result.outcome, 'review')
  const [entry] = await ledger()
  assert.deepEqual(
    [entry.merchant, entry.amount, entry.paid_at, entry.account, entry.reference, entry.category],
    ['Example Snacks', 6000, '2026-11-28T16:42:00', '', '000000000871', 'Food'],
  )
  assert.equal(calls[before][1], image)
  assert.equal(calls.length, before + 2)
  assert.equal((await post(paid)).outcome, 'duplicate')
})
test('a matching debit confirms a repeated amount, footer branding cannot identify a bank', async () => {
  const res = await post(transfer, {
    read: async () => ({
      ...response,
      amount_inr: 1800,
      printed_date: '10 December 2026',
      time: '3:23 PM',
      merchant: 'Local Cafe',
    }),
  })
  assert.equal(res.status, 202)
  const e = (await ledger()).find((x) => x.reference === '000000000872')
  assert.deepEqual(
    [e.merchant, e.category, e.account, e.paid_at, e.amount],
    ['Local Cafe', 'Food', '', '2026-12-10T15:23:00', 180000],
  )
  assert.equal(e.app_reference, 'T123456789012345678')
  assert.doesNotMatch(JSON.stringify(e), /YES BANK|Different Name/)
})
test('unsafe inputs are rejected and ambiguous receipts stay out of totals', async () => {
  const count = calls.length,
    before = await ledger()
  for (const input of [
    paid + '\nOTP',
    paid + '\nUPI PIN',
    paid + '\nFailed',
    paid + '\nReceived',
    paid + '\nUTR: 000000000873',
    paid.replace('R60', 'R-60'),
    transfer.replace('·1,800', '·1,900'),
    transfer + '\n·1,800',
    transfer.replace('UTR:', 'Reference missing').replace('Wallet Transaction ID', 'Order ID'),
    transfer.replace('Paid to', 'From'),
    transfer + '\nAmount: ₹88',
  ]) {
    const res = await post(input)
    if (/OTP|PIN/.test(input)) assert.equal(res.status, 422)
    else assert.equal(res.outcome, 'failed', input)
  }
  assert.equal((await post(paid, { credential: '0'.repeat(64) })).status, 401)
  for (const picture of ['garbage', {}, '', 'aGVsbG8='])
    assert.equal((await post(paid, { picture })).status, 422)
  assert.equal((await post(paid, { picture: 'a'.repeat(6000000) })).status, 413)
  assert.equal(calls.length, count)
  assert.deepEqual(await ledger(), before)
})

test('unusable results stop after two attempts and contradictions never save', async () => {
  for (const [i, change] of [
    null,
    { amount_inr: 600 },
    { time: '04:42 am' },
    { printed_date: '28th Nov 25' },
    { merchant: 'Invented' },
    { status: 'failed' },
    { direction: 'incoming' },
  ].entries()) {
    const ref = String(900 + i).padStart(12, '0')
    const count = calls.length
    const res = await post(paid.replace('000000000871', ref), {
      read: async () => {
        if (!change) throw Error('unavailable')
        return { ...response, ...change }
      },
    })
    assert.equal(res.outcome, 'failed')
    assert.equal(calls.length - count, change ? 1 : 2)
    assert.ok(!(await ledger()).some((e) => e.reference === ref))
  }
})
test('acknowledgement follows storage and does not wait for AI', async () => {
  let finish
  const gate = new Promise((resolve) => {
    finish = resolve
  })
  const { status, job } = await post(paid.replace('871', '921'), {
    immediate: true,
    read: () => gate,
  })
  assert.equal(status, 202)
  const pending = (await invoke(db, 0, 'ledger')).captures.find((c) => !c.reason)
  assert.equal(pending.draft.reference, '000000000921')
  assert.equal(await invoke(db, 0, 'capture_image', { capture_id: pending.id }), image)
  finish(response)
  assert.equal(await job, 'review')
  assert.equal(await invoke(db, 0, 'capture_image', { capture_id: pending.id }), null)
})
test('conflicting amounts remain recoverable with both choices and a timestamp', async () => {
  const res = await post(transfer.replace('·1,800', '·1,900').replace('872', '923'))
  assert.equal(res.outcome, 'failed')
  const { draft } = (await invoke(db, 0, 'ledger')).captures.find((c) => c.id === res.id)
  assert.deepEqual(draft.amounts, [190000, 180000])
  assert.equal(draft.merchant, 'Local Cafe')
  assert.equal(draft.paid_at, '2026-12-10T15:23')
})

import { onRequestPost } from '../functions/api/vision.ts'
test('the internal endpoint accepts authenticated images, restricts output and suppresses service errors', async () => {
  let calls = 0
  const vision = (key, requestBody, answer) =>
    onRequestPost({
      request: new Request('https://example.com', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + key },
        body: JSON.stringify(requestBody),
      }),
      env: {
        TANDEM_CATEGORY_KEY: 'internal',
        AI: {
          run: async (_, input) => {
            calls++
            assert.equal(
              input.messages[0].content[1].image_url.url,
              'data:image/png;base64,' + image,
            )
            assert.ok(input.messages[0].content[0].text.includes(paid))
            if (!answer) throw Error('sensitive')
            return { response: answer }
          },
        },
      },
    })
  const body = { image, text: paid }
  assert.equal((await vision('bad', body)).status, 401)
  assert.equal((await vision('internal', { ...body, image: 'bogus' })).status, 400)
  assert.equal(calls, 0)
  for (const output of [response, JSON.stringify(response)]) {
    const result = await vision('internal', body, output)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    const info = await result.json()
    assert.equal(info.merchant, 'Example Snacks')
    assert.equal(info.reference, undefined)
    assert.equal(info.bank, undefined)
  }
  const failure = await vision('internal', body)
  assert.equal(failure.status, 502)
  assert.equal(await failure.text(), '')
})
test('vision can locate payment facts across separated fields but cannot supply invisible values', async () => {
  const input = `Payment Successful
Paid to
Example Snacks
Order total ₹60
28 Nov 2026
Transaction details
04:42 pm
UTR: 000000000941`
  const answer = { ...response, printed_date: '28 Nov 2026' }
  const before = calls.length
  const result = await post(input, { read: async () => answer })
  assert.equal(calls.length, before + 1)
  assert.equal(result.outcome, 'review')
  const e = (await ledger()).find((e) => e.reference === '000000000941')
  assert.equal(e.amount, 6000)
  assert.equal(e.category, 'Food')
  assert.equal(e.paid_at, '2026-11-28T16:42:00')
  assert.equal(e.account, '')
  for (const change of [
    { amount_inr: 61 },
    { printed_date: '29 Nov 2026' },
    { time: '09:44 AM' },
    { status: 'failed' },
    { direction: 'incoming' },
    { merchant: 'Invisible' },
  ]) {
    const bad = await post(input.replace('941', '942'), {
      read: async () => ({ ...answer, ...change }),
    })
    assert.equal(bad.outcome, 'failed')
  }
  assert.equal((await post(input + '\n₹74', { read: async () => answer })).outcome, 'failed')
  assert.equal((await post(input + '\nOTP 121212', { read: async () => answer })).status, 422)
})

const sent = `<- Sent Successfully
Share Help
Amount
600•
Rupees Six Hundred Only
Money Transfer
To
Example Recipient
From
Example Sender
Bank Of India - 9876
Paid at 08:35 AM, 23 Dec 2026
UPI Ref No: 000000000951 Copy`
const sentAnswer = {
  ...response,
  amount_inr: 600,
  merchant: 'Example Recipient',
  printed_date: '23 Dec 2026',
  time: '08:35 AM',
}
const debit = transfer
  .replace('Wallet Transaction ID\nT123456789012345678\n', '')
  .replaceAll('·1,800', 't74')
  .replace('872', '952')
const debitAnswer = {
  ...response,
  amount_inr: 74,
  merchant: 'Local Cafe',
  printed_date: '10 December 2026',
  time: '3:23 PM',
}

test('sent receipts and damaged debit amounts use a single vision check and count once', async () => {
  for (const [input, answer, suffix] of [
    [sent, sentAnswer, '951'],
    [debit, debitAnswer, '952'],
    [debit.replaceAll('t74', '74').replace('952', '953'), debitAnswer, '953'],
    [
      debit.replaceAll('t74', '₹74').replace('Successful\n', 'Successful ').replace('952', '954'),
      debitAnswer,
      '954',
    ],
    [
      debit.replaceAll('t74', '₹74').replace('Transaction Successful\n', '').replace('952', '955'),
      debitAnswer,
      '955',
    ],
  ]) {
    const before = calls.length
    const read = async () => answer
    const result = await post(input, { read })
    assert.equal(result.outcome, 'review')
    assert.equal(calls.length, before + 1)
    assert.equal((await post(input, { read })).outcome, 'duplicate')
    const entries = (await ledger()).filter((e) => e.reference?.endsWith(suffix))
    assert.equal(entries.length, 1)
    assert.equal(entries[0].amount, answer.amount_inr * 100)
    assert.equal(entries[0].merchant, answer.merchant)
    assert.doesNotMatch(entries[0].review, /account/i)
  }
})

test('recovery requires independent evidence and rejects conflicting or unsafe receipts', async () => {
  const before = await ledger()
  const count = calls.length
  for (const input of [
    ...['Pending', 'Failed', 'Received', 'Refunded', 'OTP', 'PIN', 'Not sent', 'Cancelled'].map(
      (s) => debit + '\n' + s,
    ),
    debit.replace('t74', 't99'),
    debit.replace('t74', '₹99'),
    debit.replace('UTR:', 'Order:'),
    debit + '\nUTR: 000000000955',
    debit + '\n₹25',
    debit.replace('Paid to', 'From'),
    sent.replace('Six Hundred', 'Seven Hundred'),
    sent.replace('600•', '-600'),
  ])
    assert.equal(
      (await post(input, { read: async () => (input.includes('600') ? sentAnswer : debitAnswer) }))
        .outcome,
      /OTP|PIN/.test(input) ? undefined : 'failed',
      input,
    )
  assert.equal(calls.length, count)
  for (const change of [
    { status: 'pending' },
    { direction: 'incoming' },
    { amount_inr: 99 },
    { merchant: 'Someone Else' },
    { time: '9:45 PM' },
    { printed_date: '11 December 2026' },
  ]) {
    assert.equal(
      (await post(debit, { read: async () => ({ ...debitAnswer, ...change }) })).outcome,
      'failed',
    )
  }
  assert.equal(
    (
      await post(debit, {
        read: async () => {
          throw Error('timeout')
        },
      })
    ).outcome,
    'failed',
  )
  assert.deepEqual(await ledger(), before)
})

test('verified receipts honor remembered labels after screenshot recovery', async () => {
  const original = (await ledger()).find((e) => e.reference === '000000000951')
  await invoke(db, 0, 'save_entry', {
    item: { ...original, merchant: 'Corrected Recipient', category: 'Shopping' },
    remember: true,
  })
  const result = await post(sent.replace('951', '961'), { read: async () => sentAnswer })
  assert.equal(result.outcome, 'saved')
  const saved = (await ledger()).find((e) => e.reference === '000000000961')
  assert.equal(saved.merchant, 'Corrected Recipient')
  assert.equal(saved.category, 'Shopping')
  assert.equal(saved.review, '')
})
test('either printed identifier finds one payment, whichever version arrives first', async () => {
  const read = async () => ({ ...debitAnswer, merchant: 'Swiggy' })
  for (const [i, first] of ['app', 'utr', 'both'].entries()) {
    const ref = '00000000098' + i
    const id = 'TXN87654321000' + i
    const full = debit
      .replace('Local Cafe', 'Swiggy')
      .replace('000000000952', ref)
      .replace('Payment Details', 'Payment Details\nWallet Transaction ID\n' + id)
    const input = {
      both: full,
      app: full.replace('UTR: ' + ref, ''),
      utr: full.replace('Wallet Transaction ID\n' + id, ''),
    }
    for (const [j, key] of [first, 'both', 'app', 'utr'].entries()) {
      const result = await post(input[key], { read })
      assert.equal(result.outcome, j ? 'duplicate' : 'saved', key)
    }
    const matches = (await ledger()).filter((e) => e.reference === ref || e.app_reference === id)
    assert.equal(matches.length, 1)
    assert.deepEqual(
      [matches[0].account, matches[0].review, matches[0].app_reference, matches[0].reference],
      ['', '', id, ref],
    )
  }
})
test('a receipt with only a printed app reference is editable without choosing a bank', async () => {
  const text = debit.replace('UTR: 000000000952', 'Transaction ID: T26555555000001')
  assert.equal((await post(text, { read: async () => debitAnswer })).status, 202)
  const e = (await ledger()).find((e) => e.app_reference === 'T26555555000001')
  assert.equal(e.reference, null)
  await invoke(db, 0, 'save_entry', {
    item: { ...e, merchant: 'Updated Cafe', account: '' },
    remember: false,
  })
  assert.equal((await ledger()).find((t) => t.id === e.id).review, '')
})
test('a short app transaction ID stays an identifier, not an amount', async () => {
  const text = debit.replace('UTR: 000000000952', 'Transaction ID\nT76543210')
  const result = await post(text, { read: async () => debitAnswer })
  assert.equal(result.outcome, 'review')
  assert.ok((await ledger()).some((e) => e.app_reference === 'T76543210' && e.amount === 7400))
})

test('vision locates an amount embedded in an unfamiliar receipt line', async () => {
  const input = `Payment Successful
Paid to
Example Snacks
Final bill ₹60 paid in full
28 Nov 2026 at 04:42 pm
UTR: 000000000996`
  const result = await post(input, {
    read: async () => ({ ...response, printed_date: '28 Nov 2026' }),
  })
  assert.equal(result.outcome, 'review')
  assert.ok((await ledger()).some((e) => e.reference === '000000000996' && e.amount === 6000))
  assert.equal((await post(input + '\nAnother amount ₹700')).outcome, 'failed')
})

test('a compact receipt with a lost ellipsis still upgrades to the full merchant', async () => {
  const now = new Date(Date.now() + 330 * 60000)
  const day = now.getUTCDate() + ' ' + now.toLocaleString('en', { month: 'short', timeZone: 'UTC' })
  const input = [
    'Wallet',
    "'80",
    'Paid Successfully •',
    day + ', 09:14 AM Ref.No: 7896',
    'SL',
    'Sample Shop P',
    'Balance',
  ].join('\n')
  const answer = {
    ...response,
    printed_date: day,
    time: '09:14 AM',
    amount_inr: 80,
    merchant: 'Sample Shop P...',
  }
  assert.equal((await post(input, { read: async () => answer })).outcome, 'review')
  const full = input.replace(
    'Shop P\nBalance',
    'Shop Pvt\nLtd\nUPI Reference No.\n0000 0000 7896 FE]\nFrom\nBank Alc: Bank of India- 9876',
  )
  const expanded = await post(full, {
    read: async () => ({ ...answer, merchant: 'Sample Shop Pvt Ltd' }),
  })
  assert.equal(expanded.outcome, 'duplicate')
  const matches = (await ledger()).filter(
    (e) => e.reference === '000000007896' || e.short_reference === '7896',
  )
  assert.equal(matches.length, 1)
  assert.equal(matches[0].merchant, 'Sample Shop Pvt Ltd')
  assert.equal(matches[0].account, 'Bank of India')
})

test('a rupee sign read as a dollar sign is corrected, and the screenshot must agree', async () => {
  const now = new Date(Date.now() + 330 * 60000)
  const day = now.getUTCDate() + ' ' + now.toLocaleString('en', { month: 'short', timeZone: 'UTC' })
  const input = [
    '$1,245.50',
    'Paid Successfully',
    day + ', 09:14 AM • Ref.No: 0791',
    'HB',
    'Harbour Books Private',
    'Limited',
    'UPI Reference No.',
    '0000 0000 0791 •',
    'From',
  ].join('\n')
  const answer = {
    ...response,
    printed_date: day,
    time: '09:14 AM',
    amount_inr: 1245.5,
    merchant: 'Harbour Books Private Limited',
  }
  const wrong = await post(input, { read: async () => ({ ...answer, amount_inr: 1246.5 }) })
  assert.equal(wrong.outcome, 'failed')
  const capture = (await invoke(db, 0, 'ledger')).captures.find((c) => c.id === wrong.id)
  assert.deepEqual(capture.draft.amounts, [124550])
  await invoke(db, 0, 'resolve_capture', { capture_id: capture.id, item: null })
  assert.equal((await post(input, { read: async () => answer })).outcome, 'review')
  const entry = (await ledger()).find((e) => e.reference === '000000000791')
  assert.equal(entry.amount, 124550)
  assert.equal(entry.merchant, 'Harbour Books Private Limited')
})
test('the payer confirms the payment, so a receipt needs no success heading', async () => {
  const unsure = { status: 'unknown', direction: 'unknown' }
  for (const [input, answer, ref] of [
    [paid.replace('Paid\n', '').replace('871', '761'), response, '000000000761'],
    [
      transfer
        .replace('Transaction Successful\n', '')
        .replace('872', '762')
        .replace('T1234', 'T7761'),
      { ...debitAnswer, amount_inr: 1800 },
      '000000000762',
    ],
    [
      sent
        .replace('<- Sent Successfully\n', '')
        .replace('951', '763')
        .replace('Example Recipient', 'Harbour Books'),
      { ...sentAnswer, merchant: 'Harbour Books' },
      '000000000763',
    ],
  ]) {
    const result = await post(input, { read: async () => ({ ...answer, ...unsure }) })
    assert.match(result.outcome, /saved|review/, input)
    const entry = (await ledger()).find((e) => e.reference === ref)
    assert.equal(entry.amount, answer.amount_inr * 100)
    assert.equal(entry.merchant, answer.merchant)
  }
})
test('a copy icon read beside a transaction ID does not block the payment', async () => {
  const text = (label, id) =>
    `11:37\n12 €\na Paid\n·45.00\nBanking Name\nPAPER_LANTERN_BOOKS\n${label}\n${id}\nDate & Time\n23rd Dec 26, 11:19 am\nMore details\nUPI Help`
  const answer = {
    ...response,
    merchant: 'Paper Lantern Books',
    amount_inr: 45,
    printed_date: '23rd Dec 26',
    time: '11:19 am',
  }
  for (const [label, id, ref] of [
    ['Transaction IDI', '000000000781 •', '000000000781'],
    ['Transaction ID |', '000000000782 l', '000000000782'],
    ['UPI Ref No', '0000 0000 0783 ©', '000000000783'],
  ]) {
    const result = await post(text(label, id), { read: async () => answer })
    assert.match(result.outcome, /saved|review/, label + id)
    const entry = (await ledger()).find((e) => e.reference === ref)
    assert.equal(entry.amount, 4500)
    assert.equal(entry.merchant, 'PAPER_LANTERN_BOOKS')
  }
  // A stray digit could belong to the reference, so it is never dropped.
  for (const id of ['000000000784 5', '0000000007845']) {
    const result = await readPayment(
      { read: async () => answer },
      text('Transaction ID', id),
      image,
    )
    assert.match(result.error, /transaction ID/)
  }
})

test('a contradicting or unreadable capture waits in Review with its screenshot', async () => {
  const before = await ledger()
  for (const [input, reason] of [
    [paid.replace('871', '971') + '\nCashback received', /pending, failed or incoming/],
    ['', /./],
    ['Hello', /./],
  ]) {
    const { id, outcome } = await post(input)
    assert.equal(outcome, 'failed')
    const capture = (await invoke(db, 0, 'ledger')).captures.find((c) => c.id === id)
    assert.match(capture.reason, reason)
    assert.equal(await invoke(db, 0, 'capture_image', { capture_id: capture.id }), image)
    if (input.startsWith('9:39')) assert.deepEqual(capture.draft.amounts, [6000])
    await invoke(db, 0, 'resolve_capture', { capture_id: capture.id, item: null })
  }
  assert.deepEqual(await ledger(), before)
})
