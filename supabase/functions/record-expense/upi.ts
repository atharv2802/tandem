import { categories, receiptPattern, payeeLabel, safePayee } from './format.ts'

export type Receipt = {
  success: boolean
  amount: number
  merchant: string
  bank: string
  date: string
  time: string
  transaction_reference?: string
  short_reference?: string
  app_reference?: string
  category: string
  needs_review: boolean
}
export type Parsed =
  { error: string; locate?: boolean } | { receipt: Receipt; candidate?: string; tryAI: boolean }

const merchants: Record<string, string> = {
  parkplus: 'Parking',
  'park+': 'Parking',
  swiggy: 'Food',
  zomato: 'Food',
  'blue tokai': 'Food',
  blinkit: 'Groceries',
  zepto: 'Groceries',
  bigbasket: 'Groceries',
  dmart: 'Groceries',
  uber: 'Transport',
  ola: 'Transport',
  myntra: 'Shopping',
  'indian oil': 'Fuel',
}
const units =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  )
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
// Check OCR digits against the amount in words before recording money.
function words(n: number): string {
  if (n < 20) return units[n]
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + units[n % 10] : '')
  const scale = n >= 1e7 ? 1e7 : n >= 1e5 ? 1e5 : n >= 1000 ? 1000 : 100
  const unit =
    scale === 1e7 ? 'crore' : scale === 1e5 ? 'lakh' : scale === 1000 ? 'thousand' : 'hundred'
  return words(Math.floor(n / scale)) + ' ' + unit + (n % scale ? ' ' + words(n % scale) : '')
}

function parseAmount(value: string, spelled?: string) {
  const digits = /^(\d{1,9}|\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(
    value.replace(/^\D+/, ''),
  )
  if (!digits) return
  const rupees = Number(digits[1].replaceAll(',', ''))
  const paise = Number((digits[2] ?? '').padEnd(2, '0'))
  if (rupees > 999999999 || (!rupees && !paise)) return
  if (spelled) {
    const printed = spelled
      .toLowerCase()
      .replace(/[- ]+/g, ' ')
      .replace(/\band /g, '')
      .replace(/^rupee /, 'rupees ')
    if (
      printed !==
      'rupees ' + words(rupees) + (paise ? ' ' + words(paise) + ' paise' : '') + ' only'
    )
      return
  } else if (/[·•]/.test(value)) return
  return (rupees * 100 + paise) / 100
}

const months =
  'january february march april may june july august september october november december'.split(' ')
function monthNumber(name: string) {
  const text = name.toLowerCase()
  return months.findIndex((v) => v === text || v.slice(0, 3) === text) + 1
}

export function parseStamp(stamp: string) {
  const clock = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?/i.exec(stamp)
  const parts =
    /\b(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[ /-]([a-z]{3,9}|\d{1,2})[ ,/-]+(\d{4}))\b/i.exec(stamp)
  if (!clock || !parts) return
  const [, h, m, s, period] = clock
  const year = Number(parts[1] ?? parts[6]),
    day = Number(parts[3] ?? parts[4])
  const monthText = parts[2] ?? parts[5]
  const month = Number(monthText) || monthNumber(monthText)
  if (
    (period ? +h < 1 || +h > 12 : +h > 23) ||
    +m > 59 ||
    Number(s) > 59 ||
    month < 1 ||
    month > 12 ||
    year < 1900 ||
    day < 1 ||
    day > new Date(Date.UTC(year, month, 0)).getUTCDate()
  )
    return
  const pad = (n: number) => String(n).padStart(2, '0')
  const hour = period ? (+h % 12) + (period.toLowerCase() === 'pm' ? 12 : 0) : +h
  return { date: year + '-' + pad(month) + '-' + pad(day), time: pad(hour) + ':' + m }
}

// The immediate confirmation screen can omit the year, currency sign and all but
// four reference digits. Only accept that combination in this exact context.
const summaryPattern =
  /^((?:₹|INR|Rs\.?)? *\d[\d,.]*)\n(?:(?:Paid|Sent) Successfully[.! ✓✔✅\uFE0F]*\n)?(\d{1,2} [a-z]{3,9}),? +(\d{1,2}:\d{2} *[ap]m) *[•·.-]? *Ref\.? *No\.? *:? *(\d{4})$/im

function recentStamp(day: string, time: string, now: Date) {
  const india = now.getTime() + 330 * 60000
  for (const instant of [india, india - 86400000]) {
    const date = new Date(instant).toISOString().slice(0, 10)
    const stamp = day + ' ' + date.slice(0, 4) + ', ' + time
    if (parseStamp(stamp)?.date === date) return stamp
  }
}

function summaryMerchant(details: string) {
  const block =
    /^\n(?:(?:[A-Z]{1,2})\n)?([^\n]+)(?:\n(Ltd\.?|Limited))?(?:\n[Vv⌄⌃])?\n(?:Balance\b|UPI Ref)/i.exec(
      details,
    )
  if (!block) return ''
  const name = [block[1], block[2]].filter(Boolean).join(' ')
  return safePayee(name) ? name : ''
}

export function normalizeDate(text: string) {
  return text.replace(
    /\b(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9}) (\d{2}|\d{4})\b/gi,
    (match, day, month, year) =>
      monthNumber(month) ? day + ' ' + month + ' ' + (year.length === 2 ? '20' : '') + year : match,
  )
}

