import { categories, payeeLabel, receiptPattern, safePayee } from './format.ts'
import { parseStamp, parseUPI } from './upi.ts'
import { readPayment, repairFields, type Vision } from './vision.ts'

type Input = { ocr: string; photo: string; account_label: string | null }
type Job = Input & { attempt: number }
export type Inbox = Vision & {
  enqueue: (
    input: Input & { credential: string; draft: ReturnType<typeof draftFields> },
  ) => Promise<string | null>
  finish: (args: {
    capture_id: string
    attempt_no: number
    receipt: object | null
    failure: string | null
  }) => Promise<string>
  classify: (merchant: string) => Promise<string | undefined>
  waitUntil: (task: Promise<unknown>) => void
}

// Suggestions are for the editor only. Never use a draft as a verified payment.
export function draftFields(text: string) {
  const raw = repairFields(text) ?? text
  const parsed = parseUPI(raw)
  const r =
    'receipt' in parsed
      ? parsed.receipt
      : 'provisional' in parsed
        ? parsed.provisional.receipt
        : undefined
  const fields = [...raw.matchAll(receiptPattern)].map((m) => m.groups!)
  const unique = (key: string) => {
    const values = fields.map((f) => f[key]).filter(Boolean)
    return values.length === 1 ? values[0] : ''
  }
  const payee = unique('payee')
    .replace(new RegExp('^' + payeeLabel, 'i'), '')
    .trim()
  const stamp = r ?? parseStamp(unique('stamp'))
  const amounts = [
    ...new Set(
      [
        ...text.matchAll(
          /(?:₹|\bINR\b|\bRs\.?|^[·•tR'’]|^Amount\s*:?)\s*(\d[\d,]*(?:\.\d{1,2})?)(?![\d.])/gim,
        ),
      ]
        .map((m) => Math.round(Number(m[1].replaceAll(',', '')) * 100))
        .filter((n) => n > 0 && n <= 99999999999),
    ),
  ].slice(0, 5)
  return {
    merchant: r?.merchant || (safePayee(payee) ? payee : ''),
    amounts: r ? [Math.round(r.amount * 100)] : amounts,
    paid_at: stamp ? stamp.date + 'T' + stamp.time : '',
    reference:
      (r && 'transaction_reference' in r ? r.transaction_reference : undefined) ??
      r?.app_reference ??
      unique('reference').replace(/\D/g, ''),
    account: r?.bank ?? '',
    category: r?.category ?? 'Uncategorized',
  }
}

export async function processCapture(inbox: Inbox, id: string, job: Job) {
  const finish = (receipt: object | null, failure: string | null) =>
    inbox.finish({ capture_id: id, attempt_no: job.attempt, receipt, failure })
  try {
    // A second look can help the payer choose, but cannot resolve competing amounts.
    if (job.attempt > 1) {
      const { amounts } = draftFields(job.ocr)
      if (amounts.length > 1) {
        const answer = await inbox.read(job.ocr, job.photo, true).catch(() => undefined)
        const amount = answer?.amount_inr
        const verified =
          answer?.status === 'success' &&
          answer.direction === 'outgoing' &&
          typeof amount === 'number' &&
          amounts.some((n) => n / 100 === amount)
        return await finish(
          null,
          verified
            ? 'AI suggests ₹' + amount + '. Confirm the amount paid.'
            : 'Found multiple amounts. Choose the amount paid.',
        )
      }
    }
    const result = await readPayment(inbox, job.ocr, job.photo)
    if ('error' in result) {
      const reason = result.error.split('.')[0]
      return await finish(null, reason + '.')
    }
    const receipt = result.receipt
    if (receipt.category === 'Uncategorized' && safePayee(receipt.merchant)) {
      const category = await inbox.classify(receipt.merchant).catch(() => undefined)
      if (category && categories.includes(category)) receipt.category = category
    }
    return await finish({ ...receipt, account_label: job.account_label }, null)
  } catch {
    // A database outage leaves the original row recoverable after the worker deadline.
    return finish(null, 'Processing interrupted. Retry or enter the details.').catch(
      () => 'interrupted',
    )
  }
}
