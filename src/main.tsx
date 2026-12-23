import { groupPurchases, net, put, shiftMonth, summarize } from './analytics'
import type { Selection } from './Summary'
import {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  FileWarning,
  Clock3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  House,
  ChartNoAxesCombined,
  ArrowLeftRight,
  ListChecks,
  ChevronDown,
  ListFilter,
  Moon,
  PiggyBank,
  Plus,
  Sun,
} from 'lucide-react'
import Scene, { Backdrop, Maker, Outro, RIDE, stops, still, Tale, type News } from './Scene'
import { Avatar, MerchantIcon } from './shared'
import { Editor, Preferences } from './forms'
import { SavingEditor, Savings } from './Savings'
import {
  db,
  demo,
  showcase,
  type Capture,
  rpc,
  exportCsv,
  localTime,
  money,
  monthTitle,
  type Entry,
  type Ledger,
  type Saving,
} from './data'
import { startByDefault } from './push'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import './style.css'

function applyTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')!
    .setAttribute('content', dark ? '#0a1030' : '#a9d9ea')
}
applyTheme(localStorage.theme !== 'light')

const Summary = lazy(() => import('./Summary'))
const pages = ['Home', 'Analytics', 'Transactions', 'Savings', 'Review'] as const
type Page = (typeof pages)[number] | 'Settings'
const icons = [House, ChartNoAxesCombined, ArrowLeftRight, PiggyBank, ListChecks]
function Logo() {
  return (
    <div className="word">
      <img src="/tandem.svg" alt="" />
      Tandem
    </div>
  )
}
function Login() {
  const [message, setMessage] = useState('')
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setMessage('Signing in…')
    const { error } = await db!.auth.signInWithPassword({
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
    })
    if (error) setMessage(error.message)
  }
  return (
    <main className="center">
      <Scene />
      <form className="panel login" onSubmit={login}>
        <Logo />
        <h1>Welcome back</h1>
        {db ? (
          <>
            <label>
              Email
              <input type="email" name="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input name="password" type="password" required autoComplete="current-password" />
            </label>
            <button className="btn">
              Sign in <ArrowRight />
            </button>
            <small role="alert">{message}</small>
          </>
        ) : (
          <p>Set up Supabase to sign in to this household.</p>
        )}
      </form>
    </main>
  )
}
function App() {
  const [session, setSession] = useState(demo ? 'demo' : '')
  const [state, setState] = useState<Ledger>()
  const [err, setErr] = useState('')
  const revision = useRef(0)
  async function refresh() {
    const run = ++revision.current
    try {
      const data = await rpc<Ledger>('ledger')
      if (run === revision.current) {
        setState(data)
        setErr('')
      }
    } catch (e) {
      if (run === revision.current) {
        setErr((e as Error).message)
        setState(undefined)
      }
    }
  }
  useEffect(() => {
    const listener = db?.auth.onAuthStateChange((_, s) => setSession(s?.user.id ?? ''))
    return () => listener?.data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    setState(undefined)
    setErr('')
    if (!session) return
    refresh()
    function visible() {
      if (!document.hidden) refresh()
    }
    window.addEventListener('focus', visible)
    // Coming back to the Home Screen app does not always count as focus.
    document.addEventListener('visibilitychange', visible)
    return () => {
      revision.current++
      window.removeEventListener('focus', visible)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [session])
  useEffect(() => {
    if (!state?.captures.some((c) => !c.reason)) return
    const timer = setTimeout(() => {
      if (!document.hidden) refresh()
    }, 4000)
    return () => clearTimeout(timer)
  }, [state])
  const ready = Boolean(state)
  useEffect(() => {
    if (ready) return startByDefault()
  }, [ready])
  if (!session) return <Login />
  if (!state || (!demo && state.me !== session))
    return (
      <div className="center">
        <Scene />
        <Logo />
        {err ? (
          <>
            <p role="alert">{err}</p>
            <button onClick={refresh}>Retry</button>
            <button onClick={() => db?.auth.signOut()}>Sign out</button>
          </>
        ) : (
          <p>Opening your household…</p>
        )}
      </div>
    )
  return <Home data={state} refresh={refresh} />
}

const ids = ({ entries, captures }: Ledger) => [
  ...entries.slice(0, 300).map((e) => e.id),
  ...captures.filter((c) => c.reason).map((c) => c.id),
]
function Home({ data, refresh }: { data: Ledger; refresh: () => Promise<void> }) {
  const { entries, savings, goals } = data
  const members = [...data.members].sort((a, b) => a.name.localeCompare(b.name))
  const me = members.find((m) => m.id === data.me)!
  const [page, setPage] = useState<Page>('Home'),
    [month, setMonth] = useState(localTime().slice(0, 7))
  const content = useRef<HTMLElement>(null)
  const activeTab = useRef<HTMLButtonElement>(null)
  const lastTab = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    const from = lastTab.current
    const to = activeTab.current
    lastTab.current = to
    if (still()) return

    const reveal = content.current!.animate(
      [
        { opacity: 0.45, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' },
    )
    if (from && to) {
      const shift = from.offsetLeft - to.offsetLeft
      const scale = from.offsetWidth / to.offsetWidth
      to.querySelector('.navPill')!.animate(
        [{ transform: `translateX(${shift}px) scaleX(${scale})` }, { transform: 'none' }],
        { duration: 330, easing: 'cubic-bezier(.22,.85,.25,1)' },
      )
    }
    return () => reveal.cancel()
  }, [page])
  const [selection, setSelection] = useState<Selection>({})
  const [filters, setFilters] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [dialog, setDialog] = useState<Entry | Capture | 'new' | null>(null)
  const [saving, setSaving] = useState<Partial<Saving> | null>(null)
  const [notice, setNotice] = useState('')
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  function toggleTheme() {
    applyTheme(!dark)
    localStorage.theme = dark ? 'light' : 'dark'
    setDark(!dark)
  }
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 3000)
      return () => clearTimeout(t)
    }
  }, [notice])
  const today = localTime().slice(0, 10)
  const review = entries.filter((e) => e.review)
  const failed = data.captures.filter((c) => c.reason)
  const processing = data.captures.filter((c) => !c.reason)
  const reviewCount = review.length + failed.length
  // Payments from the Shortcut land on Home once per phone. A first visit starts from now.
  const [seen, setSeen] = useState<string[]>(() => {
    const saved = localStorage.getItem('seen:' + me.id)
    // The public demo keeps one payment back, so that a visitor sees it land.
    return saved ? JSON.parse(saved) : ids(data).slice(showcase ? 1 : 0)
  })
  const arrived = entries.slice(0, 100).filter((e) => e.captured && !seen.includes(e.id))
  const missed = failed.filter((c) => !seen.includes(c.id)).length
  const [landed, setLanded] = useState<{ entries: Entry[]; missed: number; news: News }>()
  const waiting = arrived.length + missed > 0
  useEffect(() => {
    localStorage.setItem('seen:' + me.id, JSON.stringify(seen))
  }, [seen])
  useEffect(() => {
    if (page !== 'Home' || dialog || saving || !waiting) return
    const timer = setTimeout(() => {
      const payer = arrived.length === 1 && arrived[0].payer
      setLanded({
        entries: arrived,
        missed,
        news: {
          caught: arrived.length,
          missed: missed > 0,
          by: payer ? (payer === members[0].id ? 'sprig' : 'luna') : undefined,
        },
      })
      setSeen(ids(data))
    }, RIDE + 150)
    return () => clearTimeout(timer)
  }, [data, page, dialog, saving, waiting])
  const gain = net(
    (waiting ? arrived : (landed?.entries ?? [])).filter((e) => e.paid_at.startsWith(month)),
  )
  function headline({ entries: [first, ...more], missed }: NonNullable<typeof landed>) {
    const help = missed
      ? `${missed === 1 ? 'One receipt' : missed + ' receipts'} missed the basket. Tap to sort ${missed === 1 ? 'it' : 'them'}.`
      : ''
    if (!first) return help
    const payer = members.find((m) => m.id === first.payer)!
    const caught = more.length
      ? `${more.length + 1} new since you last looked: ${fmt(net([first, ...more]))}.`
      : payer === me
        ? `Caught it! ${fmt(first.amount)} at ${first.merchant}.`
        : `${payer.name} paid ${fmt(first.amount)} at ${first.merchant}.`
    return [caught, help].filter(Boolean).join(' ')
  }
  async function done(message: string) {
    setDialog(null)
    setSaving(null)
    setNotice(message)
    await refresh()
  }
  function navigate(next: Page, filter: Selection = {}) {
    setLanded(undefined)
    setFilters(false)
    setSelection(filter)
    setPage(next)
    window.scrollTo(0, 0)
  }
  const fmt = hidden ? () => '₹••••' : money
  const { current, bills } = summarize(entries, month, today)
  const monthName = monthTitle(month).split(' ')[0]
  const ongoing = today.startsWith(month)
  const goalSavings = goals.map((g) => ({
    ...g,
    left: Math.max(0, g.target - put(savings.filter((s) => s.goal === g.id))),
  }))
  const target = goals.reduce((sum, g) => sum + g.target, 0)
  const toGo = goalSavings.reduce((sum, g) => sum + g.left, 0)
  // Without a goal, the jar is simply half full.
  const jar = target ? Math.min(1, 1 - toGo / target) : put(savings) > 0 ? 0.5 : 0
  /* What the pair say on each page, drawn from the household's own numbers. */
  function tales(): string[] {
    const { purchases, days, length, daily, total } = current
    if (page === 'Settings') return ['The bike is on the stand. Tune anything you like.']
    if (page === 'Review')
      return reviewCount
        ? [
            `${reviewCount} ${reviewCount === 1 ? 'receipt' : 'receipts'} on the line. Pick one to sort it.`,
          ]
        : ['All sorted. We might nap.']
    if (page === 'Savings') {
      if (!savings.length) return ['An empty jar. Drop in the first coin.']
      return [
        ...goalSavings.map((g) =>
          g.left ? `${fmt(g.left)} to go for ${g.name}.` : `We made it to ${g.name}!`,
        ),
        `${fmt(put(savings))} put away so far.`,
      ]
    }
    if (!purchases.length) return [`A quiet road. No payments in ${monthName}.`]
    const shops = groupPurchases(purchases, 'merchant')
    const biggest = purchases.reduce((a, b) => (b.amount > a.amount ? b : a))
    const peak = Math.max(...daily)
    if (page === 'Analytics')
      return [
        `${monthName} ${daily.indexOf(peak) + 1} was the costliest day: ${fmt(peak)}.`,
        `${daily.filter((n) => !n).length} of ${days} days had no spending.`,
      ]
    if (page === 'Transactions')
      return [
        `${purchases.length} ${purchases.length === 1 ? 'payment' : 'payments'} at ${shops.length} ${shops.length === 1 ? 'place' : 'places'} in ${monthName}.`,
        `The last stop was ${purchases[0].merchant}.`,
      ]
    return [
      ongoing
        ? days === length
          ? `Last day of ${monthName}!`
          : `Day ${days} of ${length}. ${length - days} to go.`
        : `We finished ${monthName} at ${fmt(total)}.`,
      `Biggest stop: ${biggest.merchant}, ${fmt(biggest.amount)}.`,
      ...bills
        .filter((b) => ongoing && b.day < days && !b.payments.length)
        .map(
          (b) =>
            `${b.name} is usually about ${fmt(Math.round(b.amount / 100) * 100)} by ${monthName} ${b.day}. Not seen yet.`,
        ),
      ...(dark ? ['Each star is a day. Higher means more spent.'] : []),
    ]
  }
  const progress = (current.days - 1) / (current.length - 1)
  function list(rows: Entry[]) {
    if (!rows.length)
      return (
        <p className="empty">
          {page === 'Review' ? 'Nothing to review here.' : 'No transactions for this selection.'}
        </p>
      )
    return rows.map((e) => {
      const member = members.find((m) => m.id === e.payer)!
      const date = e.paid_at.startsWith(today)
        ? 'Today'
        : new Date(e.paid_at.slice(0, 10) + 'T00:00').toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: e.paid_at.startsWith(today.slice(0, 4)) ? undefined : 'numeric',
          })
      return (
        <button key={e.id} className="row entry" onClick={() => setDialog(e)}>
          <MerchantIcon {...e} />
          <span className="label">
            <span>{e.merchant}</span>
            <small>
              {date}
              {e.account && ' · ' + e.account}
              {page !== 'Home' && <span className="mobileCategory"> · {e.category}</span>}
              {e.review && <span className="reviewReason">{e.review}</span>}
            </small>
          </span>
          <span className="type">{e.category}</span>
          <Avatar member={member} alt={member !== members[0]} />
          <span className={'money ' + e.kind}>
            {e.kind === 'Refund' && '+'}
            {fmt(e.amount)}
            {e.kind !== 'Expense' && <small>{e.kind}</small>}
          </span>
        </button>
      )
    })
  }
  const {
    payer = '',
    category = '',
    account = '',
    merchant = '',
    kind = '',
    from = '',
    to = '',
    query = '',
  } = selection
  const custom = Boolean(from || to)
  const update = (patch: Selection) => setSelection({ ...selection, ...patch })
  function transactions() {
    const rows = (page === 'Review' ? review : entries).filter((e) => {
      const day = e.paid_at.slice(0, 10)
      return (
        (page === 'Review' ||
          (custom ? (!from || day >= from) && (!to || day <= to) : day.startsWith(month))) &&
        (!payer || e.payer === payer) &&
        (!category || e.category === category) &&
        (!account || (account === '__missing' ? !e.account : e.account === account)) &&
        (!kind || e.kind === kind) &&
        (!merchant || e.merchant === merchant) &&
        [e.merchant, e.notes, e.reference, e.app_reference, e.short_reference]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
    })
    const active = Boolean(payer || category || account || kind || merchant || custom)
    return (
      <>
        {page === 'Review' && (
          <>
            {processing.length > 0 && (
              <p className="processing" role="status">
                <Clock3 />
                Checking {processing.length} {processing.length === 1 ? 'receipt' : 'receipts'}…
              </p>
            )}
            {failed.length > 0 && (
              <section className="panel full">
                <div className="pair">
                  <h2>Failed to record</h2>
                  <b className="badge failed">{failed.length}</b>
                </div>
                <p className="muted">Excluded from totals until the payer saves the expense.</p>
                {failed.map((c) => {
                  const member = members.find((m) => m.id === c.payer)!
                  return (
                    <button key={c.id} className="row capture" onClick={() => setDialog(c)}>
                      <span className="logo failed">
                        <FileWarning />
                      </span>
                      <span className="label">
                        <span>{c.draft.merchant || 'Unidentified payment'}</span>
                        <small>
                          {member.name} ·{' '}
                          {new Date(c.created_at).toLocaleString('en-GB', {
                            day: 'numeric',
                            month: 'short',
                            hour: 'numeric',
                            minute: '2-digit',
                            hour12: true,
                          })}
                        </small>
                        <small>{c.reason}</small>
                      </span>
                      {c.draft.amounts.length === 1 && (
                        <span className="money">{fmt(c.draft.amounts[0])}</span>
                      )}
                      <ChevronRight />
                    </button>
                  )
                })}
              </section>
            )}
            <h2 className="confirmation">Needs confirmation</h2>
          </>
        )}
        <div className="tools">
          <input
            type="search"
            aria-label="Search transactions"
            placeholder="Search transactions"
            value={query}
            onChange={(e) => update({ query: e.target.value })}
          />
          <button
            className="secondary"
            aria-expanded={filters}
            onClick={() => setFilters(!filters)}
          >
            <ListFilter />
            Filters
          </button>
          <button
            className="secondary"
            disabled={!rows.length}
            onClick={() => exportCsv(rows, members)}
          >
            <Download />
            CSV
          </button>
          {(active || query) && (
            <button className="link" onClick={() => setSelection({})}>
              Clear
            </button>
          )}
        </div>
        {filters && (
          <div className="more">
            <label>
              Paid by
              <select value={payer} onChange={(e) => update({ payer: e.target.value })}>
                <option value="">Household</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Category
              <select value={category} onChange={(e) => update({ category: e.target.value })}>
                <option value="">All categories</option>
                {[...new Set(entries.map((e) => e.category))].sort().map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Account
              <select value={account} onChange={(e) => update({ account: e.target.value })}>
                <option value="">All accounts</option>
                <option value="__missing">Unassigned</option>
                {[...new Set(entries.map((e) => e.account))]
                  .filter(Boolean)
                  .sort()
                  .map((c) => (
                    <option key={c}>{c}</option>
                  ))}
              </select>
            </label>
            <label>
              Type
              <select value={kind} onChange={(e) => update({ kind: e.target.value })}>
                <option value="">All types</option>
                {['Expense', 'Transfer', 'Refund'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {page === 'Transactions' && (
              <>
                <label>
                  From
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => update({ from: e.target.value })}
                  />
                </label>
                <label>
                  To
                  <input type="date" value={to} onChange={(e) => update({ to: e.target.value })} />
                </label>
              </>
            )}
          </div>
        )}
        {active && (
          <p className="selection">
            {[
              members.find((m) => m.id === payer)?.name,
              category,
              account === '__missing' ? 'Unassigned' : account,
              kind,
              merchant,
              custom && (from === to ? from : (from || 'Start') + ' – ' + (to || 'Today')),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        <section className="panel full">
          <div className="pair">
            <h2>
              {rows.length} {rows.length === 1 ? 'transaction' : 'transactions'}
            </h2>
            <strong>{fmt(net(rows))}</strong>
          </div>
          {page === 'Review' && (
            <p className="muted">
              Across all months · Check the flagged payment details. These payments already count
              toward your totals.
            </p>
          )}
          {list(rows)}
        </section>
      </>
    )
  }
  return (
    <>
      {showcase && (
        <div className="demoBanner">Demo household · Fictional data · Refresh to reset</div>
      )}
      <div className="world" data-page={page} style={{ '--progress': progress } as CSSProperties}>
        <Scene
          stop={stops.indexOf(page)}
          progress={progress}
          waiting={reviewCount}
          saved={jar}
          daily={current.daily}
          length={current.length}
          news={landed?.news}
        />
        <header className="mast">
          <div className="head shell">
            <button onClick={() => navigate('Home')}>
              <Logo />
            </button>
            <nav className="nav">
              {pages.map((name, i) => {
                const Icon = icons[i]
                return (
                  <button
                    key={name}
                    ref={page === name ? activeTab : null}
                    className={page === name ? 'on' : ''}
                    aria-current={page === name ? 'page' : undefined}
                    onClick={() => navigate(name)}
                  >
                    {page === name && <span className="navPill" aria-hidden />}
                    <Icon />
                    {name}
                    {name === 'Review' && reviewCount > 0 && (
                      <b className={failed.length ? 'badge failed' : 'badge'}>{reviewCount}</b>
                    )}
                  </button>
                )
              })}
            </nav>
            <div className="right">
              <button
                className="theme"
                aria-label={dark ? 'Use light theme' : 'Use dark theme'}
                onClick={toggleTheme}
              >
                {dark ? <Sun /> : <Moon />}
              </button>
              <div className="line" />
              <button
                aria-label="Settings"
                title={'Settings · ' + me.name}
                onClick={() => navigate('Settings')}
              >
                <span className="flex">
                  {members.map((m, i) => (
                    <Avatar key={m.id} member={m} alt={i > 0} />
                  ))}
                </span>
                <ChevronDown />
              </button>
            </div>
          </div>
        </header>
        <main ref={content} className="shell">
          <div className="title">
            <h1>{page === 'Home' ? 'Overview' : page === 'Review' ? 'Needs review' : page}</h1>
            {page !== 'Settings' && (
              <div className="controls">
                {page !== 'Review' && !custom && (
                  <div className="month">
                    <button
                      aria-label="Previous month"
                      disabled={month === '1900-01'}
                      onClick={() => setMonth(shiftMonth(month, -1))}
                    >
                      <ChevronLeft />
                    </button>
                    <label className="date">
                      <CalendarDays />
                      {monthTitle(month)}
                      <input
                        type="month"
                        aria-label="Month"
                        min="1900-01"
                        max={today.slice(0, 7)}
                        value={month}
                        onChange={(e) => {
                          if (e.target.value && e.target.validity.valid) setMonth(e.target.value)
                        }}
                        onClick={(e) => {
                          try {
                            e.currentTarget.showPicker()
                          } catch {}
                        }}
                      />
                    </label>
                    <button
                      aria-label="Next month"
                      disabled={month >= today.slice(0, 7)}
                      onClick={() => setMonth(shiftMonth(month, 1))}
                    >
                      <ChevronRight />
                    </button>
                  </div>
                )}
                {page === 'Savings' ? (
                  <button className="btn" aria-label="Add savings" onClick={() => setSaving({})}>
                    <Plus />
                    Add savings
                  </button>
                ) : (
                  <button className="btn" aria-label="Add expense" onClick={() => setDialog('new')}>
                    <Plus />
                    Add expense
                  </button>
                )}
              </div>
            )}
          </div>
          <Tale
            key={page + month + (landed?.entries[0]?.id ?? landed?.missed ?? '')}
            lines={landed ? [headline(landed), ...tales()] : tales()}
            side={progress < 0.5 ? 'right' : 'left'}
            late={Boolean(landed)}
            open={landed?.missed ? () => navigate('Review') : undefined}
          />
          {page === 'Settings' ? (
            <Preferences data={data} me={me} dark={dark} toggle={toggleTheme} refresh={refresh} />
          ) : page === 'Savings' ? (
            <Savings
              data={data}
              members={members}
              month={month}
              fmt={fmt}
              open={setSaving}
              done={done}
            />
          ) : page === 'Transactions' || page === 'Review' ? (
            transactions()
          ) : (
            <Suspense fallback={<div className="empty">Loading spending…</div>}>
              <Summary
                entries={entries}
                captures={data.captures}
                members={members}
                month={month}
                today={today}
                analytics={page === 'Analytics'}
                hidden={hidden}
                gain={gain}
                landed={waiting ? undefined : landed}
                mask={() => setHidden(!hidden)}
                fmt={fmt}
                list={list}
                details={() => navigate('Analytics')}
                sort={() => navigate('Review')}
                open={(filter) => navigate('Transactions', filter)}
              />
            </Suspense>
          )}
          {demo && !showcase && (
            <footer>Local demo · Fictional data resets when the server restarts</footer>
          )}
          <Maker />
        </main>
        <Outro />
        {dialog && (
          <Editor
            entry={dialog !== 'new' && 'amount' in dialog ? dialog : undefined}
            capture={dialog !== 'new' && 'draft' in dialog ? dialog : undefined}
            me={me}
            owner={dialog === 'new' ? me : members.find((m) => m.id === dialog.payer)!}
            saved={savings.some((s) => dialog !== 'new' && s.entry === dialog.id)}
            move={(e) => {
              setDialog(null)
              setSaving({
                entry: e.id,
                amount: e.amount,
                saved_on: e.paid_at.slice(0, 10),
                place: 'SIP',
                notes: e.merchant,
              })
            }}
            close={() => setDialog(null)}
            done={done}
          />
        )}
        {saving && (
          <SavingEditor
            saving={saving}
            goals={goals}
            me={me}
            owner={members.find((m) => m.id === saving.saver) ?? me}
            close={() => setSaving(null)}
            done={done}
          />
        )}
        {notice && (
          <div role="status" className="notice">
            <Check />
            {notice}
          </div>
        )}
      </div>
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <>
    <Backdrop />
    <App />
  </>,
)
