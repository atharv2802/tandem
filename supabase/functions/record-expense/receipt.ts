import { parseUPI } from './upi.ts'
import { categories, safePayee } from './format.ts'
import { enrich, imageType, maxUpload, locatePayment, type Vision } from './vision.ts'

type Result = {
  status: string
  merchant?: string
  category?: string
  account?: string
  vision_id?: string
}
type RecordReceipt = (credential: string, receipt: unknown, tryAI?: boolean) => Promise<Result>

// A phone has a per-member upload token, not a Supabase session JWT.
export async function handleReceipt(
  request: Request,
  record: RecordReceipt,
  classify: (merchant: string, extract?: boolean) => Promise<string | undefined>,
  authorize: (credential: string) => Promise<boolean>,
  vision?: Vision,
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
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.length > maxUpload) {
        await reader.cancel()
        return reply(
          'invalid',
          413,
          'Screenshot too large. Convert it to JPEG before Base64 encoding.',
        )
      }
      chunks.push(value)
      size += value.length
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (size > 16384 && typeof body?.receipt_image !== 'string')
      return reply('invalid', 413, 'Receipt text too long.')
  } catch {
    return reply('invalid', 400)
  }
  try {
    if (body && typeof body === 'object' && 'receipt_text' in body) {
      const text = body.receipt_text
      if (typeof text === 'string' && new TextEncoder().encode(text).length > 16384)
        return reply('invalid', 413, 'Receipt text too long.')
      const image =
        typeof body.receipt_image === 'string' ? body.receipt_image.replace(/[\r\n]/g, '') : ''
      if ('receipt_image' in body && (!vision || !imageType(image)))
        return reply(
          'invalid',
          422,
          'Check receipt_image. Base64 encode the PNG or JPEG screenshot.',
        )
      let parsed =
        typeof text === 'string' &&
        Object.keys(body).every(
          (key) => key === 'receipt_text' || key === 'receipt_image' || key === 'account_label',
        ) &&
        (body.account_label === undefined ||
          (typeof body.account_label === 'string' &&
            /^[\p{L} ._-]{1,50}$/u.test(body.account_label))) &&
        parseUPI(text)
      if (!parsed) return reply('invalid', 422, 'Check the receipt_text field in your Shortcut.')
      const locate = vision && image && 'locate' in parsed
      if (locate) parsed = (await locatePayment(vision, text, image)) ?? parsed
      if ('error' in parsed) return reply('invalid', 422, 'Not saved. ' + parsed.error)
      const { tryAI, candidate } = parsed
      const receipt = { ...parsed.receipt, account_label: body.account_label }
      let result = await record(match[1], receipt, !image && tryAI)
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
      if (image && vision && result.vision_id) {
        vision.waitUntil(
          enrich(vision, match[1], result.vision_id, receipt, text, image, !!locate).catch(
            () => {},
          ),
        )
      }
      const message = [
        status === 'saved' ? 'Saved' : 'Saved for review',
        '₹' + receipt.amount,
        merchant,
        image && result.vision_id ? 'Checking category' : category,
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
