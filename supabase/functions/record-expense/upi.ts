import { categories, receiptPattern, payeeLabel, safePayee } from './format.ts'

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

function parseStamp(stamp: string) {
  const clock = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?/i.exec(stamp)
  const parts =
    /\b(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[ /-]([a-z]{3,9}|\d{1,2})[ ,/-]+(\d{4}))\b/i.exec(stamp)
  if (!clock || !parts) return
  const [, h, m, s, period] = clock
  const year = Number(parts[1] ?? parts[6]),
    day = Number(parts[3] ?? parts[4])
  const monthText = (parts[2] ?? parts[5]).toLowerCase()
  const months =
    'january february march april may june july august september october november december'.split(
      ' ',
    )
  const month =
    Number(monthText) || months.findIndex((v) => v === monthText || v.slice(0, 3) === monthText) + 1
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

// Accept raw OCR and the earlier pre-filtered text. Drop all unrelated lines.
// A status or payment identifier hidden in a footer must not override conflicting evidence.
export function parseUPI(text: string) {
  const statusError = { error: 'Open the full receipt for a successful outgoing payment.' }
  const amountError = {
    error: 'Could not verify the amount. Show the full amount or add manually.',
  }
  const stampError = { error: 'Show the payment date and time together on the receipt.' }
  const referenceError = {
    error: 'Expand payment details to show the 12-digit UPI reference or UTR.',
  }
  const conflict = { error: 'Found conflicting details. Capture just one payment or add manually.' }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return statusError
  const raw = text
    .normalize('NFKC')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .split('\n')
    .map((line) => line.trim().replace(/[ \t]+/g, ' '))
    .filter(Boolean)
    .join('\n')
  if (
    !raw ||
    /\b(?:pending|processing|failed|declined|received|refunded|reversed|cancelled|canceled|unsuccessful|credited|refund|in progress|awaiting|collect request|payment request|requested money|request received|otp|pin|passcode|password|not successful|not paid|not completed|did not go through)\b/i.test(
      raw,
    )
  )
    return statusError

  // Some apps print the amount and recipient together. Isolate the amount before matching.
  const input = raw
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
  const bank = accounts.length === 1 ? accounts[0] : ''
  const { success, reference, stamp, payee = '', hint = '' } = fields
  if (!success) return statusError
  if (!reference) return referenceError
  if (!fields.amount) return amountError
  // Do not combine the phone's status-bar clock with an unrelated date below it.
  if (!stamp || /^\d{1,2}:\d{2}\n\d{1,2}[ /-]/.test(input)) return stampError
  const amount = parseAmount(fields.amount, fields.words)
  const paid = parseStamp(stamp)
  if (!paid) return stampError
  if (!amount) return amountError
  // Reject additional or partially read monetary evidence, even on an unrecognised line.
  const remainder = input.replace(receiptPattern, '')
  if (
    /(?:₹|\bINR\b|\bRs\.?)\s*[\d.,]|^(?:amount|you paid|rupees?)/im.test(remainder) ||
    /(?:₹|\bINR\b|\bRs\.?)\s*[\d.,]/i.test(payee)
  )
    return amountError
  if (/^(?:UPI (?:ref|transaction|txn)|UTR\b|RRN\b|bank reference)/im.test(remainder))
    return { error: 'Found another possible UPI reference. Capture one payment or add manually.' }
  const ref = reference.replace(/\D/g, '')
  if (/^0{12}$/.test(ref)) return referenceError

  // A looser recipient label can contain a store/branch description. Pass only
  // that candidate, never the full line, sender block, amount or identifiers.
  const descriptions = [
    ...input.matchAll(
      /^(?:merchant(?: name| details)?|recipient details|payee name|payment made to|beneficiary name)(?: *[:=-] *|\n| )([^\n]{1,120})$/gim,
    ),
  ]
  if (descriptions.length > 1) return conflict
  const description = descriptions[0]?.[1]?.trim()
  const label = payee.replace(new RegExp('^' + payeeLabel, 'i'), '').trim()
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
    transaction_reference: ref,
    category: known ?? categoryHint ?? 'Uncategorized',
    needs_review: !known,
  }
  return { receipt, candidate, tryAI: !known && !coded && Boolean(merchant || candidate) }
}
