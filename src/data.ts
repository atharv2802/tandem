import { createClient } from '@supabase/supabase-js'
export const showcase = import.meta.env.MODE === 'demo'
const url = showcase ? '' : import.meta.env.VITE_SUPABASE_URL
const key = showcase ? '' : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const demo =
  showcase || (import.meta.env.DEV && (import.meta.env.MODE === 'test' || (!url && !key)))
/* The two sibling apps. A demo opens their demos. */
const path = demo ? '/demo/' : '/'
export const siblings = [
  ['Lantern', 'https://lantern-9tn.pages.dev' + path],
  ['Trellis', 'https://trellis-bcx.pages.dev' + path],
]
export const db = !demo && url && key ? createClient(url, key) : null
export interface Member {
  id: string
  name: string
  accounts: string[]
}
export interface Entry {
  id: string
  payer: string
  paid_at: string
  merchant: string
  original: string
  category: string
  amount: number
  account: string
  kind: 'Expense' | 'Refund' | 'Transfer'
  notes: string
  reference: string | null
  app_reference?: string | null
  short_reference?: string | null
  captured: boolean
  review: string
}
export interface Capture {
  id: string
  payer: string
  created_at: string
  reason: string | null
  draft: Pick<Entry, 'merchant' | 'paid_at' | 'category' | 'account' | 'reference'> & {
    amounts: number[]
  }
  rule: (Pick<Entry, 'category'> & { name: string }) | null
}
export interface Goal {
  id: string
  name: string
  target: number
}
export interface Saving {
  id: string
  saver: string
  amount: number
  saved_on: string
  kind: 'Saved' | 'Already saved' | 'Taken out'
  place: string
  goal: string | null
  notes: string
  entry: string | null
}
export interface Ledger {
  savings: Saving[]
  goals: Goal[]
  captures: Capture[]
  me: string
  connected: boolean
  members: Member[]
  entries: Entry[]
  rules: { label: string; name: string; category: string }[]
}
export const endpoint = demo ? 'Demo · uploads disabled' : url + '/functions/v1/record-expense'

export async function rpc<T = void>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  let code
  if (showcase) {
    const { simulate } = await import('./demo')
    return simulate(name, args) as T
  }
  if (demo) {
    const response = await fetch('/demo', {
      method: 'POST',
      headers: { 'X-Tandem-Demo': '1' },
      body: JSON.stringify({ user: Number(sessionStorage.demoUser ?? 0), name, args }),
    })
    const data = await response.json()
    if (response.ok) return data.result
    code = data.error
  } else {
    if (!db) throw Error('Connect Supabase to use Tandem.')
    if (name === 'retry_capture') {
      const { error } = await db.functions.invoke(
        'record-expense?retry=' + encodeURIComponent(String(args.capture_id)),
        { body: {} },
      )
      if (error) throw Error('Could not start the retry. Refresh and try again.')
      return undefined as T
    }
    const { data, error } = await db.rpc(name, args)
    if (!error) return data
    code = error.code
  }
  if (code === '23505') throw Error('This payment reference has already been recorded.')
  if (code === '42501') throw Error('This login does not have household access.')
  throw Error('Could not complete this request. Check the details and try again.')
}
export function localTime(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(date)
    .replace(' ', 'T')
}
export const money = (n: number) =>
  '₹' +
  (n / 100).toLocaleString('en-IN', {
    minimumFractionDigits: n % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })
export const monthTitle = (key: string) =>
  new Date(key + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
export function referenceNo(e: Entry) {
  return e.reference ?? e.app_reference ?? (e.short_reference ? 'Ends in ' + e.short_reference : '')
}
export function exportCsv(rows: Entry[], members: Member[]) {
  const quote = (v: string) =>
    '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const data = [
    [
      'Date (IST)',
      'Merchant',
      'Category',
      'Paid by',
      'Account',
      'Type',
      'INR',
      'Reference No.',
      'Notes',
    ],
    ...rows.map((e) => [
      e.paid_at,
      e.merchant,
      e.category,
      members.find((m) => m.id === e.payer)!.name,
      e.account,
      e.kind,
      (e.amount / 100).toFixed(2),
      referenceNo(e),
      e.notes,
    ]),
  ]
  download(
    new Blob(['\uFEFF' + data.map((row) => row.map(quote).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
    'Tandem-' + localTime().slice(0, 10) + '.csv',
  )
}
export function download(file: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
