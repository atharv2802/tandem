import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { handleReceipt } from './receipt.ts'
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!).default,
  { auth: { persistSession: false } },
)
Deno.serve((request) =>
  handleReceipt(request, async (credential, receipt) => {
    const { data, error } = await db.rpc('record_expense', { credential, receipt })
    if (error) throw error
    return data
  }),
)