// A debit line sometimes repeats the amount with the rupee sign read as a dot.
// Only merge an exact pair on opposite sides of the debit heading.
function paymentFields(text: string) {
  let input = normalizeDate(text)
    .replace(/^(?:date & time|transaction date) *:?\n/gim, '')
    .replace(/(\d{1,2} [a-z]{3,9} \d{4}),\n(?=\d{1,2}:)/gi, '$1, ')
    .replace(/^Transaction ID(?=[ :.\n]+\d{12}\b)/gim, 'UPI Transaction ID')
    .replace(/^Bank A[\/l]c *: */gim, '')
  if (/^Banking Name *:?\n/im.test(input) && !/^Paid to\b/im.test(input)) {
    input = input
      .replace(/^Paid$/im, 'Payment successful')
      .replace(/^Banking Name *:?\n/im, 'Paid to\n')
      .replace(/^R(?=\d[\d,]*\.\d{2}$)/gim, '₹')
  }
  const debit = input.search(/^Debited from\b/im)
  const amounts = [...input.matchAll(/^[₹·•] *(\d[\d,.]*)$/gm)]
  if (
    amounts.length === 2 &&
    amounts[0].index < debit &&
    amounts[1].index > debit &&
    amounts[0][1] === amounts[1][1] &&
    /^Paid to\b/im.test(input)
  ) {
    input = input.slice(0, amounts[1].index) + input.slice(amounts[1].index + amounts[1][0].length)
    input = input.replace(/^[·•](?= *\d[\d,.]*$)/m, '₹')
  }
  return input
}

// The payer only captures completed payments, so a missing success heading is
// fine. A receipt that says otherwise waits in Review.
export const unpaid = {
  error: 'The receipt mentions a pending, failed or incoming payment. Check it before saving.',
}
const unpaidPattern =
  /\b(?:pending|processing|failed|declined|received|refunded|reversed|cancelled|canceled|unsuccessful|credited|refund|in progress|awaiting|collect request|payment request|requested money|request received|not\s+(?:(?:transaction|payment)\s+)?(?:success(?:ful)?|paid|sent|completed)|unsent|unsuccessfully|denied|rejected|on hold|incomplete|did not go through)\b/i

// Private screens never leave this function.
export function screenReceipt(text: string) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return
  const raw = text
    .normalize('NFKC')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .split('\n')
    .map((line) => line.trim().replace(/[ \t]+/g, ' '))
    .filter(Boolean)
    .join('\n')
  if (
    /\b(?:otp|pin|passcode|password|sign in|log in|login|verification code|one.time password)\b/i.test(
      raw,
    )
  )
    return
  return raw
}

