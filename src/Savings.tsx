import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Banknote,
  Gem,
  Landmark,
  LockKeyhole,
  PiggyBank,
  Plus,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react'
import { put } from './analytics'
import {
  localTime,
  monthTitle,
  rpc,
  type Goal,
  type Ledger,
  type Member,
  type Saving,
} from './data'
import { Journey } from './Scene'
import { Avatar } from './shared'

const places: Record<string, typeof Gem> = {
  Bank: Landmark,
  'Fixed deposit': LockKeyhole,
  SIP: TrendingUp,
  PPF: ShieldCheck,
  Gold: Gem,
  Cash: Banknote,
  Other: PiggyBank,
}

function Sheet({
  title,
  detail,
  editable = true,
  saved,
  close,
  save,
  remove,
  children,
}: {
  title: string
  detail?: string
  editable?: boolean
  saved: boolean // already in the ledger, so it can be deleted
  close: () => void
  save: (form: FormData) => Promise<void>
  remove: () => Promise<void>
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    const form = new FormData(ev.currentTarget)
    const removing = (ev.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'remove'
    if (busy || !editable) return
    if (removing && !confirm('Delete this permanently?')) return
    setBusy(true)
    try {
      await (removing ? remove() : save(form))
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
          <h2>{title}</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {detail && <p>{detail}</p>}
        <fieldset disabled={!editable || busy}>
          {children}
          {error && <p role="alert">{error}</p>}
          {editable && (
            <div className="actions">
              <button className="btn" type="submit">
                {busy ? 'Saving…' : 'Save'}
              </button>
              {saved && (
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
const paise = (form: FormData, name: string) => Math.round(Number(form.get(name)) * 100)
const rupees = {
  type: 'number',
  step: '.01',
  min: '.01',
  max: '999999999.99',
  required: true,
  inputMode: 'decimal',
  placeholder: '0.00',
} as const

export function SavingEditor({
  saving: s,
  goals,
  me,
  owner,
  close,
  done,
}: {
  saving: Partial<Saving>
  goals: Goal[]
  me: Member
  owner: Member
  close: () => void
  done: (message: string) => Promise<void>
}) {
  return (
    <Sheet
      title={s.id ? 'Saving' : s.entry ? 'Move to savings' : 'Add savings'}
      detail={
        s.entry && !s.id
          ? 'This payment will stop counting as spending.'
          : `Saved by ${owner.name} · Never counts as spending`
      }
      editable={owner.id === me.id}
      saved={Boolean(s.id)}
      close={close}
      save={async (form) => {
        const item = {
          ...Object.fromEntries(form),
          id: s.id,
          entry: s.entry,
          amount: paise(form, 'amount'),
          goal: form.get('goal') || null,
        }
        await rpc('save_saving', { item })
        await done(s.id ? 'Saving updated' : 'Added to savings')
      }}
      remove={async () => {
        await rpc('delete_saving', { saving_id: s.id })
        await done('Saving deleted')
      }}
    >
      <div className="pair">
        <label>
          Amount (₹)
          <input name="amount" defaultValue={s.amount && s.amount / 100} {...rupees} />
        </label>
        <label>
          Date
          <input
            name="saved_on"
            type="date"
            required
            min="1900-01-01"
            max={localTime().slice(0, 10)}
            defaultValue={s.saved_on ?? localTime().slice(0, 10)}
          />
        </label>
        <label>
          Type
          <select name="kind" defaultValue={s.kind}>
            {['Saved', 'Already saved', 'Taken out'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Where
          <select name="place" defaultValue={s.place}>
            {Object.keys(places).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <small>
        Choose “Already saved” for money you had before Tandem. It joins the total, but not this
        month’s savings.
      </small>
      {goals.length > 0 && (
        <label>
          Goal
          <select name="goal" defaultValue={s.goal ?? ''}>
            <option value="">No goal</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Notes
        <input name="notes" maxLength={500} defaultValue={s.notes} placeholder="Optional" />
      </label>
    </Sheet>
  )
}

export function Savings({
  data: { savings, goals },
  members,
  month,
  fmt,
  open,
  done,
}: {
  data: Ledger
  members: Member[]
  month: string
  fmt: (n: number) => string
  open: (saving: Partial<Saving>) => void
  done: (message: string) => Promise<void>
}) {
  const [goal, setGoal] = useState<Partial<Goal> | null>(null)
  const rows = savings.filter((s) => s.saved_on.startsWith(month))
  const added = put(rows.filter((s) => s.kind === 'Saved'))
  const out = -put(rows.filter((s) => s.kind === 'Taken out'))
  const total = put(savings)
  const monthName = monthTitle(month).split(' ')[0]
  const by = (items: Saving[], m: Member) => put(items.filter((s) => s.saver === m.id))
  const spots = [...new Set(savings.map((s) => s.place))]
    .map((name) => {
      const items = savings.filter((s) => s.place === name)
      return { name, items, total: put(items) }
    })
    .sort((a, b) => b.total - a.total)
  function metric(label: string, value: number, detail: string) {
    return (
      <section key={label} className="panel">
        <p>{label}</p>
        <div className="big">{fmt(value)}</div>
        <small>{detail}</small>
      </section>
    )
  }
  return (
    <>
      <div className="metrics">
        {metric(
          `Saved in ${monthName}`,
          added,
          out
            ? `${fmt(out)} taken out`
            : `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`,
        )}
        {metric('Total savings', total, 'What you put in, to date')}
        {members.map((m) =>
          metric(
            m.name,
            by(savings, m),
            `${fmt(
              by(
                rows.filter((s) => s.kind === 'Saved'),
                m,
              ),
            )} in ${monthName}`,
          ),
        )}
      </div>
      <div className="grid">
        <section className="panel">
          <div className="pair">
            <h2>Goals</h2>
            <button className="link" onClick={() => setGoal({})}>
              <Plus />
              New goal
            </button>
          </div>
          {goals.map((g) => {
            const got = put(savings.filter((s) => s.goal === g.id))
            const share = Math.min(1, Math.max(0, got / g.target))
            return (
              <button key={g.id} className="goal" onClick={() => setGoal(g)}>
                <Journey progress={share} />
                <span className="barlabel">
                  <span>{g.name}</span>
                  <b>{share === 1 ? 'You made it!' : Math.floor(share * 100) + '%'}</b>
                </span>
                <small>
                  {fmt(got)} of {fmt(g.target)}
                </small>
              </button>
            )
          })}
          {!goals.length && (
            <p className="empty">Pick somewhere to ride to: a trip, a sofa, a rainy day.</p>
          )}
        </section>
        <section className="panel">
          <h2>Where it is</h2>
          <div className="legend">
            {members.map((m, i) => (
              <span key={m.id}>
                <i className="dot" style={{ background: i ? '#b49bde' : '#22916f' }} />
                {m.name}
              </span>
            ))}
          </div>
          <div className="bars">
            {spots.map(({ name, items, total }) => (
              <div key={name}>
                <div className="barlabel">
                  <span>{name}</span>
                  <b>{fmt(total)}</b>
                </div>
                <div
                  className="stack"
                  style={{ width: Math.max(0, (100 * total) / spots[0].total) + '%' }}
                >
                  {members.map((m) => (
                    <i
                      key={m.id}
                      title={m.name + ' · ' + fmt(by(items, m))}
                      style={{ flex: Math.max(0, by(items, m)) }}
                    />
                  ))}
                </div>
              </div>
            ))}
            {!spots.length && <p className="empty">Nothing here yet.</p>}
          </div>
        </section>
      </div>
      <section className="panel full">
        <h2>{monthTitle(month)}</h2>
        {rows.map((s) => {
          const member = members.find((m) => m.id === s.saver)!
          const Icon = Object.hasOwn(places, s.place) ? places[s.place] : PiggyBank
          return (
            <button key={s.id} className="row saving" onClick={() => open(s)}>
              <span aria-hidden className="logo">
                <Icon />
              </span>
              <span className="label">
                <span>{goals.find((g) => g.id === s.goal)?.name ?? s.place}</span>
                <small>
                  {[
                    new Date(s.saved_on + 'T00:00').toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                    }),
                    s.goal && s.place,
                    s.notes,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <Avatar member={member} alt={member !== members[0]} />
              <span className="money">
                {s.kind === 'Taken out' && '−'}
                {fmt(s.amount)}
                {s.kind !== 'Saved' && <small>{s.kind}</small>}
              </span>
            </button>
          )
        })}
        {!rows.length && <p className="empty">Nothing saved in {monthName} yet.</p>}
      </section>
      {goal && (
        <Sheet
          title={goal.id ? 'Edit goal' : 'New goal'}
          detail="You both see it, and either of you can add to it."
          saved={Boolean(goal.id)}
          close={() => setGoal(null)}
          save={async (form) => {
            const item = { id: goal.id, name: form.get('name'), target: paise(form, 'target') }
            await rpc('save_goal', { item })
            setGoal(null)
            await done('Goal saved')
          }}
          remove={async () => {
            await rpc('delete_goal', { goal_id: goal.id })
            setGoal(null)
            await done('Goal deleted. Its savings are still here.')
          }}
        >
          <label>
            What for?
            <input
              name="name"
              required
              maxLength={60}
              defaultValue={goal.name}
              placeholder="A trip, a sofa, a rainy day"
            />
          </label>
          <label>
            How much? (₹)
            <input name="target" defaultValue={goal.target && goal.target / 100} {...rupees} />
          </label>
        </Sheet>
      )}
    </>
  )
}
