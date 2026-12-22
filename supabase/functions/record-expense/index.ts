import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { handleReceipt } from './receipt.ts'
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!).default,
  { auth: { persistSession: false } },
)

async function classify(merchant: string) {
  const key = Deno.env.get('TANDEM_CATEGORY_KEY')
  if (!key) return
  const response = await fetch('https://tandem-31s.pages.dev/api/category', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key },
    body: merchant,
    signal: AbortSignal.timeout(5000),
  })
  if (response.ok) return await response.text()
}

Deno.serve((request) =>
  handleReceipt(
    request,
    async (credential, receipt, tryAI) => {
      if (tryAI === undefined) {
        const { data, error } = await db.rpc('record_expense', { credential, receipt })
        if (error) throw error
        return { status: data }
      }
      const { data, error } = await db.rpc('record_upi', { credential, receipt, try_ai: tryAI })
      if (error) throw error
      return data
    },
    classify,
  ),
)