// Accept raw OCR and the earlier pre-filtered text. Drop all unrelated lines.
// A status or payment identifier hidden in a footer must not override conflicting evidence.
export function parseUPI(text: string, now = new Date()): Parsed {
  const amountError = {
    error: 'Could not verify the amount. Show the full amount or add manually.',
  }
  const stampError = { error: 'Show the payment date and time together on the receipt.' }
  const referenceError = {
    error: 'Show the transaction ID, 12-digit UPI reference or UTR.',
  }
  const conflict = { error: 'Found conflicting details. Capture just one payment or add manually.' }
  const raw = screenReceipt(text)
  if (raw === undefined)
    return { error: 'This looks like a private screen. Capture only the receipt.' }
  if (unpaidPattern.test(raw)) return unpaid

  // Keep a labelled app ID separate from the numeric UTR, even when both appear.
  const ids = [
    ...raw.matchAll(
      /^(?:[\w.-]+ )?(?:transaction|txn) id *[:.]? *(?:\n *)?([a-z0-9][a-z0-9-]{7,47})(?: +copy)?$/gim,
    ),
  ].filter((m) => /[a-z]/i.test(m[1]) && /\d/.test(m[1]))
  if (ids.length > 1) return conflict
  const appId = ids[0]?.[1].toUpperCase()
  const summary = summaryPattern.exec(raw)
  let normalized = raw
  let summaryName = ''
  if (summary) {
    const [header, value, day, time] = summary
    // A bare status-bar number could be the battery percentage. Require a
    // text heading immediately above an amount that lost its currency sign.
    if (/^\d/.test(value) && !/(?:^|\n)\p{L}[\p{L} ]{1,40}\n$/u.test(raw.slice(0, summary.index)))
      return amountError
    const stamp = recentStamp(day, time, now)
    if (!stamp)
      return {
        error:
          'Receipt has no year. Capture a payment from today or yesterday, or open its history.',
      }
    summaryName = summaryMerchant(raw.slice(summary.index + header.length))
    normalized = raw
      .replace(header, 'Amount: ' + value + '\nPaid Successfully\n' + stamp)
      // The copy icon can be read as a separate letter after three groups.
      .replace(/^(UPI Reference No\.?\n\d{4} \d{4} \d{4}) [I|]$/gim, '$1')
  }
  // Some apps print the amount and recipient together. Isolate the amount before matching.
  const input = paymentFields(appId ? normalized.replace(ids[0][0], '') : normalized)
    .replace(/^((?:transaction|payment) successful) (?=\d{1,2}:)/gim, '$1\n')
    .replace(/^UPI transaction details:?$/gim, 'Transaction details')
    .replace(/^(?:payment|transaction) status *: *success(?:ful)?$/gim, 'Transaction successful')
    .replace(
      /^((?:you )?(?:paid|sent) (?:₹|INR|Rs\.?) *[\d,.]+) to (.+)$/gim,
      '$1\nRecipient details: $2',
    )
    .replace(/^(?:total amount|amount debited|transaction amount) *: */gim, 'Amount: ')
    .replace(/^(?:date & time|payment date) *: */gim, 'Date: ')
    .replace(
      /^(?:UPI transaction reference|UPI reference ID|UPI ref\.? no\.?) *: */gim,
      'UPI Ref No: ',
    )
  const fields: Record<string, string> = {}
  const banks: string[] = []
  const maskedBanks: string[] = []
  for (const match of input.matchAll(receiptPattern)) {
    if (match.groups!.bank) {
      const labels = match.groups!.mask ? maskedBanks : banks
      labels.push(match.groups!.bank.trim())
      continue
    }
    const name = Object.keys(match.groups!).find((k) => match.groups![k] !== undefined)!
    if (fields[name]) {
      if (name === 'amount')
        return { error: 'Found multiple amounts. Capture one payment or add manually.' }
      if (name === 'reference')
        return { error: 'Found multiple UPI references. Capture one payment.' }
      if (name === 'stamp') return { error: 'Found multiple payment times. Capture one payment.' }
      return conflict
    }
    fields[name] = match[0].trim().replace(/\s+/g, ' ')
  }
  // A partner bank in the footer can appear alongside the actual account.
  const accounts = maskedBanks.length ? maskedBanks : banks
  const bank =
    accounts.length === 1 && (maskedBanks.length || (!summary && !/^Powered by\b/im.test(input)))
      ? accounts[0]
      : ''
  const { success = '', reference, stamp, payee = '', hint = '' } = fields
  const hasDebit = /^(?:paid|sent) to\b/i.test(payee) && /^debited from\b/im.test(input)
  if (!reference && !summary && !appId)
    return /\bRef\.? *No\.? *:? *\d{4}$/im.test(raw)
      ? { ...referenceError, locate: true }
      : referenceError
  if (
    !fields.amount ||
    /^[tR'’] *\d[\d,.]{0,14}$/im.test(input) ||
    (hasDebit && /^\d[\d,.]{0,10}$/m.test(input.slice(input.search(/^(?:paid|sent) to\b/im))))
  )
    return { ...amountError, locate: true }
  // Do not combine the phone's status-bar clock with an unrelated date below it.
  if (!stamp) return { ...stampError, locate: true }
  if (/^\d{1,2}:\d{2}\n\d{1,2}[ /-]/.test(input) && /^\d{1,2}:/.test(stamp)) return stampError
  const amount = parseAmount(fields.amount, fields.words)
  const paid = parseStamp(stamp)
  if (!paid) return stampError
  if (!amount) return amountError
  // Reject additional or partially read monetary evidence, even on an unrecognised line.
  const remainder = input.replace(receiptPattern, '')
  if (
    /(?:₹|\bINR\b|\bRs\.?)\s*[\d.,]|^(?:amount|you paid|rupees?|[·•] *\d|R\d+\.\d{2}$)/im.test(
      remainder,
    ) ||
    /(?:₹|\bINR\b|\bRs\.?)\s*[\d.,]/i.test(payee)
  )
    return amountError
  if (/^(?:UPI (?:ref|transaction|txn)|UTR\b|RRN\b|bank reference)/im.test(remainder))
    return { error: 'Found another possible UPI reference. Capture one payment or add manually.' }
  const ref = reference?.replace(/\D/g, '')
  if (ref && (/^0{12}$/.test(ref) || (summary && !ref.endsWith(summary[4])))) return referenceError
  if (
    summary &&
    (/^Ref\.? *No\b/im.test(remainder) || /\bRef\.? *No\.? *: *\d{4}\b/im.test(remainder))
  )
    return conflict

  // A looser recipient label can contain a store/branch description. Pass only
  // that candidate, never the full line, sender block, amount or identifiers.
  const descriptions = [
    ...input.matchAll(
      /^(?:merchant(?: name| details)?|recipient details|payee name|payment made to|beneficiary name)(?: *[:=-] *|\n| )([^\n]{1,120})$/gim,
    ),
  ]
  if (descriptions.length > 1) return conflict
  const description = descriptions[0]?.[1]?.trim()
  const label = summary ? summaryName : payee.replace(new RegExp('^' + payeeLabel, 'i'), '').trim()
  if (
    !label &&
    !/paid successfully|money sent/i.test(success) &&
    !/^(?:(?:you )?paid |sent )/i.test(fields.amount) &&
    !(description && /^payment success/i.test(success))
  )
    return { error: 'Show who you paid on the full payment receipt.' }
  const coded = /^q\d{5,16} [a-z]{2,10}$/i.test(label)
  const merchant = coded || safePayee(label) ? label : ''
  const candidate = !merchant && description && safePayee(description) ? description : undefined
  const categoryHint = categories.find((cat) =>
    hint
      .toLowerCase()
      .replace(/ edit$/i, '')
      .endsWith(cat.toLowerCase()),
  )
  const recipient = merchant || candidate || ''
  const key = recipient.toLowerCase()
  const known = Object.hasOwn(merchants, key) ? merchants[key] : undefined
  const receipt = {
    success: true,
    amount,
    merchant: known ? recipient : merchant,
    bank,
    ...paid,
    ...(ref ? { transaction_reference: ref } : summary ? { short_reference: summary[4] } : {}),
    ...(appId && { app_reference: appId }),
    category: known ?? categoryHint ?? 'Uncategorized',
    needs_review: !!summary || !known,
  }
  return {
    receipt,
    candidate,
    tryAI: !summary && !known && !coded && Boolean(merchant || candidate),
  }
}
