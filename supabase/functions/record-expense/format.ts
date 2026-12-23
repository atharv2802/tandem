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

// Select only receipt fields, regardless of the app or the order of the lines.
const gap = String.raw`[ \t]*[:.]?[ \t]*(?:\r?\n[ \t]*)?`
const currency = String.raw`(?:₹|INR|Rs\.?)`
const date = String.raw`(?:\d{1,2}[ /-](?:[a-z]{3,9}|\d{1,2})[ ,/-]+\d{4}|\d{4}-\d{2}-\d{2})`
const time = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[ \t]*[ap]m)?`
const between = String.raw`(?:[ \t,·|]+(?:on |at )?|[ \t]*\r?\n[ \t]*)`
const masked = String.raw`[ \t]*[-–•*xX]+[ \t]*[xX*•]*\d{4}`
export const payeeLabel = String.raw`(?:paid to|sent to|transferred to|to|payee|beneficiary|recipient)\b${gap}`

const fields = {
  success: String.raw`[‹<←+✓✔✅\uFE0F ]*(?:paid successfully|money sent(?: successfully)?|payment success(?:ful)?|transaction success(?:ful)?|success(?:ful)?|completed)[.!]?[ ✓✔✅\uFE0F]*`,
  amount: String.raw`(?:(?:amount|amount paid|you paid|paid|sent|payment amount)${gap}(?:${currency}|[·•])?|${currency})[ \t]*[0-9,.]+`,
  words: String.raw`Rupees? [a-z -]{1,150}Only`,
  hint: String.raw`(?:[^\w\r\n]|[a-z])?[ \t]*(?:${categories.join('|')})(?: +Edit)?`,
  payee: String.raw`${payeeLabel}(?:Q\d{5,16} [a-z]{2,10}|(?![^\r\n]*\d{7})[\p{L}\p{M}0-9 .&'’()_+/-]{1,120})`,
  stamp: String.raw`(?:(?:paid at|paid on|date(?: and time)?|transaction date|time)${gap})?(?:${date}${between}${time}|${time}${between}${date})(?: IST)?`,
  reference: String.raw`(?:UPI (?:ref(?:erence|\.)?|transaction|txn|bank ref)(?: (?:id|number|no))?|UTR|RRN|bank reference)(?: no| number)?\.?${gap}(?:\d{12}|\d{4} \d{4} \d{4})(?: +Copy)?`,
  bank: String.raw`(?!(?:from|to)\b)(?:Bank of [a-z ]{2,40}|[a-z ]{2,40} Bank|SBI|HDFC|ICICI|BOI|PNB)`,
}

const lineEnd = String.raw`[ \t]*$`
const alternatives = Object.entries(fields).map(([name, pattern]) => {
  const end = name === 'bank' ? '(?<mask>' + masked + ')?' + lineEnd : lineEnd
  return '(?<' + name + '>' + pattern + ')' + end
})
export const receiptPattern = new RegExp(String.raw`^(?:${alternatives.join('|')})`, 'gimu')

// Both the Edge Function and the AI endpoint enforce the same payee-only boundary.
export function safePayee(value: string) {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{M}0-9 .&'’()_+/-]{1,120}$/u.test(value) &&
    /\p{L}/u.test(value) &&
    value.replace(/\D/g, '').length < 4 &&
    !/\b(?:from|sender|payer|debited|account|a\/c|bank|vpa|otp|pin|password|balance|utr|rrn|ref|transaction|mobile|phone|email|bearer|upi id)\b/i.test(
      value,
    ) &&
    !/[a-z0-9]{32}/i.test(value)
  )
}
