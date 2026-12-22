export const categories = [
  'Food',
  'Groceries',
  'Shopping',
  'Fuel',
  'Parking',
  'Transport',
  'Entertainment',
  'Healthcare',
  'Utilities',
  'Rent',
  'Travel',
  'Education',
  'Personal Care',
  'Subscriptions',
]

// Match complete receipt fields on the phone. No app identifiers or app-specific layouts.
const gap = String.raw`[ \t]*[:.]?[ \t]*(?:\r?\n[ \t]*)?`
const currency = String.raw`(?:₹|INR|Rs\.?)`
const date = String.raw`(?:\d{1,2}[ /-](?:[a-z]{3,9}|\d{1,2})[ ,/-]+\d{4}|\d{4}-\d{2}-\d{2})`
const time = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[ \t]*[ap]m)?`
const between = String.raw`(?:[ \t,·|]+(?:on |at )?|[ \t]*\r?\n[ \t]*)`
const masked = String.raw`[ \t]*[-–•*xX]+[ \t]*\d{4}`
export const payeeLabel = String.raw`(?:paid to|sent to|transferred to|to|payee|beneficiary|recipient)\b${gap}`

const fields = {
  negative: String.raw`(?:payment |transaction |money |amount )?(?:pending|processing|failed|declined|received|refunded|reversed|cancelled|unsuccessful|credited|refund|in progress)`,
  success: String.raw`[+✓✔ ]*(?:paid successfully|money sent(?: successfully)?|payment success(?:ful)?|transaction success(?:ful)?|success(?:ful)?|completed)[.!]?`,
  amount: String.raw`(?:(?:amount|amount paid|you paid|paid|sent|payment amount)${gap}(?:${currency}|[·•])?|${currency})[ \t]*[0-9,.]+`,
  words: String.raw`Rupees? [a-z -]{1,150}Only`,
  hint: String.raw`(?:[^\w\r\n]|[a-z])?[ \t]*(?:${categories.join('|')})(?: +Edit)?`,
  payee: String.raw`${payeeLabel}(?:Q\d{5,16} [a-z]{2,10}|(?![^\r\n]*\d{7})[\p{L}\p{M}0-9 .&'’()_+/-]{1,120})`,
  stamp: String.raw`(?:(?:paid at|paid on|date(?: and time)?|transaction date|time)${gap})?(?:${date}${between}${time}|${time}${between}${date})(?: IST)?`,
  reference: String.raw`(?:UPI (?:ref(?:erence)?|transaction|txn|bank ref)(?: (?:id|number|no))?|UTR|RRN|bank reference)(?: no| number)?\.?${gap}\d{12}(?: +Copy)?`,
  bank: String.raw`(?!(?:from|to)\b)(?:Bank of [a-z ]{2,40}|[a-z ]{2,40} Bank|SBI|HDFC|ICICI|BOI|PNB)`,
}

// A negative status may be followed by private data. Keep only the status itself.
const lineEnd = String.raw`[ \t]*$`
const alternatives = Object.entries(fields).map(([name, pattern]) => {
  const end =
    name === 'negative'
      ? '(?=[ :!]|$)'
      : name === 'bank'
        ? '(?=(?:' + masked + ')?' + lineEnd + ')'
        : lineEnd
  return '(?<' + name + '>' + pattern + ')' + end
})
export const receiptPattern = String.raw`^[ \t]*(?:${alternatives.join('|')})`
export const upiFilter = '(?im)' + receiptPattern
