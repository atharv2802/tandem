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
T000000000000000000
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
  { picture = image, credential = token, read = async () => response } = {},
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
      read: async (text, photo) => {
        calls.push([text, photo])
        return read()
      },
      classify: async () => 'Food',
      apply: (args) => service('apply_vision', args),
      waitUntil: (task) => jobs.push(task),
    },
  )
}
test('a successful upload saves first, then checks the screenshot without trusting its bank or reference', async () => {
  let finish
  const gate = new Promise((resolve) => {
    finish = resolve
  })
  const result = await post(paid, {
    picture: image.slice(0, 40) + '\r\n' + image.slice(40),
    read: () => gate,
  })
  assert.equal((await result.json()).status, 'review')
  const [entry] = await ledger()
  assert.deepEqual(
    [entry.merchant, entry.amount, entry.paid_at, entry.account, entry.reference],
    ['Example Snacks', 6000, '2026-11-28T16:42:00', '', '000000000871'],
  )
  assert.equal(calls[0][1], image)
  finish(response)
  await Promise.all(jobs)
  assert.equal((await ledger())[0].category, 'Food')
  assert.equal((await (await post(paid)).json()).status, 'duplicate')
  assert.equal(calls.length, 1)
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
  assert.doesNotMatch(JSON.stringify(e), /1234|YES BANK|Different Name|T0000/)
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
    transfer.replace('UTR:', 'Reference missing'),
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

test('model errors or conflicting payment facts leave the verified expense in Review', async () => {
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
    const res = await post(paid.replace('000000000871', ref), {
      read: async () => {
        if (!change) throw Error('unavailable')
        return { ...response, ...change }
      },
    })
    assert.equal((await res.json()).status, 'review')
    await Promise.all(jobs)
    const e = (await ledger()).find((x) => x.reference === ref)
    assert.ok(e.review)
    assert.equal(e.category, 'Uncategorized')
    assert.equal(e.amount, 6000)
  }
})
test('a manual correction while vision is running wins and the shared rule skips future uploads to AI', async () => {
  let finish
  const gate = new Promise((resolve) => {
    finish = resolve
  })
  await post(paid.replace('871', '921'), { read: () => gate })
  const e = (await ledger()).find((x) => x.reference === '000000000921')
  await invoke(db, 0, 'save_entry', {
    item: { ...e, merchant: 'Updated', category: 'Shopping', account: 'Bank of India' },
    remember: true,
  })
  finish(response)
  await Promise.all(jobs)
  const edited = (await ledger()).find((x) => x.id === e.id)
  assert.equal(edited.category, 'Shopping')
  assert.equal(edited.merchant, 'Updated')
  const before = calls.length
  const res = await post(paid.replace('871', '922'))
  assert.match((await res.json()).message, /Updated · Shopping/)
  assert.equal(calls.length, before)
  await invoke(db, 0, 'forget_merchant', { original_label: e.original.toLowerCase() })
})
test('only a current phone may finish a vision request', async () => {
  const credential = await invoke(db, 1, 'phone_token', { issue: true })
  let finish
  const gate = new Promise((resolve) => {
    finish = resolve
  })
  await post(paid.replace('871', '923'), { credential, read: () => gate })
  await invoke(db, 1, 'phone_token', { issue: false })
  finish(response)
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
