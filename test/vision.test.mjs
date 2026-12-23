import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, invoke } from '../local/db.mjs'
import { handleReceipt } from '../supabase/functions/record-expense/receipt.ts'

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
const jobs = []
const calls = []
function post(
  receipt_text,
  {
    picture = image,
    credential = token,
    read = async () => response,
    classify = async () => 'Food',
  } = {},
) {
  const service = (name, args) => invoke(db, -1, name, args, 'service_role')
  return handleReceipt(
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
      apply: (args) => service('apply_vision', args),
      waitUntil: (task) => jobs.push(task),
    },
  )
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
  assert.equal((await result.json()).status, 'review')
  await Promise.all(jobs)
  const [entry] = await ledger()
  assert.deepEqual(
    [entry.merchant, entry.amount, entry.paid_at, entry.account, entry.reference, entry.category],
    ['Example Snacks', 6000, '2026-11-28T16:42:00', '', '000000000871', 'Food'],
  )
  assert.equal(calls[before][1], image)
  assert.equal(calls.length, before + 2)
  assert.equal((await (await post(paid)).json()).status, 'duplicate')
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
  assert.equal(res.status, 200)
  await Promise.all(jobs)
  const e = (await ledger()).find((x) => x.reference === '000000000872')
  assert.deepEqual(
    [e.merchant, e.category, e.account, e.paid_at, e.amount],
    ['Local Cafe', 'Food', '', '2026-12-10T15:23:00', 180000],
  )
  assert.equal(e.app_reference, 'T123456789012345678')
  assert.doesNotMatch(JSON.stringify(e), /YES BANK|Different Name/)
})
test('unsafe, ambiguous or malformed captures never reach vision or storage', async () => {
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
  ])
    assert.equal((await post(input)).status, 422, input)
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
    assert.equal(res.status, 422)
    assert.equal(calls.length - count, change ? 1 : 2)
    assert.ok(!(await ledger()).some((e) => e.reference === ref))
  }
})
test('a manual correction while categorizing wins and a shared rule overrides the model', async () => {
  let finish
  const gate = new Promise((resolve) => {
    finish = resolve
  })
  await post(paid.replace('871', '921'), { classify: () => gate })
  const e = (await ledger()).find((x) => x.reference === '000000000921')
  await invoke(db, 0, 'save_entry', {
    item: { ...e, merchant: 'Updated', category: 'Shopping', account: 'Bank of India' },
    remember: true,
  })
  finish('Food')
  await Promise.all(jobs)
  const edited = (await ledger()).find((x) => x.id === e.id)
  assert.equal(edited.category, 'Shopping')
  assert.equal(edited.merchant, 'Updated')
  const before = calls.length
  const res = await post(paid.replace('871', '922'))
  assert.match((await res.json()).message, /Updated · Shopping/)
  assert.equal(calls.length, before + 1)
  await invoke(db, 0, 'forget_merchant', { original_label: e.original.toLowerCase() })
})
test('only a current phone may finish a vision request', async () => {
  const credential = await invoke(db, 1, 'phone_token', { issue: true })
  let finish
  const gate = new Promise((resolve) => {
    finish = resolve
  })
  await post(paid.replace('871', '923'), { credential, classify: () => gate })
  await invoke(db, 1, 'phone_token', { issue: false })
  finish('Food')
  await Promise.all(jobs)
  const e = (await ledger()).find((x) => x.reference === '000000000923')
  assert.equal(e.category, 'Uncategorized')
  await assert.rejects(
    invoke(db, 0, 'apply_vision', {
      credential: token,
      entry_id: e.id,
      source_label: '',
      recipient: 'Test',
      suggestion: 'Food',
    }),
    /permission denied/,
  )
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
  await Promise.all(jobs)
  assert.equal(calls.length, before + 1)
  assert.equal((await result.json()).status, 'review')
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
    assert.equal(bad.status, 422)
  }
  assert.equal((await post(input + '\n₹74', { read: async () => answer })).status, 422)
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
    const result = await (await post(input, { read })).json()
    assert.equal(result.status, 'review', result.message)
    await Promise.all(jobs)
    assert.equal(calls.length, before + 1)
    assert.equal((await (await post(input, { read })).json()).status, 'duplicate')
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
        .status,
      422,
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
      (await post(debit, { read: async () => ({ ...debitAnswer, ...change }) })).status,
      422,
    )
  }
  assert.equal(
    (
      await post(debit, {
        read: async () => {
          throw Error('timeout')
        },
      })
    ).status,
    422,
  )
  assert.deepEqual(await ledger(), before)
})

test('verified receipts honor remembered labels after screenshot recovery', async () => {
  const original = (await ledger()).find((e) => e.reference === '000000000951')
  await invoke(db, 0, 'save_entry', {
    item: { ...original, merchant: 'Corrected Recipient', category: 'Shopping' },
    remember: true,
  })
  const result = await (
    await post(sent.replace('951', '961'), { read: async () => sentAnswer })
  ).json()
  assert.equal(result.status, 'saved')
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
      const result = await (await post(input[key], { read })).json()
      assert.equal(result.status, j ? 'duplicate' : 'saved', key + ': ' + result.message)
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
  assert.equal((await post(text, { read: async () => debitAnswer })).status, 200)
  await Promise.all(jobs)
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
  const result = await (await post(text, { read: async () => debitAnswer })).json()
  assert.equal(result.status, 'review', result.message)
  assert.ok((await ledger()).some((e) => e.app_reference === 'T76543210' && e.amount === 7400))
})

test('vision locates an amount embedded in an unfamiliar receipt line', async () => {
  const input = `Payment Successful
Paid to
Example Snacks
Final bill ₹60 paid in full
28 Nov 2026 at 04:42 pm
UTR: 000000000996`
  const result = await (
    await post(input, { read: async () => ({ ...response, printed_date: '28 Nov 2026' }) })
  ).json()
  assert.equal(result.status, 'review', result.message)
  assert.ok((await ledger()).some((e) => e.reference === '000000000996' && e.amount === 6000))
  assert.equal((await post(input + '\nAnother amount ₹700')).status, 422)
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
  assert.equal((await (await post(input, { read: async () => answer })).json()).status, 'review')
  const full = input.replace(
    'Shop P\nBalance',
    'Shop Pvt\nLtd\nUPI Reference No.\n0000 0000 7896 FE]\nFrom\nBank Alc: Bank of India- 9876',
  )
  const expanded = await (
    await post(full, { read: async () => ({ ...answer, merchant: 'Sample Shop Pvt Ltd' }) })
  ).json()
  assert.equal(expanded.status, 'duplicate', expanded.message)
  const matches = (await ledger()).filter(
    (e) => e.reference === '000000007896' || e.short_reference === '7896',
  )
  assert.equal(matches.length, 1)
  assert.equal(matches[0].merchant, 'Sample Shop Pvt Ltd')
  assert.equal(matches[0].account, 'Bank of India')
})
