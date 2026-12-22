import { useState, useRef, useEffect, type FormEvent } from 'react'
import { LogOut, Moon, Sun, X } from 'lucide-react'
import { demo, db, endpoint, rpc, localTime, type Ledger, type Member, type Entry } from './data'
import { Avatar, categories } from './shared'
import { upiFilter } from '../supabase/functions/record-expense/format.ts'
export function Editor({
  entry: e,
  me,
  owner,
  close,
  done,
}: {
  entry?: Entry
  me: Member
  owner: Member
  close: () => void
  done: (message: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState(e?.kind ?? 'Expense')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const editable = owner.id === me.id
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const form = new FormData(ev.currentTarget)
    const remove = (ev.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'remove'
    if (remove && !confirm('Delete this transaction?')) return
    setBusy(true)
    try {
      if (remove) await rpc('delete_entry', { entry_id: e!.id })
      else {
        const item = {
          ...Object.fromEntries(form),
          id: e?.id,
          amount: Math.round(Number(form.get('amount')) * 100),
        }
        await rpc('save_entry', { item, remember: form.has('remember') })
      }
      await done(remove ? 'Transaction deleted' : e ? 'Transaction updated' : 'Transaction added')
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) close()
      }}
    >
      <form onSubmit={submit}>
        <div className="sectionHead">
          <h2>{!e ? 'Add expense' : editable ? 'Edit transaction' : 'Transaction details'}</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <p>
          Paid by {owner.name} · {e?.captured ? 'Shortcut' : 'Manual'}
        </p>
        {e?.review && <div className="alert">{e.review}</div>}
        <fieldset disabled={!editable || busy}>
          <label>
            Merchant
            <input
              name="merchant"
              defaultValue={e?.merchant}
              required
              maxLength={120}
              placeholder="Where did you pay?"
            />
          </label>
          <div className="pair">
            <label>
              Amount (₹)
              <input
                name="amount"
                type="number"
                step=".01"
                min=".01"
                max="999999999.99"
                defaultValue={e ? e.amount / 100 : undefined}
                required
                inputMode="decimal"
                placeholder="0.00"
              />
            </label>
            <label>
              Type
              <select
                name="kind"
                value={kind}
                onChange={(ev) => setKind(ev.target.value as Entry['kind'])}
              >
                {['Expense', 'Refund', 'Transfer'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Category
              <select name="category" defaultValue={e?.category ?? 'Uncategorized'}>
                {[...new Set([...Object.keys(categories), e?.category].filter(Boolean))].map(
                  (c) => (
                    <option key={c}>{c}</option>
                  ),
                )}
              </select>
            </label>
            <label>
              Account
              <select name="account" required defaultValue={e?.account ?? 'Cash'}>
                <option value="">Choose account</option>
                {[...new Set(['Cash', ...owner.accounts, e?.account].filter(Boolean))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Payment date and time (IST)
            <input
              name="paid_at"
              type="datetime-local"
              required
              defaultValue={e?.paid_at.slice(0, 16) ?? localTime()}
            />
          </label>
          <label>
            UPI reference
            <input
              name="reference"
              readOnly={e?.captured}
              defaultValue={e?.reference ?? ''}
              placeholder="Optional · 12 digits"
              pattern="[0-9]{12}"
              inputMode="numeric"
            />
          </label>
          <label>
            Notes
            <input name="notes" maxLength={500} defaultValue={e?.notes} placeholder="Optional" />
          </label>
          {editable && kind === 'Expense' && e?.original && (
            <label className="remember">
              <input type="checkbox" name="remember" />
              Remember for both of us when “{e.original}” appears again
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {editable && (
            <div className="actions">
              <button className="btn" disabled={busy} type="submit">
                {busy ? 'Saving…' : e ? 'Save changes' : 'Save expense'}
              </button>
              {e && (
                <button name="remove" formNoValidate className="danger" type="submit">
                  Delete
                </button>
              )}
            </div>
          )}
        </fieldset>
      </form>
    </dialog>
  )
}

function UPISetup() {
  const [copied, setCopied] = useState('')
  return (
    <details className="upi">
      <summary>Set up UPI capture</summary>
      <p>
        Use <b>Get Current App</b> and one <b>If</b> with <b>Any</b> of your UPI apps. Keep your
        upload token. In that branch, keep <b>Take Screenshot</b> and <b>Extract Text from Image</b>
        . Remove the Apple Intelligence step and its field mapping.
      </p>
      <ol>
        <li>
          Add <b>Match Text</b> on the extracted text. Paste this pattern into the pattern field.
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(upiFilter)
                setCopied('Pattern copied')
              } catch {
                setCopied('Select and copy the pattern below.')
              }
            }}
          >
            Copy UPI pattern
          </button>
          <small role="status">{copied}</small>
          <input
            aria-label="UPI pattern"
            value={upiFilter}
            readOnly
            onClick={(e) => e.currentTarget.select()}
          />
        </li>
        <li>
          Add <b>Combine Text</b>. Combine the matches with <b>New Lines</b>. Use Quick Look once to
          check that the sender, UPI IDs and bank digits are gone. If no text matches, stop the
          shortcut.
        </li>
        <li>
          In <b>Get Contents of URL</b>, use the upload address above, POST, and your existing
          Authorization header. Set Request Body to JSON with one Text field.
          <div>
            <code>receipt_text</code> = Combined Text
          </div>
        </li>
        <li>
          Use <b>Get Dictionary Value</b> for <code>message</code> from the response. Pass it to{' '}
          <b>Show Notification</b>.
        </li>
      </ol>
      <p>
        Only capture a completed payment. Send the filtered matches only. Cloudflare AI may receive
        an unfamiliar payee name to suggest a category. English receipts need a clear outgoing
        payment, amount, date, time and 12-digit UPI reference. Add unrecognised receipts manually.
      </p>
    </details>
  )
}

export function Preferences({
  data,
  me,
  dark,
  toggle,
  refresh,
}: {
  data: Ledger
  me: Member
  dark: boolean
  toggle: () => void
  refresh: () => Promise<void>
}) {
  const [secret, setSecret] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  async function perform(name: string, args: Record<string, unknown>, success: string) {
    setBusy(true)
    try {
      const result = await rpc<string>(name, args)
      if (name === 'phone_token') setSecret(result ?? '')
      setMessage(success)
      await refresh()
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="settings">
      {message && (
        <div role="status" className="alert">
          {message}
        </div>
      )}
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          perform(
            'save_profile',
            {
              display_name: form.get('name'),
              labels: String(form.get('accounts'))
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            },
            'Profile saved',
          )
        }}
      >
        <h2>Personal details</h2>
        <label>
          Display name
          <input name="name" defaultValue={me.name} required maxLength={50} />
        </label>
        <label>
          Account labels, separated by commas
          <input name="accounts" defaultValue={me.accounts.join(', ')} />
        </label>
        <p>
          Use a bank name or nickname, never an account number. Existing entries keep their original
          labels.
        </p>
        <button className="btn" disabled={busy}>
          Save profile
        </button>
      </form>
      <section className="panel">
        <h2>iPhone shortcut</h2>
        <p>
          {demo
            ? 'Use sample data only. Connect Supabase before pairing a real phone.'
            : data.connected
              ? 'Upload token active. Replacing it disconnects the old shortcut.'
              : 'Use a personal token to add receipts under your name.'}
        </p>
        <label>
          Upload address
          <input readOnly value={endpoint} onClick={(e) => e.currentTarget.select()} />
        </label>
        <UPISetup />
        {!demo && (
          <>
            <div className="flex gap-4">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (
                    !data.connected ||
                    confirm('Disconnect your old shortcut and replace this token?')
                  )
                    perform('phone_token', { issue: true }, 'Token issued')
                }}
              >
                {data.connected ? 'Replace token' : 'Create token'}
              </button>
              {data.connected && (
                <button
                  disabled={busy}
                  className="danger"
                  onClick={() => {
                    if (confirm('Revoke your phone token?'))
                      perform('phone_token', { issue: false }, 'Token revoked')
                  }}
                >
                  Revoke
                </button>
              )}
            </div>
            {secret && (
              <label>
                Copy this Authorization header now. It is shown only once.
                <input type="password" value={'Bearer ' + secret} readOnly />
                <button
                  type="button"
                  className="secondary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText('Bearer ' + secret)
                      setMessage('Copied. Paste in your own shortcut.')
                      setSecret('')
                    } catch {
                      setMessage('Clipboard unavailable. Try again over HTTPS.')
                    }
                  }}
                >
                  Copy header
                </button>
              </label>
            )}
          </>
        )}
      </section>
      <section className="panel">
        <h2>Remembered merchants</h2>
        <p>These corrections apply to future matches for both of you.</p>
        {data.rules.length === 0 && <small>No saved corrections yet.</small>}
        {data.rules.map((r) => (
          <div key={r.label} className="rule">
            <div>
              {r.label} → {r.name}
              <small>{r.category}</small>
            </div>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                perform('forget_merchant', { original_label: r.label }, 'Correction removed')
              }
            >
              Forget
            </button>
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>{demo ? 'Demo household' : 'Your session'}</h2>
        <button onClick={toggle}>
          {dark ? <Sun /> : <Moon />}
          {dark ? 'Light' : 'Dark'} mode
        </button>
        {demo ? (
          data.members.map((m, i) => (
            <button
              key={m.id}
              disabled={m === me}
              onClick={() => {
                sessionStorage.demoUser = String(i)
                location.reload()
              }}
            >
              <Avatar member={m} alt={i > 0} />
              {m === me ? 'Viewing as ' : 'Switch to '}
              {m.name}
            </button>
          ))
        ) : (
          <button onClick={() => db?.auth.signOut()}>
            <LogOut />
            Sign out
          </button>
        )}
      </section>
    </div>
  )
}
