import { useState, useRef, useEffect, type FormEvent } from 'react'
import {
  Bell,
  BellOff,
  Camera,
  ChevronRight,
  Braces,
  FileCode,
  Globe,
  LogOut,
  Moon,
  PiggyBank,
  ScanText,
  Smartphone,
  Sun,
  X,
} from 'lucide-react'
import {
  demo,
  db,
  endpoint,
  rpc,
  localTime,
  referenceNo,
  type Ledger,
  type Capture,
  money,
  type Member,
  type Entry,
} from './data'
import { Avatar, categories } from './shared'
import { canNotify, listening, start, stop, supported } from './push'
export function Editor({
  entry: e,
  capture,
  me,
  owner,
  saved,
  move,
  close,
  done,
}: {
  entry?: Entry
  capture?: Capture
  me: Member
  owner: Member
  saved: boolean // already moved to savings
  move: (entry: Entry) => void
  close: () => void
  done: (message: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState(e?.kind ?? 'Expense')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [suggestion, setSuggestion] = useState('')
  const amount = useRef<HTMLInputElement>(null)
  const draft = capture?.draft
  const printed = e?.original ?? draft?.merchant
  const account = owner.accounts.find((a) => a.toLowerCase() === draft?.account.toLowerCase())
  const editable = owner.id === me.id
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const form = new FormData(ev.currentTarget)
    const action = (ev.nativeEvent as SubmitEvent).submitter?.getAttribute('name')
    const remove = action === 'remove'
    if (busy || !editable) return
    if (action === 'retry' && demo) {
      setSuggestion('Demo suggestion · ₹280. Confirm the amount paid.')
      return
    }
    if (action === 'discard' && !confirm('Discard this receipt permanently?')) return
    if (remove && !confirm('Delete this transaction?')) return
    if (!action && form.has('remember') && form.get('category') === 'Uncategorized') {
      setError('Choose a category to remember, or clear the box.')
      return
    }
    setBusy(true)
    try {
      if (capture && (action === 'retry' || action === 'discard')) {
        if (action === 'retry') await rpc('retry_capture', { capture_id: capture.id })
        else await rpc('resolve_capture', { capture_id: capture.id, item: null })
        await done(action === 'retry' ? 'Checking receipt again' : 'Receipt discarded')
        return
      }
      if (remove) await rpc('delete_entry', { entry_id: e!.id })
      else {
        const item = {
          ...Object.fromEntries(form),
          id: e?.id,
          amount: Math.round(Number(form.get('amount')) * 100),
        }
        const remember = form.has('remember')
        if (capture) await rpc('resolve_capture', { capture_id: capture.id, item, remember })
        else await rpc('save_entry', { item, remember })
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
          <h2>
            {capture
              ? 'Review receipt'
              : !e
                ? 'Add expense'
                : editable
                  ? 'Edit transaction'
                  : 'Transaction details'}
          </h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <p>
          {capture ? 'Captured' : 'Paid'} by {owner.name} ·{' '}
          {capture
            ? localTime(new Date(capture.created_at)).replace('T', ' ') + ' IST'
            : e?.captured
              ? 'Shortcut'
              : 'Manual'}
        </p>
        {capture && (
          <>
            <div className="alert" role="status">
              {suggestion || capture.reason}{' '}
              {editable
                ? 'Confirm the outgoing payment before saving.'
                : 'Only the payer can correct this receipt.'}
            </div>
            <ReceiptPreview capture={capture} />
          </>
        )}
        {e?.review && <div className="alert">{e.review}</div>}
        <fieldset disabled={!editable || busy}>
          <label>
            Merchant
            <input
              name="merchant"
              defaultValue={e?.merchant ?? capture?.rule?.name ?? draft?.merchant}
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
                ref={amount}
                defaultValue={
                  e
                    ? e.amount / 100
                    : draft?.amounts.length === 1
                      ? draft.amounts[0] / 100
                      : undefined
                }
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
              <select
                name="category"
                defaultValue={
                  e?.category ?? capture?.rule?.category ?? draft?.category ?? 'Uncategorized'
                }
              >
                {[
                  ...new Set(
                    [...Object.keys(categories), e?.category ?? capture?.rule?.category].filter(
                      Boolean,
                    ),
                  ),
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Account
              <select
                name="account"
                defaultValue={e?.account ?? (draft ? (account ?? '') : 'Cash')}
              >
                <option value="">Unassigned</option>
                {[...new Set(['Cash', ...owner.accounts, e?.account].filter(Boolean))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          {draft && draft.amounts.length > 1 && (
            <div className="amountOptions">
              <small>Possible amounts</small>
              {draft.amounts.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    amount.current!.value = String(n / 100)
                  }}
                >
                  {money(n)}
                </button>
              ))}
            </div>
          )}
          <label>
            Payment date and time (IST)
            <input
              name="paid_at"
              type="datetime-local"
              required
              defaultValue={e?.paid_at.slice(0, 16) ?? draft?.paid_at ?? localTime()}
            />
          </label>
          <label>
            Reference No.
            <input
              name="reference"
              readOnly={e?.captured}
              defaultValue={e ? referenceNo(e) : (draft?.reference ?? '')}
              placeholder="Optional · UTR or transaction ID"
              pattern={
                e?.captured ? undefined : '[0-9]{12}|(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9\\-]{8,48}'
              }
              maxLength={48}
            />
          </label>
          <label>
            Notes
            <input name="notes" maxLength={500} defaultValue={e?.notes} placeholder="Optional" />
          </label>
          {editable && kind === 'Expense' && (capture || e?.original) && (
            <label className="remember">
              {/* Tandem asks about a merchant only until it has been remembered. */}
              <input
                type="checkbox"
                name="remember"
                defaultChecked={e ? e.review.includes('merchant') : !capture!.rule}
              />
              {printed
                ? `Remember for both of us when “${printed}” appears again`
                : 'Remember this merchant for both of us'}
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
          {saved && <small>Counted in Savings.</small>}
          {e && editable && !saved && e.kind !== 'Refund' && (
            <button type="button" className="link" onClick={() => move(e)}>
              <PiggyBank />
              This was savings
            </button>
          )}
          {capture && editable && (
            <div className="actions">
              <button name="retry" type="submit" formNoValidate className="secondary">
                {demo ? 'Simulate AI retry' : 'Retry with AI'}
              </button>
              <button name="discard" type="submit" formNoValidate className="danger">
                Discard
              </button>
            </div>
          )}
        </fieldset>
      </form>
    </dialog>
  )
}

function ReceiptPreview({ capture }: { capture: Capture }) {
  const [photo, setPhoto] = useState('')
  const [failed, setFailed] = useState(false)
  return (
    <details
      className="receipt"
      onToggle={async (ev) => {
        if (!ev.currentTarget.open || photo || demo) return
        setFailed(false)
        try {
          const data = await rpc<string>('capture_image', { capture_id: capture.id })
          if (!data) throw Error()
          setPhoto('data:image/' + (data.startsWith('/9j/') ? 'jpeg' : 'png') + ';base64,' + data)
        } catch {
          setFailed(true)
        }
      }}
    >
      <summary>View receipt</summary>
      {demo ? (
        <figure>
          <small>Sample receipt</small>
          <h2>Paid ₹280</h2>
          <b>Mango Tree Café</b>
          <small>Includes ₹40 tip</small>
        </figure>
      ) : failed ? (
        <p>Could not load the receipt. Reopen to try again.</p>
      ) : photo ? (
        <img src={photo} alt="Original payment receipt" />
      ) : (
        <p>Loading receipt…</p>
      )}
    </details>
  )
}

function ShortcutFlow() {
  return (
    <details className="shortcutFlow">
      <summary>See the Shortcut flow</summary>
      <div className="shortcutStack">
        <div>
          <Smartphone />
          <span>Get Current App</span>
        </div>
        <b>
          <ChevronRight />
          <span>
            If <em>Any</em> selected UPI app is open
          </span>
        </b>
        <div>
          <Camera />
          <span>Take Screenshot</span>
        </div>
        <div>
          <ScanText />
          <span>
            Extract Text from Image
            <small>
              Image → <em>Screenshot</em>
            </small>
          </span>
        </div>
        <div>
          <FileCode />
          <span>
            Base64 Encode
            <small>
              Input → <em>Screenshot</em> · Line Breaks → None
            </small>
          </span>
        </div>
        <div>
          <Globe />
          <span>
            Get Contents of URL
            <small>
              POST → <em>Upload address</em>
            </small>
            <small>
              Authorization → <em>Copied header</em>
            </small>
            <small>Request Body → JSON</small>
            <small>
              <code>receipt_text</code> → <em>Extracted Text</em>
            </small>
            <small>
              <code>receipt_image</code> → <em>Base64 Encoded</em>
            </small>
          </span>
        </div>
        <div>
          <Braces />
          <span>
            Get Dictionary Value
            <small>
              Get <code>message</code> from <em>Contents of URL</em>
            </small>
          </span>
        </div>
        <div>
          <Bell />
          <span>
            Show Notification
            <small>
              Text → <em>Dictionary Value</em>
            </small>
          </span>
        </div>
        <b>
          <ChevronRight /> End If
        </b>
      </div>
    </details>
  )
}

function UPISetup() {
  return (
    <details className="upi">
      <summary>Set up UPI capture</summary>
      <p>
        After a UPI payment succeeds, hold the Action Button on the receipt. Each phone has its own
        token, so Tandem knows who paid.
      </p>
      <p>
        Set up each phone while signed in as its owner. Keep the token private. Hide notifications
        and never capture a PIN, OTP, or sign-in screen.
      </p>
      <ShortcutFlow />
      <ol>
        <li>
          <strong>Create a shortcut</strong>
          Open <b>Shortcuts</b>, tap <b>+</b> and name it <b>Save to Tandem</b>. Add{' '}
          <b>Get Current App</b>, then <b>If</b>. Set the condition to <b>Current App is</b> and
          choose your UPI app. For multiple apps, add one condition per app and select <b>Any</b>.
        </li>
        <li>
          <strong>Choose when to capture</strong>
          Put steps 3 to 6 inside <b>If</b>. The <b>Otherwise</b> branch is optional. Remove it to
          do nothing outside your selected apps, or add <b>Open App</b> there to launch a preferred
          app.
        </li>
        <li>
          <strong>Read the receipt</strong>
          Add <b>Take Screenshot</b>, then <b>Extract Text from Image</b>. Select the screenshot as
          the image. Add <b>Base64 Encode</b> next. Tap its input, choose <b>Select Variable</b>
          and select <b>Screenshot</b> from <b>Take Screenshot</b>. Expand the action and set
          <b> Line Breaks</b> to <b>None</b>.
        </li>
        <li>
          <strong>Connect to Tandem</strong>
          Copy the <b>Upload address</b> above. Add <b>Get Contents of URL</b>, paste the address
          into the URL field and expand the action. Set <b>Method</b> to <b>POST</b>.
          <p>
            Under <b>Headers</b>, add a field named <code>Authorization</code>. Return to Tandem,
            tap <b>Create token</b>, then <b>Copy header</b>. Paste the entire value into that
            field. It already includes <code>Bearer</code>. Keep the token and configured shortcut
            private.
          </p>
        </li>
        <li>
          <strong>Send both fields</strong>
          Choose <b>Request Body → JSON → Add new field → Text</b>. Name it{' '}
          <code>receipt_text</code>. Tap the value, choose <b>Select Variable</b> and tap the output
          of <b>Extract Text from Image</b>. Add a second <b>Text</b> field named{' '}
          <code>receipt_image</code>. Select the output of <b>Base64 Encode</b> as its value.
        </li>
        <li>
          <strong>Show the result</strong>
          Add <b>Get Dictionary Value</b>. Set the key to <code>message</code> and the dictionary to
          the output of <b>Get Contents of URL</b>. Add <b>Show Notification</b> and select the
          dictionary value as its text.
        </li>
        <li>
          <strong>Assign the Action Button</strong>
          Save the shortcut. Open <b>Settings → Action Button</b> on your iPhone, swipe to{' '}
          <b>Shortcut</b>, tap <b>Choose a Shortcut</b> and select <b>Save to Tandem</b>.
        </li>
      </ol>
      <p>
        <b>First capture.</b> Once the payment is done, keep the recipient, amount, date, time, and
        reference visible. Hold the Action Button and allow the requested permissions. Wait for{' '}
        <b>Payment captured</b> before locking your phone. Tandem checks the receipt in the
        background.
      </p>
      <p>
        <b>Failed to record</b> holds receipts outside your totals. Open the receipt in Review to
        correct, retry, or discard it.
        <b> Needs confirmation</b> lists payments already in your totals. Check the amount here if
        the receipt only showed the last four digits of the reference.
      </p>
      <p>
        A missing bank stays blank. For receipts without a year, use a payment from today or
        yesterday in India.
      </p>
      <p>
        <b>Privacy.</b> Supabase stores the screenshot and extracted text privately. Cloudflare AI
        may receive both to check the payment. Your household can view unresolved receipts. Tandem
        removes the image and text when it records the payment, finds a duplicate, or you discard
        the receipt.
      </p>
    </details>
  )
}

function Notifications({ partner }: { partner: string }) {
  const [on, setOn] = useState<boolean>()
  const [message, setMessage] = useState('')
  useEffect(() => {
    listening().then(setOn, () => setOn(false))
  }, [])
  async function toggle() {
    setOn(undefined)
    setMessage('')
    try {
      await (on ? stop() : start())
      if (on) localStorage.quiet = 'yes'
      else delete localStorage.quiet
      setOn(!on)
    } catch (err) {
      setOn(on)
      setMessage((err as Error).message)
    }
  }
  return (
    <section className="panel">
      <h2>When {partner} pays</h2>
      {supported ? (
        <>
          <p>
            Get one notification with the shop and amount when {partner}’s payment is added by the
            shortcut. Nothing else is sent.
          </p>
          {message && (
            <div role="alert" className="alert">
              {message}
            </div>
          )}
          <button className="secondary" disabled={on === undefined} onClick={toggle}>
            {on ? <BellOff /> : <Bell />}
            {on ? 'Turn off on this phone' : 'Notify this phone'}
          </button>
        </>
      ) : (
        <p>
          On iPhone, open Tandem in Safari and choose <b>Share → Add to Home Screen</b>. Then open
          Tandem from your Home Screen and come back here to turn on notifications.
        </p>
      )}
    </section>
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
  const [find, setFind] = useState('')
  const rules = data.rules
    .filter((r) =>
      `${r.name} ${r.label} ${r.category}`.toLowerCase().includes(find.trim().toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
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
        <UPISetup />
      </section>
      {canNotify && (
        <Notifications
          partner={data.members
            .filter((m) => m !== me)
            .map((m) => m.name)
            .join(' or ')}
        />
      )}
      <section className="panel">
        <div className="sectionHead">
          <h2>Remembered merchants</h2>
          {data.rules.length > 0 && <span className="muted">{data.rules.length}</span>}
        </div>
        <p>These corrections apply to future matches for both of you.</p>
        {data.rules.length > 5 && (
          <input
            type="search"
            aria-label="Search remembered merchants"
            placeholder="Search by name or category"
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
        )}
        {rules.length === 0 && (
          <small>{data.rules.length ? 'No matches.' : 'No saved corrections yet.'}</small>
        )}
        {rules.length > 0 && (
          <div className="rules" tabIndex={0} role="group" aria-label="Remembered merchants">
            {rules.map((r) => (
              <div key={r.label} className="rule">
                <div>
                  {r.name}
                  <small>
                    {r.category}
                    {r.label !== r.name.toLowerCase() && ` · Printed as “${r.label}”`}
                  </small>
                </div>
                <button
                  className="danger"
                  aria-label={'Forget ' + r.name}
                  disabled={busy}
                  onClick={() =>
                    perform('forget_merchant', { original_label: r.label }, 'Correction removed')
                  }
                >
                  Forget
                </button>
              </div>
            ))}
          </div>
        )}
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
          <button
            onClick={async () => {
              await stop().catch(() => {})
              db?.auth.signOut()
            }}
          >
            <LogOut />
            Sign out
          </button>
        )}
      </section>
    </div>
  )
}
