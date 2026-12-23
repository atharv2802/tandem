import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { createDb, invoke } from './local/db.mjs'

// Demo only. The in-memory database is never part of the production bundle.
export default defineConfig(async ({ mode }) => {
  const define = {}
  if (mode === 'demo') {
    const db = await createDb(true)
    const sample = await invoke(db, 0, 'ledger')
    await db.close()
    sample.members[0].accounts = ['Everyday']
    for (const entry of sample.entries) if (entry.payer === sample.me) entry.account = 'Everyday'
    define.__SAMPLE__ = JSON.stringify(sample)
  }
  return {
    define,
    // The site's security policy only allows fonts loaded from their own files.
    build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
    plugins: [
      react(),
      tailwind(),
      {
        name: 'fictional-household',
        apply: 'serve',
        configureServer(server) {
          let db
          server.middlewares.use('/demo', async (req, res) => {
            res.setHeader('Content-Type', 'application/json')
            if (
              req.method !== 'POST' ||
              req.headers['x-tandem-demo'] !== '1' ||
              !['127.0.0.1', '::1'].includes(req.socket.remoteAddress)
            ) {
              res.statusCode = 403
              return res.end('{}')
            }
            try {
              let body = ''
              for await (const chunk of req) {
                body += chunk
                if (body.length > 10000) throw Error()
              }
              const { user, name, args } = JSON.parse(body)
              db ??= createDb(true)
              const result = await invoke(await db, user, name, args)
              res.end(JSON.stringify({ result }))
            } catch (e) {
              res.statusCode = 400
              res.end(JSON.stringify({ error: e.code }))
            }
          })
        },
      },
    ],
  }
})
