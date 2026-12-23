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
  read: (
    text: string,
    image: string,
    retry: boolean,
  ) => Promise<Record<string, unknown> | undefined>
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

// Never use a model-supplied reference or bank. Both come from labelled receipt text.
function verifiedMerchant(receipt: Receipt, text: string, merchant: string) {
  const normalized = (s: string) =>
    s
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.{3}$/, '')
      .toLowerCase()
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
  recipient: string,
) {
  if (!safePayee(recipient)) return
  const category = await vision.classify(recipient).catch(() => undefined)
  const suggestion = category && categories.includes(category) ? category : ''
  if (!suggestion) return
  await vision.apply({
    credential,
    entry_id: entryId,
    source_label: recipient,
    recipient,
    suggestion,
  })
}

// Repair only the OCR around a candidate. The model must independently
// confirm the outgoing payment, amount, timestamp and payee before we save it.
function repairFields(text: string) {
  let source = text
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .trim()
    .replace(
      /^[<←+ -]*(paid successfully|sent successfully|transaction successful|payment successful)[ ✓✔✅•·V\uFE0F]*(?=$|\d{1,2} [a-z])/gim,
      '$1\n',
    )
    .replace(/^(amount *:?\n)(\d[\d,.]*)[•✓✔✅](?=\nrupees? )/gim, '$1$2')
    .replace(/^(UPI Reference No\.?\n\d{4} \d{4} \d{4}) [a-z]{1,2}\]$/gim, '$1')
    .replace(/^(?<!\bid[:. ]?\n)[tR'’·•] *(\d[\d,.]{0,14})$/gim, '₹$1')
  // A pair of bare numbers is useful only across a labelled debit.
  const paid = source.search(/^(?:paid|sent) to\b/im)
  const debit = source.search(/^debited from\b/im)
  if (paid >= 0 && debit > paid) {
    const prices = [...source.matchAll(/^₹? *(\d[\d,.]{0,10})$/gm)].filter((m) => m.index > paid)
    if (prices.length === 2 && prices[0].index < debit && prices[1].index > debit) {
      if (prices[0][1] !== prices[1][1]) return
      source =
        source.slice(0, prices[0].index) +
        '₹' +
        prices[0][1] +
        source.slice(prices[0].index + prices[0][0].length, prices[1].index) +
        source.slice(prices[1].index + prices[1][0].length)
    }
  }
  return source
}

// Use only values that the model can point to in the original text. Recheck
// the rearranged fields for extra amounts, timestamps and references.
function scatteredFields(source: string, price: string, day: string, time: string) {
  const lines = source.split('\n').map((s) => s.trim())
  const dateIndex = lines.findIndex((line) => line.replace(/,$/, '') === day)
  const timeIndex = lines.indexOf(time)
  if (dateIndex >= 0 && timeIndex > 0 && lines.filter((s) => s === time).length === 1) {
    lines[dateIndex] += ' ' + time
    lines[timeIndex] = ''
  }
  return parseUPI(lines.join('\n').replace(price, '\n' + price + '\n'))
}

export async function readPayment(vision: Vision, text: string, image: string) {
  const invalid = {
    error: 'Could not verify this payment. Show the complete receipt or add it manually.',
  }
  const source = repairFields(text)
  if (!source) return invalid

  // Screen out private or conflicting captures before sending anything to AI.
  const evidence = parseUPI(source)
  const parsed = 'provisional' in evidence ? evidence.provisional : evidence
  const prices = [...source.matchAll(/(?:₹|\bINR\b|\bRs\.?) *\d[\d,.]*/gi)]
  if (
    'error' in parsed &&
    (!('locate' in parsed) ||
      prices.length !== 1 ||
      !/^(?:paid to|sent to|debited from|paid successfully|money sent)\b/im.test(source) ||
      !/\b\d{1,2}:\d\d\b/.test(source) ||
      !/\b\d{1,2}(?:st|nd|rd|th)? [a-z]{3,9} (?:\d{2}|\d{4})\b/i.test(source))
  )
    return parsed

  for (const retry of [false, true]) {
    const answer = await vision.read(text, image, retry).catch(() => undefined)
    if (!answer) continue
    const { status, direction, merchant, amount_inr, printed_date, time } = answer
    if (status === 'failed' || status === 'pending' || direction === 'incoming') return invalid
    if (
      status !== 'success' ||
      direction !== 'outgoing' ||
      typeof merchant !== 'string' ||
      !merchant.trim() ||
      typeof printed_date !== 'string' ||
      !printed_date.trim() ||
      typeof time !== 'string' ||
      !/^\d{1,2}:\d\d(?: *[ap]m)?$/i.test(time) ||
      typeof amount_inr !== 'number' ||
      !Number.isFinite(amount_inr)
    )
      continue

    const printedDay = printed_date.trim().replace(/,$/, '')
    const match =
      'error' in parsed ? scatteredFields(source, prices[0][0], printedDay, time) : parsed
    if (!match || 'error' in match) return invalid
    const receipt = match.receipt
    let day = normalizeDate(printedDay)
    if (/^\d{1,2} [a-z]{3,9}$/i.test(day)) day += ' ' + receipt.date.slice(0, 4)
    const stamp = parseStamp(day + ' ' + time)
    if (
      amount_inr !== receipt.amount ||
      stamp?.date !== receipt.date ||
      stamp.time !== receipt.time
    )
      return invalid
    if (!safePayee(merchant) && !/^q\d{5,16} [a-z]{2,10}$/i.test(merchant)) return invalid
    const recipient = verifiedMerchant(receipt, text, merchant)
    if (!recipient) return invalid
    return { ...match, receipt: { ...receipt, amount: amount_inr, ...stamp, merchant: recipient } }
  }
  return { error: 'Could not read the screenshot after two attempts. Try again or add manually.' }
}
