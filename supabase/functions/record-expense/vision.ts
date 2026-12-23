import { categories, safePayee } from './format.ts'
import { normalizeDate, parseStamp, parseUPI } from './upi.ts'

export const maxUpload = 5 * 1024 * 1024

export function imageType(image: string) {
  if (
    !image ||
    image.length > maxUpload ||
    image.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image)
  )
    return
  if (image.startsWith('iVBORw0KGgo') && image.length >= 60) return 'image/png'
  if (image.startsWith('/9j/') && image.length >= 60) return 'image/jpeg'
}

export type Vision = {
  read: (text: string, image: string) => Promise<Record<string, unknown> | undefined>
  classify: (merchant: string) => Promise<string | undefined>
  apply: (args: {
    credential: string
    entry_id: string
    source_label: string
    recipient: string
    suggestion: string
  }) => Promise<unknown>
  waitUntil: (task: Promise<void>) => void
}

type Receipt = Exclude<ReturnType<typeof parseUPI>, { error: string }>['receipt']

// The model can only fill a verbatim merchant and suggest a category.
// The ledger keeps the independently verified amount, time, bank and reference.
function verifiedMerchant(
  receipt: Receipt,
  text: string,
  answer: Record<string, unknown> | undefined,
) {
  if (!answer) return
  const { status, direction, amount_inr, merchant, printed_date, time } = answer
  if (
    status !== 'success' ||
    direction !== 'outgoing' ||
    amount_inr !== receipt.amount ||
    typeof printed_date !== 'string' ||
    typeof time !== 'string' ||
    typeof merchant !== 'string' ||
    !safePayee(merchant)
  )
    return
  let day = normalizeDate(printed_date).trim().replace(/,$/, '')
  if (/^\d{1,2} [a-z]{3,9}$/i.test(day)) day += ' ' + receipt.date.slice(0, 4)
  const stamp = parseStamp(day + ' ' + time)
  if (stamp?.date !== receipt.date || stamp.time !== receipt.time) return
  const normalized = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  if (receipt.merchant) {
    if (normalized(merchant) !== normalized(receipt.merchant)) return
  } else {
    const beforeSender = text.split(/^(?:from|debit(?:ed)? from|sender|powered by)\b/im)[0]
    if (!beforeSender.split(/\r?\n/).some((line) => normalized(line) === normalized(merchant)))
      return
  }
  return receipt.merchant || merchant.trim()
}

export async function enrich(
  vision: Vision,
  credential: string,
  entryId: string,
  receipt: Receipt,
  text: string,
  image: string,
  verified: boolean,
) {
  const recipient = verified
    ? receipt.merchant
    : verifiedMerchant(receipt, text, await vision.read(text, image))
  if (!recipient) return
  const category = await vision.classify(recipient).catch(() => undefined)
  const suggestion = category && categories.includes(category) ? category : ''
  if (receipt.merchant && !suggestion) return
  await vision.apply({
    credential,
    entry_id: entryId,
    source_label: receipt.merchant,
    recipient,
    suggestion,
  })
}

// For scattered fields, let vision locate the exact printed date and time.
// Reparse the rearranged OCR so conflicts, amounts and references still use
// the same checks as the fast path.
export async function locatePayment(vision: Vision, text: string, image: string) {
  const source = text.normalize('NFKC').replace(/\r\n?/g, '\n').trim()
  const prices = [...source.matchAll(/(?:₹|\bINR\b|\bRs\.?) *\d[\d,.]*/gi)]
  if (
    prices.length !== 1 ||
    !/^(?:paid to|sent to|debited from|paid successfully|money sent)\b/im.test(source)
  )
    return
  const answer = await vision.read(text, image).catch(() => undefined)
  if (!answer) return
  const { printed_date, time } = answer
  if (
    typeof printed_date !== 'string' ||
    typeof time !== 'string' ||
    !/^\d{1,2}:\d\d(?: *[ap]m)?$/i.test(time)
  )
    return
  const day = printed_date.replace(/,$/, '')
  if (!/^\d{1,2}(?:st|nd|rd|th)? [a-z]{3,9} (?:\d{2}|\d{4})$/i.test(day)) return
  const lines = source.split('\n').map((s) => s.trim())
  const dateIndex = lines.findIndex((line) => line.replace(/,$/, '') === day)
  const timeIndex = lines.indexOf(time)
  if (dateIndex < 0 || timeIndex <= 0 || lines.filter((s) => s === time).length !== 1) return
  lines[dateIndex] = day + ', ' + time
  lines[timeIndex] = ''
  const reordered = lines.join('\n').replace(prices[0][0], '\n' + prices[0][0] + '\n')
  const parsed = parseUPI(reordered)
  if ('error' in parsed) return
  const merchant = verifiedMerchant(parsed.receipt, text, answer)
  if (!merchant) return
  parsed.receipt.merchant = merchant
  parsed.receipt.needs_review = true
  return parsed
}
