import { localTime, type Ledger, type Entry } from './data'

// Injected from the same disposable local database used by browser tests.
declare const __SAMPLE__: Ledger
const sample = __SAMPLE__
const viewer = sample.members[Number(sessionStorage.demoUser)] ?? sample.members[0]
sample.me = viewer.id
const today = localTime().slice(0, 10)
const offset = Date.parse(today) - Date.parse(sample.entries[0].paid_at.slice(0, 10))
for (const e of sample.entries) {
  const date = new Date(Date.parse(e.paid_at.slice(0, 10)) + offset)
  e.paid_at = date.toISOString().slice(0, 10) + e.paid_at.slice(10)
}
for (const c of sample.captures) {
  c.created_at = new Date().toISOString()
  c.draft.paid_at = localTime()
}

export function simulate(name: string, args: Record<string, unknown>) {
  if (name === 'ledger') return structuredClone(sample)
  if (name === 'save_profile') {
    viewer.name = String(args.display_name)
    viewer.accounts = args.labels as string[]
  } else if (name === 'forget_merchant') {
    sample.rules = sample.rules.filter((r) => r.label !== args.original_label)
  } else if (name === 'delete_entry') {
    sample.entries = sample.entries.filter((e) => e.id !== args.entry_id || e.payer !== viewer.id)
  } else if (name === 'save_entry' || name === 'resolve_capture') {
    const capture = sample.captures.find((c) => c.id === args.capture_id && c.payer === viewer.id)
    if (name !== 'save_entry' && !capture) throw Error('Receipt unavailable.')
    const item = args.item as Entry | null
    if (item) {
      const prev = sample.entries.find((e) => e.id === item.id && e.payer === viewer.id)
      if (
        item.reference &&
        sample.entries.some((e) => e !== prev && e.reference === item.reference)
      )
        throw Error('This payment reference has already been recorded.')
      const original = prev?.original ?? (capture?.draft.merchant || item.merchant)
      const entry = {
        ...item,
        original,
        id: prev?.id ?? crypto.randomUUID(),
        payer: viewer.id,
        review: '',
        captured: prev?.captured ?? false,
      }
      sample.entries = sample.entries
        .filter((e) => e !== prev)
        .concat(entry)
        .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
      if (args.remember) {
        const label = original.toLowerCase()
        sample.rules = sample.rules
          .filter((r) => r.label !== label)
          .concat({ label, name: item.merchant, category: item.category })
      }
    }
    if (capture) sample.captures = sample.captures.filter((c) => c !== capture)
  } else throw Error('Unavailable in the demo.')
}
