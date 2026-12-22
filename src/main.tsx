import { Suspense, lazy, useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  House,
  LayoutGrid,
  ListFilter,
  Moon,
  Plus,
  ReceiptText,
  Search,
  Settings,
  ShoppingBag,
  Sun,
  TicketCheck,
} from 'lucide-react'
import { Avatar, categories } from './shared'
import { Editor, Preferences } from './forms'
import {
  db,
  demo,
  rpc,
  exportCsv,
  localTime,
  money,
  monthTitle,
  net,
  type Entry,
  type Ledger,
} from './data'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import './style.css'

const Summary = lazy(() => import('./Summary'))
const pages = ['Overview', 'Transactions', 'Needs review', 'Settings']
const icons = [LayoutGrid, ReceiptText, TicketCheck, Settings]
function Logo() {
  return (
    <div className="brand">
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
            <button className="primary">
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
    return () => {
      revision.current++
      window.removeEventListener('focus', visible)
    }
  }, [session])
  if (!session) return <Login />
  if (!state || (!demo && state.me !== session))
    return (
      <div className="center">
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

function Home({ data, refresh }: { data: Ledger; refresh: () => Promise<void> }) {
  const { entries, members } = data
  const me = members.find((m) => m.id === data.me)!
  const [page, setPage] = useState(0),
    [month, setMonth] = useState(localTime().slice(0, 7)),
    [payer, setPayer] = useState('')
  const [query, setQuery] = useState(''),
    [cat, setCat] = useState(''),
    [account, setAccount] = useState('')
  const [range, setRange] = useState(['', ''])
  const [filters, setFilters] = useState(false),
    [dialog, setDialog] = useState<Entry | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const [dark, setDark] = useState(localStorage.theme === 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.theme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 3000)
      return () => clearTimeout(t)
    }
  }, [notice])
  function clear() {
    setCat('')
    setAccount('')
    setQuery('')
    setRange(['', ''])
    setFilters(false)
  }
  function navigate(i: number) {
    clear()
    setPayer('')
    setPage(i)
    window.scrollTo(0, 0)
  }
  function step(n: number) {
    const d = new Date(month + '-01T12:00Z')
    d.setUTCMonth(d.getUTCMonth() + n)
    setMonth(d.toISOString().slice(0, 7))
  }
  const review = entries.filter((e) => e.review)
  const all = page === 2 ? review : entries
  const inPeriod = all.filter(
    (e) =>
      page === 2 ||
      (page === 1 && range.some(Boolean)
        ? (!range[0] || e.paid_at.slice(0, 10) >= range[0]) &&
          (!range[1] || e.paid_at.slice(0, 10) <= range[1])
        : e.paid_at.startsWith(month)),
  )
  const rows = inPeriod.filter(
    (e) =>
      (!payer || e.payer === payer) &&
      (!cat || e.category === cat) &&
      (!account || (account === '__missing' ? !e.account : e.account === account)) &&
      [e.merchant, e.notes, e.reference]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const custom = page === 1 && range.some(Boolean)
  return (
    <div className="shell">
      <aside>
        <Logo />
        <nav>
          {pages.map((p, i) => {
            const Icon = icons[i]
            return (
              <button key={p} className={page === i ? 'current' : ''} onClick={() => navigate(i)}>
                <Icon />
                <span>{p}</span>
                {i === 2 && review.length > 0 && <b>{review.length}</b>}
              </button>
            )
          })}
        </nav>
        <div className="bottom">
          <button className="theme" onClick={() => setDark(!dark)}>
            {dark ? <Sun /> : <Moon />}
            {dark ? 'Light' : 'Dark'} mode
          </button>
          <button className="profile" onClick={() => navigate(3)}>
            <Avatar member={me} alt={me !== members[0]} />
            <span>
              {me.name}
              <small>{demo ? 'Demo household' : 'My household'}</small>
            </span>
            <ChevronRight />
          </button>
        </div>
      </aside>
      <main className="content">
        <div className="mobileHead">
          <Logo />
          <button aria-label="My profile" onClick={() => navigate(3)}>
            <Avatar member={me} />
          </button>
        </div>
        <header>
          <div>
            <h1>{pages[page]}</h1>
            {page === 2 && <p>Across all months · {review.length} to check</p>}
          </div>
          <div className="toolbar">
            {page < 2 && !custom && (
              <div className="calendar">
                <button aria-label="Previous month" onClick={() => step(-1)}>
                  <ChevronLeft />
                </button>
                <span>
                  <CalendarDays />
                  {monthTitle(month)}
                  <input
                    type="month"
                    aria-label="Month"
                    value={month}
                    onChange={(e) => e.target.value && setMonth(e.target.value)}
                    onClick={(e) => {
                      try {
                        e.currentTarget.showPicker()
                      } catch {}
                    }}
                  />
                </span>
                <button aria-label="Next month" onClick={() => step(1)}>
                  <ChevronRight />
                </button>
              </div>
            )}
            {page !== 3 && (
              <button className="primary add" onClick={() => setDialog('new')}>
                <Plus />
                Add expense
              </button>
            )}
          </div>
        </header>
        {page === 3 ? (
          <Preferences
            data={data}
            me={me}
            dark={dark}
            toggle={() => setDark(!dark)}
            refresh={refresh}
          />
        ) : (
          <>
            <div className="tabs">
              {[{ id: '', name: 'Household' }, ...members].map((m, i) => (
                <button
                  key={m.id}
                  className={m.id === payer ? 'selected' : ''}
                  onClick={() => setPayer(m.id)}
                >
                  {i === 0 ? <House /> : <Avatar member={members[i - 1]} alt={i > 1} />}
                  {m.name}
                </button>
              ))}
            </div>
            {page === 0 ? (
              <Suspense fallback={<div className="blank">Loading spending…</div>}>
                <Summary
                  rows={rows}
                  month={month}
                  members={members}
                  payer={payer}
                  open={(by, value) => {
                    if (by === 'merchant') setQuery(value)
                    else if (by === 'account') setAccount(value)
                    else setCat(value)
                    setFilters(Boolean(value))
                    setPage(1)
                  }}
                />
              </Suspense>
            ) : (
              <>
                <div className="filters">
                  <div className="search">
                    <Search />
                    <input
                      type="search"
                      placeholder="Search transactions"
                      aria-label="Search transactions"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <button
                    className={'outline ' + (filters ? 'active' : '')}
                    onClick={() => setFilters(!filters)}
                  >
                    <ListFilter />
                    Filters
                  </button>
                  <button
                    className="outline"
                    disabled={!rows.length}
                    onClick={() => exportCsv(rows, members)}
                  >
                    <Download />
                    CSV
                  </button>
                </div>
                {filters && (
                  <div className="more">
                    <label>
                      Category
                      <select value={cat} onChange={(e) => setCat(e.target.value)}>
                        <option value="">All categories</option>
                        {[...new Set(entries.map((e) => e.category))].sort().map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Account
                      <select value={account} onChange={(e) => setAccount(e.target.value)}>
                        <option value="">All accounts</option>
                        <option value="__missing">Unassigned</option>
                        {[...new Set(entries.map((e) => e.account))].filter(Boolean).map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    {page === 1 &&
                      ['From', 'To'].map((label, i) => (
                        <label key={label}>
                          {label}
                          <input
                            type="date"
                            value={range[i]}
                            onChange={(e) =>
                              setRange(range.map((v, j) => (i === j ? e.target.value : v)))
                            }
                          />
                        </label>
                      ))}
                    <button onClick={clear}>Clear</button>
                  </div>
                )}
              </>
            )}
            <section className="panel activity">
              <div className="sectionHead">
                <h2>{page === 0 ? 'Recent transactions' : rows.length + ' transactions'}</h2>
                {page === 0 ? (
                  <button className="link" onClick={() => setPage(1)}>
                    View all <ArrowRight />
                  </button>
                ) : (
                  <strong>{money(net(rows))}</strong>
                )}
              </div>
              <div className="row labels">
                <span>Merchant</span>
                <span>Category</span>
                <span>Paid by</span>
                <span>Date</span>
                <span>Amount</span>
              </div>
              {(page === 0 ? rows.slice(0, 6) : rows).map((e) => {
                const m = members.find((x) => x.id === e.payer)!
                const Icon = Object.hasOwn(categories, e.category)
                  ? categories[e.category]
                  : ShoppingBag
                const date = new Date(e.paid_at).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  ...(page === 2 || custom ? { year: 'numeric' } : {}),
                })
                return (
                  <button className="row entry" key={e.id} onClick={() => setDialog(e)}>
                    <span className="merchant">
                      <span
                        className={'icon c' + (Object.keys(categories).indexOf(e.category) % 6)}
                      >
                        <Icon />
                      </span>
                      <span>
                        <strong>{e.merchant}</strong>
                        <small>
                          {e.review || e.account || 'Unassigned'}
                          <span className="mobileDate"> · {date}</span>
                        </small>
                      </span>
                    </span>
                    <span>
                      <span className="tag">{e.category}</span>
                    </span>
                    <span className="paidby">
                      <Avatar member={m} alt={m !== members[0]} />
                      {m.name}
                    </span>
                    <span>{date}</span>
                    <span className={'value ' + e.kind}>
                      {e.kind === 'Refund' && '+'}
                      {money(e.amount)}
                      {e.kind !== 'Expense' && <small>{e.kind}</small>}
                    </span>
                  </button>
                )
              })}
              {!rows.length && (
                <div className="blank">
                  <ReceiptText />
                  {page === 2 ? 'Nothing to review here.' : 'No transactions for this selection.'}
                </div>
              )}
            </section>
          </>
        )}
        {demo && <footer>Local demo · Fictional data resets when the server restarts</footer>}
      </main>
      {dialog && (
        <Editor
          entry={dialog === 'new' ? undefined : dialog}
          me={me}
          owner={dialog === 'new' ? me : members.find((m) => m.id === dialog.payer)!}
          close={() => setDialog(null)}
          done={async (msg) => {
            setDialog(null)
            setNotice(msg)
            await refresh()
          }}
        />
      )}
      {notice && (
        <div role="status" className="notice">
          <Check />
          {notice}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
