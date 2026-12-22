import { parseUPI } from './upi.ts'
import { categories, safePayee } from './format.ts'

type Result = { status: string; merchant?: string; category?: string; account?: string }
type RecordReceipt = (credential: string, receipt: unknown, tryAI?: boolean) => Promise<Result>

// A phone has a per-member upload token, not a Supabase session JWT.
export async function handleReceipt(
  request: Request,
  record: RecordReceipt,
  classify: (merchant: string, extract?: boolean) => Promise<string | undefined>,
  authorize: (credential: string) => Promise<boolean>,
) {
  const reply = (status: string, code: number, message?: string) =>
    Response.json({ status, message }, { status: code, headers: { 'Cache-Control': 'no-store' } })
  if (request.method !== 'POST') return reply('method_not_allowed', 405)
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization') ?? '')
  if (!match) return reply('unauthorized', 401, 'Check your Tandem phone token.')
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    return reply('invalid', 415)
  try {
    if (!(await authorize(match[1])))
      return reply('unauthorized', 401, 'Check your Tandem phone token.')
  } catch {
    return reply('unavailable', 503, 'Unable to verify the phone. Try again.')
  }
  let body
  try {
    const reader = request.body?.getReader()
    if (!reader) return reply('invalid', 400)
    const bytes = new Uint8Array(16384)
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.length > bytes.length) {
        await reader.cancel()
        return reply('invalid', 413, 'Receipt too long. Capture only the payment details.')
      }
      bytes.set(value, size)
      size += value.length
    }
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
  } catch {
    return reply('invalid', 400)
  }
  try {
    if (body && typeof body === 'object' && 'receipt_text' in body) {
      const parsed =
        typeof body.receipt_text === 'string' &&
        Object.keys(body).every((key) => key === 'receipt_text' || key === 'account_label') &&
        (body.account_label === undefined ||
          (typeof body.account_label === 'string' &&
            /^[\p{L} ._-]{1,50}$/u.test(body.account_label))) &&
        parseUPI(body.receipt_text)
      if (!parsed) return reply('invalid', 422, 'Check the receipt_text field in your Shortcut.')
      if ('error' in parsed) return reply('invalid', 422, 'Not saved. ' + parsed.error)
      const { tryAI, candidate } = parsed
      const receipt = { ...parsed.receipt, account_label: body.account_label }
      let result = await record(match[1], receipt, tryAI)
      if (result.status === 'classify') {
        if (candidate) {
          const answer = await classify(candidate, true).catch(() => undefined)
          if (answer) {
            // Model output can only select existing payee text and an allowed category.
            const [name, category] = answer.split('\n')
            if (safePayee(name) && candidate.includes(name)) {
              receipt.merchant = name
              if (categories.includes(category)) receipt.category = category
            }
          }
        } else if (safePayee(receipt.merchant)) {
          const suggestion = await classify(receipt.merchant).catch(() => undefined)
          if (suggestion && categories.includes(suggestion)) {
            receipt.needs_review = receipt.category !== suggestion
            receipt.category = suggestion
          }
        }
        result = await record(match[1], receipt, false)
      }
      const { status, merchant, category, account } = result
      if (status === 'unauthorized') return reply(status, 401, 'Check your Tandem phone token.')
      if (status === 'duplicate')
        return reply(status, 200, 'Already recorded. Check Review if the amount differs.')
      if (status !== 'saved' && status !== 'review')
        return reply('invalid', 422, 'Payment not saved. Check the receipt.')
      const message = [
        status === 'saved' ? 'Saved' : 'Saved for review',
        '₹' + receipt.amount,
        merchant,
        category,
        account,
      ]
        .filter(Boolean)
        .join(' · ')
      return reply(status, 200, message)
    }
    // Keep the original dictionary shortcut. Never forward an arbitrary OCR body to SQL.
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      typeof body.success !== 'boolean' ||
      Object.keys(body).some(
        (k) =>
          ![
            'success',
            'amount',
            'merchant',
            'category',
            'bank',
            'date',
            'time',
            'transaction_reference',
            'needs_review',
            'account_label',
          ].includes(k),
      ) ||
      Object.values(body).some(
        (v) =>
          v !== null &&
          (typeof v === 'object' ||
            (typeof v === 'string' && (v.length > 120 || /[\r\n]/.test(v)))),
      )
    )
      return reply('invalid', 422)
    const { status } = await record(match[1], body)
    return reply(status, status === 'unauthorized' ? 401 : status === 'invalid' ? 422 : 200)
  } catch {
    return reply('unavailable', 503, 'Could not confirm the payment. Try again.')
  }
}
