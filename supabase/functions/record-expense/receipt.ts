// A phone has a per-member upload token, not a Supabase session JWT.
export async function handleReceipt(
  request: Request,
  record: (credential: string, receipt: unknown) => Promise<string>,
) {
  const reply = (status: string, code: number) => Response.json({ status }, { status: code })
  if (request.method !== 'POST') return reply('method_not_allowed', 405)
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization') ?? '')
  if (!match) return reply('unauthorized', 401)
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return reply('invalid', 415)
  let receipt
  try {
    const body = await request.text()
    if (body.length > 4096) return reply('invalid', 413)
    receipt = JSON.parse(body)
  } catch {
    return reply('invalid', 400)
  }
  try {
    const status = await record(match[1], receipt)
    return reply(status, status === 'unauthorized' ? 401 : status === 'invalid' ? 422 : 200)
  } catch {
    return reply('unavailable', 503)
  }
}
