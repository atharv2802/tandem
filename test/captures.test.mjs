import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, invoke, people } from '../local/db.mjs'
const db = await createDb()
after(() => db.close())
const credential = await invoke(db, 0, 'phone_token', { issue: true })
const service = (name, args) => invoke(db, -1, name, args, 'service_role')
const ledger = () => invoke(db, 0, 'ledger')
const image =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const upload = {
  credential,
  ocr: 'Paid to Sample Shop',
  photo: image,
  account_label: null,
  draft: { merchant: 'Sample Shop' },
}
const item = {
  merchant: 'Lunch',
  amount: 4900,
  paid_at: '2026-11-12T14:05',
  kind: 'Expense',
  category: 'Food',
  account: '',
  reference: '000000000111',
}
test('only a verified phone queues, only the household sees, only the payer resolves', async () => {
  await assert.rejects(invoke(db, 0, 'enqueue_capture', upload))
  assert.equal(await service('enqueue_capture', { ...upload, credential: 'bad' }), null)
  const capture_id = await service('enqueue_capture', upload)
  const data = await ledger()
  assert.equal(data.captures.length, 1)
  assert.equal(data.entries.length, 0)
  assert.doesNotMatch(JSON.stringify(data), /iVBOR|Paid to Sample/)
  await assert.rejects(invoke(db, 2, 'capture_image', { capture_id }))
  assert.equal(await invoke(db, 1, 'capture_image', { capture_id }), image)
  const args = { capture_id, item }
  await assert.rejects(invoke(db, 0, 'resolve_capture', args))
  await service('finish_capture', {
    capture_id,
    attempt_no: 1,
    receipt: null,
    failure: 'Check amount',
  })
  await assert.rejects(invoke(db, 1, 'resolve_capture', args))
  await assert.rejects(invoke(db, 1, 'resolve_capture', { capture_id, item: null }))
  assert.equal(await service('retry_capture', { capture_id, actor: people[1] }), null)
  const job = await service('retry_capture', { capture_id, actor: people[0] })
  assert.equal(job.attempt, 2)
  assert.equal(job.photo, image)
  assert.equal(await service('retry_capture', { capture_id, actor: people[0] }), null)
  await service('finish_capture', { capture_id, attempt_no: 1, receipt: null, failure: 'Late' })
  assert.equal((await ledger()).captures[0].reason, null)
  await service('finish_capture', {
    capture_id,
    attempt_no: 2,
    receipt: null,
    failure: 'Try manually',
  })
  await invoke(db, 0, 'resolve_capture', args)
  await assert.rejects(invoke(db, 0, 'resolve_capture', args))
  assert.equal((await ledger()).entries.length, 1)
  assert.equal(await invoke(db, 0, 'capture_image', { capture_id }), null)
})
test('abandoned workers become recoverable, duplicate edits roll back, discard erases inputs', async () => {
  const capture_id = await service('enqueue_capture', upload)
  await db.exec("update tandem.captures set started_at=now()-interval '3 minutes'")
  assert.match((await ledger()).captures[0].reason, /interrupted/)
  await assert.rejects(invoke(db, 0, 'resolve_capture', { capture_id, item }), { code: '23505' })
  assert.equal((await ledger()).captures.length, 1)
  await invoke(db, 0, 'resolve_capture', { capture_id, item: null })
  assert.equal((await ledger()).captures.length, 0)
  assert.equal(await invoke(db, 0, 'capture_image', { capture_id }), null)
  assert.equal((await ledger()).entries.length, 1)
})

import { processCapture } from '../supabase/functions/record-expense/capture.ts'
test('an explicit retry on conflicting amounts can suggest only a visible amount and never books it', async () => {
  const ocr = 'Paid Successfully\n₹38\n₹10\nTo\nShop'
  const capture_id = await service('enqueue_capture', { ...upload, ocr })
  const finish = (args) => service('finish_capture', args)
  await finish({ capture_id, attempt_no: 1, receipt: null, failure: 'Check amount' })
  for (const amount of [38, 900]) {
    const job = await service('retry_capture', { capture_id, actor: people[0] })
    const read = async () => ({ status: 'success', direction: 'outgoing', amount_inr: amount })
    assert.equal(await processCapture({ finish, read }, capture_id, job), 'failed')
    const state = await ledger()
    assert.equal(state.captures[0].reason.includes('₹38'), amount === 38)
    assert.doesNotMatch(state.captures[0].reason, /900/)
    assert.equal(state.entries.length, 1)
  }
  await invoke(db, 0, 'resolve_capture', { capture_id, item: null })
})

