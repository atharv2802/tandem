import { parseUPI } from './upi.ts'
import { categories } from './format.ts'

type Result = { status: string; merchant?: string; category?: string; account?: string }
type RecordReceipt = (credential: string, receipt: unknown, tryAI?: boolean) => Promise<Result>

// A phone has a per-member upload token, not a Supabase session JWT.
export async function handleReceipt(
  request: Request,
  record: RecordReceipt,
  classify: (merchant: string) => Promise<string | undefined>,
) {
  const reply = (status: string, code: number, message?: string) =>
    Response.json({ status, message }, { status: code })
  if (request.method !== 'POST') return reply('method_not_allowed', 405)
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization') ?? '')
  if (!match) return reply('unauthorized', 401, 'Check your Tandem phone token.')
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
    return reply('invalid', 415)
  let body
  try {
    const text = await request.text()
    if (text.length > 4096) return reply('invalid', 413)
    body = JSON.parse(text)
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
      if (!parsed)
        return reply(
          'invalid',
          422,
          'Could not verify the UPI receipt. Open the full success screen or add it manually.',
        )
      const { tryAI } = parsed
      const receipt = { ...parsed.receipt, account_label: body.account_label }
      let result = await record(match[1], receipt, tryAI)
      if (result.status === 'classify') {
        const suggestion = await classify(receipt.merchant).catch(() => undefined)
        if (suggestion && categories.includes(suggestion)) {
          receipt.needs_review = receipt.category !== suggestion
          receipt.category = suggestion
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
    const { status } = await record(match[1], body)
    return reply(status, status === 'unauthorized' ? 401 : status === 'invalid' ? 422 : 200)
  } catch {
    return reply('unavailable', 503, 'Could not confirm the payment. Try again.')
  }
}
