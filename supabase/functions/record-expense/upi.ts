import { categories, receiptPattern, payeeLabel } from './format.ts'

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

export function parseUPI(text: string) {
  const input = text.replaceAll('\r', '').trim()
  const matches = [...input.matchAll(new RegExp(receiptPattern, 'gimu'))]
  if (matches.map((m) => m[0]).join('\n') !== input) return
  const fields: Record<string, string> = {}
  for (const match of matches) {
    const name = Object.keys(match.groups!).find((k) => match.groups![k] !== undefined)!
    if (name === 'negative' || fields[name]) return
    fields[name] = match[0].trim().replace(/\s+/g, ' ')
  }
  const { success, reference, stamp, payee = '', bank = '', hint = '' } = fields
  if (!success || !reference || !stamp || !fields.amount) return
  if (!payee && !/paid successfully|money sent/i.test(success) && !/^you paid/i.test(fields.amount))
    return
  const paid = parseStamp(stamp)
  const amount = parseAmount(fields.amount, fields.words)
  if (!paid || !amount) return
  const merchant = payee.replace(new RegExp('^' + payeeLabel, 'i'), '').trim()
  const coded = /^q\d+/i.test(merchant)
  const categoryHint = categories.find((cat) =>
    hint
      .toLowerCase()
      .replace(/ edit$/i, '')
      .endsWith(cat.toLowerCase()),
  )
  const ref = reference.match(/\d{12}/)!
  const { date, time } = paid
  const key = merchant.toLowerCase()
  const known = Object.hasOwn(merchants, key) ? merchants[key] : undefined
  const receipt = {
    success: true,
    amount,
    merchant,
    bank,
    date,
    time,
    transaction_reference: ref[0],
    category: known ?? categoryHint ?? 'Uncategorized',
    needs_review: !known,
  }
  return {
    receipt,
    tryAI: !known && !coded && /\p{L}/u.test(merchant) && !/[0-9]{4}/.test(merchant),
  }
}
