import { useEffect, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'
import { groupPurchases, net, summarize } from './analytics'
import { download, monthTitle, type Entry } from './data'
import { still } from './Scene'

const stickers: Record<string, [string, string]> = {
  Food: ['🍜', '#fdeacb'],
  Groceries: ['🥕', '#dfe8d6'],
  Shopping: ['🛍️', '#fbe0e6'],
  Fuel: ['⛽', '#f9dcd4'],
  Parking: ['🅿️', '#dbe6f7'],
  Transport: ['🚆', '#d9e8f4'],
  Entertainment: ['🎟️', '#e2dcee'],
  Healthcare: ['🩹', '#f6e0d3'],
  Utilities: ['💡', '#fbf2c4'],
  Rent: ['🏠', '#e9e2d5'],
  Travel: ['✈️', '#d6ecf0'],
  Education: ['📚', '#e6dfd2'],
  'Personal Care': ['🫧', '#dcedf3'],
  Subscriptions: ['📺', '#e0dff2'],
  Refunds: ['↩️', '#d8f0e4'],
}
/* Sizes below are for a picture 440 wide. The saved one is three times as large. */
const SCALE = 3
const WIDTH = 440
const PAPER = { x: 32, y: 45, width: 376 }
const ROW = 55
const PRINTING = 2600
const ink = '#28243a'
const faint = '#6d687a'
const font = (size: number, weight: number) => `${weight} ${size}px "Manrope Variable", sans-serif`

interface Slip {
  title: string
  total: string
  detail: string
  rows: { name: string; amount: string }[]
}
function sheet(canvas: HTMLCanvasElement, width: number, height: number) {
  canvas.width = width * SCALE
  canvas.height = height * SCALE
  const pen = canvas.getContext('2d')!
  pen.scale(SCALE, SCALE)
  pen.textBaseline = 'middle'
  return pen
}
async function load(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}
function drawPaper(slip: Slip, logo: HTMLImageElement, pair: HTMLImageElement) {
  const { width } = PAPER
  const top = 194
  const end = top + slip.rows.length * ROW
  const height = end + 224
  const paper = document.createElement('canvas')
  const pen = sheet(paper, width, height)
  function write(
    text: string,
    [x, y]: [number, number],
    [size, weight]: [number, number],
    color = ink,
    align: CanvasTextAlign = 'center',
    room = width - 48,
  ) {
    pen.font = font(size, weight)
    pen.fillStyle = color
    pen.textAlign = align
    pen.fillText(text, x, y, room)
  }
  const middle = width / 2
  const right = width - 24
  // The torn edge
  const teeth = 20
  pen.fillStyle = '#fffdf7'
  pen.moveTo(0, 0)
  pen.lineTo(width, 0)
  for (let i = 0; i <= teeth * 2; i++)
    pen.lineTo(width - (i * width) / (teeth * 2), height - (i % 2 ? 0 : 10))
  pen.fill()

  pen.drawImage(logo, middle - 48, 41, 26, 20)
  write('Tandem', [middle - 15, 51], [16, 800], ink, 'left')
  write(slip.title, [middle, 86], [14, 600], faint)
  write(slip.total, [middle, 128], [46, 800])
  write(slip.detail, [middle, 167], [13, 600], faint)

  pen.strokeStyle = '#d5d1cb'
  pen.lineWidth = 1.5
  pen.setLineDash([5, 4])
  for (let i = 0; i <= slip.rows.length; i++) {
    pen.beginPath()
    pen.moveTo(24, top + i * ROW)
    pen.lineTo(right, top + i * ROW)
    pen.stroke()
  }
  slip.rows.forEach(({ name, amount }, i) => {
    const y = top + (i + 0.5) * ROW
    const [sticker, tint] = stickers[name] ?? ['🧾', '#e8e6e1']
    const color = name === 'Refunds' ? '#187457' : ink
    pen.fillStyle = tint
    pen.beginPath()
    pen.arc(42, y, 18, 0, 7)
    pen.fill()
    write(sticker, [42, y + 1], [18, 400])
    write(name, [73, y], [16, 500], color, 'left', 160)
    write(amount, [right, y], [16, 700], color, 'right', 130)
  })
  write('Total', [24, end + 31], [19, 800], ink, 'left')
  write(slip.total, [right, end + 31], [19, 800], ink, 'right', 240)
  pen.drawImage(pair, middle - 69, end + 58, 138, 114)
  write('Thanks for riding together', [middle, end + 188], [13, 600], faint)
  return { paper, height }
}
/* The picture on screen is the one that gets saved, so the two always match. */
function drawScene(canvas: HTMLCanvasElement, { paper, height }: ReturnType<typeof drawPaper>) {
  const full = PAPER.y + height + 38
  const pen = sheet(canvas, WIDTH, full)
  const sky = pen.createLinearGradient(0, 0, 0, full)
  sky.addColorStop(0, '#23265c')
  sky.addColorStop(0.44, '#7d4a86')
  sky.addColorStop(0.8, '#e98263')
  sky.addColorStop(1, '#ffc27a')
  const shade = pen.createLinearGradient(0, PAPER.y, 0, PAPER.y + 34)
  shade.addColorStop(0, '#0006')
  shade.addColorStop(1, '#0000')
  const slot = pen.createLinearGradient(0, 34, 0, 56)
  slot.addColorStop(0, '#120f2c')
  slot.addColorStop(1, '#5a4a86')
  return (out: number) => {
    pen.fillStyle = sky
    pen.fillRect(0, 0, WIDTH, full)
    pen.fillStyle = '#e9fbffaa'
    for (let i = 0; i < 44; i++)
      pen.fillRect((i * i * 17.3 + i * 29) % WIDTH, (i * full * 0.618) % full, 1.6, 1.6)
    pen.save()
    pen.beginPath()
    pen.rect(0, PAPER.y, WIDTH, full)
    pen.clip()
    pen.drawImage(paper, PAPER.x, PAPER.y - (1 - out) * height, PAPER.width, height)
    pen.fillStyle = shade
    pen.fillRect(PAPER.x, PAPER.y, PAPER.width, Math.min(34, out * height))
    pen.restore()
    pen.fillStyle = slot
    pen.beginPath()
    pen.roundRect(16, 34, WIDTH - 32, 22, 11)
    pen.fill()
  }
}
export default function MonthReceipt({
  entries,
  month,
  today,
  hidden,
  fmt,
  unread,
  sort,
  close,
}: {
  entries: Entry[]
  month: string
  today: string
  hidden: boolean
  fmt: (n: number) => string
  unread: number // receipts from this month that are not in the total yet
  sort: () => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const show = useRef<(out: number) => void>(undefined)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const { current, previous, baseline } = summarize(entries, month, today)
  const { purchases, total, days } = current
  const ongoing = today.startsWith(month)
  const name = monthTitle(month)
  const refunds = net(purchases) - total
  const change = Math.round((100 * (total - baseline.total)) / baseline.total)
  const slip: Slip = {
    title: ongoing ? `1–${days} ${name}` : name,
    total: fmt(total),
    detail:
      `${purchases.length} ${purchases.length === 1 ? 'payment' : 'payments'}` +
      (ongoing
        ? ' so far'
        : hidden || baseline.total <= 0
          ? ''
          : ` · ${change ? `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than` : 'same as'} ${monthTitle(previous.month).split(' ')[0]}`),
    rows: [
      ...groupPurchases(purchases, 'category').map((g) => ({
        name: g.name,
        amount: fmt(g.total),
      })),
      ...(refunds ? [{ name: 'Refunds', amount: '−' + fmt(refunds) }] : []),
    ],
  }
  useEffect(() => {
    dialog.current!.showModal()
  }, [])
  // The app refreshes when you come back to it. Print again only if the receipt changed.
  const content = JSON.stringify(slip)
  useEffect(() => {
    let frame = 0
    let open = true
    Promise.all([
      load('/tandem.svg'),
      load('/pair.svg'),
      document.fonts.load(font(46, 800), '₹4'),
    ]).then(
      ([logo, pair]) => {
        if (!open) return
        const draw = drawScene(canvas.current!, drawPaper(slip, logo, pair))
        show.current = (out) => {
          cancelAnimationFrame(frame)
          draw(out)
        }
        setStatus('ready')
        if (still()) return draw(1)
        const began = performance.now()
        frame = requestAnimationFrame(function step(now) {
          const time = Math.min(1, Math.max(0, now - began) / PRINTING)
          draw(Math.ceil(time * 40) / 40)
          if (time < 1) frame = requestAnimationFrame(step)
        })
      },
      () => open && setStatus('failed'),
    )
    return () => {
      open = false
      cancelAnimationFrame(frame)
    }
  }, [content])
  function save() {
    show.current!(1)
    canvas.current!.toBlob(
      (blob) => {
        if (!blob) return setStatus('failed')
        const file = new File([blob], `Tandem-${name.replace(' ', '-')}.jpg`, { type: blob.type })
        // A phone offers Photos and chats. A computer keeps the file.
        if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] }))
          navigator.share({ files: [file] }).catch((e) => {
            if (e.name !== 'AbortError') download(file, file.name)
          })
        else download(file, file.name)
      },
      'image/jpeg',
      0.92,
    )
  }
  return (
    <dialog ref={dialog} className="print" aria-labelledby="printTitle" onClose={close}>
      <div className="pair">
        <h2 id="printTitle">{name.split(' ')[0]} receipt</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="roll">
        <canvas ref={canvas}>
          <p>{slip.title}</p>
          <p>{slip.detail}</p>
          <ul>
            {slip.rows.map((r) => (
              <li key={r.name}>
                {r.name} {r.amount}
              </li>
            ))}
            <li>Total {slip.total}</li>
          </ul>
        </canvas>
      </div>
      <div className="foot">
        {status === 'failed' && (
          <p role="alert">Could not draw the receipt. Close it and try again.</p>
        )}
        {unread > 0 && (
          <p>
            {unread === 1 ? '1 receipt is' : unread + ' receipts are'} not in this total yet.{' '}
            <button className="link" onClick={sort}>
              Open Review
            </button>
          </p>
        )}
        <button className="btn" disabled={status !== 'ready'} onClick={save}>
          <Download />
          Save picture
        </button>
      </div>
    </dialog>
  )
}
