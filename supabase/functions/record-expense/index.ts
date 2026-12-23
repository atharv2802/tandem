import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { generateRequestDetails } from 'npm:web-push@4.0.0'
import { handleReceipt } from './receipt.ts'
import { processCapture, type Inbox } from './capture.ts'
declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void }
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')!).default,
  { auth: { persistSession: false } },
)

type News = { name: string; amount: number; merchant: string; device: { endpoint: string } }
/* Tell the other person's phones about payments that were just saved. A failure here is only
   logged, because the payment itself is already safe. */
async function announce() {
  try {
    const { data, error } = await db.rpc('take_news')
    if (error) throw error
    const keys = Deno.env.get('TANDEM_PUSH_KEYS')
    if (!keys) return
    const vapidDetails = { subject: 'https://tandem-31s.pages.dev', ...JSON.parse(keys) }
    await Promise.all(
      (data as News[]).map(async ({ name, amount, merchant, device }) => {
        const rupees = (amount / 100).toLocaleString('en-IN', {
          minimumFractionDigits: amount % 100 ? 2 : 0,
        })
        const { endpoint, headers, body } = generateRequestDetails(
          device,
          JSON.stringify({ title: `${name} paid ₹${rupees}`, body: merchant }),
          { vapidDetails, TTL: 86400 },
        )
        const { status } = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers,
          body,
          signal: AbortSignal.timeout(5000),
        })
        // This phone removed Tandem or turned notifications off.
        if (status === 404 || status === 410) await db.rpc('drop_device', { address: endpoint })
        else if (status >= 300) console.error('Notification refused', status)
      }),
    )
  } catch (e) {
    console.error('Notification failed', (e as Error).message)
  }
}

async function classify(merchant: string, extract = false) {
  const key = Deno.env.get('TANDEM_CATEGORY_KEY')
  if (!key) return
  const response = await fetch('https://tandem-31s.pages.dev/api/category', {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': extract ? 'application/json' : 'text/plain',
    },
    body: extract ? JSON.stringify({ payee: merchant }) : merchant,
    signal: AbortSignal.timeout(5000),
  })
  if (response.ok) return await response.text()
}

const inbox: Inbox = {
  classify,
  waitUntil: (task) => EdgeRuntime.waitUntil(task),
  async read(text, image, retry) {
    const key = Deno.env.get('TANDEM_CATEGORY_KEY')
    if (!key) return
    const response = await fetch('https://tandem-31s.pages.dev/api/vision', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, image, retry }),
      signal: AbortSignal.timeout(12000),
    })
    if (response.status === 200) return response.json()
  },
  async enqueue(args) {
    const { data, error } = await db.rpc('enqueue_capture', args)
    if (error) throw error
    return data
  },
  async finish(args) {
    const { data, error } = await db.rpc('finish_capture', args)
    if (error) throw error
    if (data === 'saved' || data === 'review') await announce()
    return data
  },
}

async function retry(request: Request, id: string) {
  const headers = {
    'Access-Control-Allow-Origin': 'https://tandem-31s.pages.dev',
    'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
  }
  const reply = (status: number) => Response.json({ status }, { status, headers })
  if (request.method === 'OPTIONS') return new Response(null, { headers })
  if (request.method !== 'POST') return reply(405)
  const jwt = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!jwt) return reply(401)
  const {
    data: { user },
  } = await db.auth.getUser(jwt)
  if (!user) return reply(401)
  const { data, error } = await db.rpc('retry_capture', { capture_id: id, actor: user.id })
  if (error) return reply(503)
  if (!data) return reply(409)
  inbox.waitUntil(processCapture(inbox, id, data))
  return reply(202)
}

Deno.serve((request) => {
  const id = new URL(request.url).searchParams.get('retry')
  if (id) return retry(request, id)
  return handleReceipt(
    request,
    async (credential, receipt, tryAI) => {
      if (tryAI === undefined) {
        const { data, error } = await db.rpc('record_expense', { credential, receipt })
        if (error) throw error
        inbox.waitUntil(announce())
        return { status: data }
      }
      const { data, error } = await db.rpc('record_upi', { credential, receipt, try_ai: tryAI })
      if (error) throw error
      inbox.waitUntil(announce())
      return data
    },
    classify,
    async (credential) => {
      const { data, error } = await db.rpc('phone_authorized', { credential })
      if (error) throw error
      return data === true
    },
    inbox,
  )
})