test('a remembered merchant matches other spellings, and one correction is kept per shop', async () => {
  let next = 500
  const pay = async (merchant) => {
    const reference = String(++next).padStart(12, '0')
    const receipt = {
      success: true,
      amount: 45,
      merchant,
      category: 'Uncategorized',
      bank: '',
      date: '2026-12-12',
      time: '10:15',
      transaction_reference: reference,
      needs_review: true,
    }
    const outcome = await service('record_expense', { credential, receipt })
    return { outcome, entry: (await ledger()).entries.find((e) => e.reference === reference) }
  }
  const remember = (entry, merchant) =>
    invoke(db, 0, 'save_entry', { item: { ...entry, merchant, category: 'Food' }, remember: true })
  await remember((await pay('PAPER_LANTERN_&_SONS')).entry, 'Paper Lantern')
  for (const label of ['Paper Lantern and Sons', 'paper-lantern & sons.', 'PAPERLANTERN&SONS']) {
    const { outcome, entry } = await pay(label)
    assert.equal(outcome, 'saved', label)
    assert.equal(entry.merchant, 'Paper Lantern')
    assert.equal(entry.category, 'Food')
  }
  for (const label of ['Paper Lantern', 'Paper Lantern and Sons 2'])
    assert.equal((await pay(label)).outcome, 'review', label)

  await remember((await pay('Paper Lantern And Sons')).entry, 'Lantern Shop')
  const rules = (await ledger()).rules.filter((r) => /lantern/i.test(r.label))
  assert.deepEqual(
    rules.map((r) => r.name),
    ['Lantern Shop'],
  )
  // Letters from other scripts stay distinct, including their vowel signs.
  await remember((await pay('राम स्टोर')).entry, 'Ram Store')
  assert.equal((await pay('राम-स्टोर')).outcome, 'saved')
  assert.equal((await pay('रम स्टोर')).outcome, 'review')
  // A label made only of symbols identifies nobody.
  await remember((await pay('...')).entry, 'Dots')
  assert.equal((await pay('---')).outcome, 'review')
})

test('a failed receipt remembers its printed label, and a known merchant arrives filled in', async () => {
  let next = 600
  const fail = async (merchant) => {
    const capture_id = await service('enqueue_capture', { ...upload, draft: { merchant } })
    const failure = 'Check amount'
    await service('finish_capture', { capture_id, attempt_no: 1, receipt: null, failure })
    return (await ledger()).captures.find((c) => c.id === capture_id)
  }
  const resolve = (capture, merchant, remember) => {
    const reference = String(++next).padStart(12, '0')
    const args = { capture_id: capture.id, item: { ...item, merchant, reference }, remember }
    return invoke(db, 0, 'resolve_capture', args)
  }
  const rules = async (name) => (await ledger()).rules.filter((r) => r.name === name)

  const first = await fail('HARBOUR_BOOKS')
  assert.equal(first.rule, null)
  await resolve(first, 'Harbour Books & Tea', true)
  assert.deepEqual(
    (await rules('Harbour Books & Tea')).map((r) => r.label),
    ['harbour_books'],
  )
  const known = await fail('Harbour Books')
  assert.equal(known.rule.name, 'Harbour Books & Tea')
  assert.equal(known.rule.category, 'Food')
  await resolve(known, 'One-off name', false)
  assert.equal((await rules('One-off name')).length, 0)
  assert.equal((await rules('Harbour Books & Tea')).length, 1)

  // Without a readable label, remember what the payer typed.
  await resolve(await fail(''), 'Corner Bakery', true)
  assert.equal((await fail('corner bakery')).rule.name, 'Corner Bakery')
  // A page opened before this release sends no choice.
  await resolve(await fail('Quiet Shop'), 'Quiet Shop')
  assert.equal((await rules('Quiet Shop')).length, 0)
  await assert.rejects(resolve(await fail('Bad Amount'), '', true))
  assert.equal((await rules('')).length, 0)
})

test('each captured payment is announced once, only to phones of the other person', async () => {
  const phone = (n) => 'https://web.push.apple.com/' + n
  const secrets = { p256dh: 'a', auth: 'b' }
  const news = () => service('take_news')
  const pay = (reference) =>
    service('record_expense', {
      credential,
      receipt: {
        ...{ success: true, amount: 1234.5, merchant: 'Sample Shop', category: 'Food', bank: '' },
        ...{ date: '2026-11-13', time: '10:00', transaction_reference: reference },
        needs_review: false,
      },
    })
  await news()
  await pay('000000000901')
  assert.deepEqual(await news(), []) // nobody is listening, and it is not kept for later
  await invoke(db, 0, 'save_device', { address: phone('kabir'), secrets })
  await invoke(db, 1, 'save_device', { address: phone('mira'), secrets })
  assert.deepEqual(await news(), [])
  assert.equal(await pay('000000000902'), 'saved')
  assert.equal(await pay('000000000902'), 'duplicate')
  assert.deepEqual(await news(), [
    {
      ...{ name: 'Kabir', amount: 123450, merchant: 'Sample Shop' },
      device: { endpoint: phone('mira'), keys: secrets },
    },
  ])
  assert.deepEqual(await news(), [])
  // An expense typed in by hand stays quiet.
  await invoke(db, 0, 'save_entry', {
    item: { ...item, original: '', reference: '000000000903' },
    remember: false,
  })
  assert.deepEqual(await news(), [])
  // Only its owner can turn a phone off, and a phone follows whoever signs in.
  await invoke(db, 0, 'save_device', { address: phone('mira'), secrets: null })
  await pay('000000000904')
  assert.equal((await news()).length, 1)
  await invoke(db, 0, 'save_device', { address: phone('mira'), secrets })
  await pay('000000000905')
  assert.deepEqual(await news(), [])
  await service('drop_device', { address: phone('mira') })
  await invoke(db, 0, 'save_device', { address: phone('kabir'), secrets: null })
  assert.equal((await db.query('select * from tandem.devices')).rows.length, 0)
  const elsewhere = { address: 'https://web.push.apple.com.example.com/x', secrets }
  await assert.rejects(invoke(db, 0, 'save_device', elsewhere))
  await assert.rejects(invoke(db, 2, 'save_device', { address: phone('x'), secrets }))
  await assert.rejects(invoke(db, 0, 'take_news'))
  await assert.rejects(invoke(db, 0, 'drop_device', { address: phone('mira') }))
})
