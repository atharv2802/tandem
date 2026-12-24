import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import './scene.css'

/* One road, six places. The camera pans between them and the pair ride along. */
export const stops = ['Home', 'Analytics', 'Transactions', 'Savings', 'Review', 'Settings']
export const RIDE = 1150
export const LAND = 1050 // a receipt's fall, matching .falling in scene.css
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
/* A new page is there at once, and its parts rise into place one after another. */
export function arrive(parts: Iterable<Element>) {
  if (still()) return
  ;[...parts].forEach((part, i) =>
    part.animate([{ opacity: 0, transform: 'translateY(18px)' }, {}], {
      duration: 420,
      delay: Math.min(i, 6) * 50,
      easing: 'cubic-bezier(.2,.8,.2,1)',
      fill: 'backwards',
    }),
  )
}

/* Terrain is drawn from whole-number waves, so each tile repeats without a seam. */
let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
function ridge(
  width: number,
  base: number,
  waves: [count: number, height: number, shift: number][],
) {
  let path = `M0 400V${base}`
  for (let x = 0; x <= width; x += 10) {
    const y = waves.reduce((sum, [count, height, shift]) => {
      const turn = (count * x) / width + shift
      return sum - height * (1 - Math.abs((turn - Math.floor(turn)) * 2 - 1))
    }, base)
    path += `L${x} ${y.toFixed(1)}`
  }
  return path + 'V400Z'
}
function hills(
  width: number,
  base: number,
  waves: [count: number, height: number, shift: number][],
) {
  let path = `M0 400`
  for (let x = 0; x <= width; x += 10) {
    const y = waves.reduce(
      (sum, [count, height, shift]) =>
        sum - height * Math.sin(Math.PI * 2 * ((count * x) / width + shift)),
      base,
    )
    path += `L${x} ${y.toFixed(1)}`
  }
  return path + 'V400Z'
}
function pines(width: number, base: number, count: number, min: number, max: number) {
  let path = ''
  for (let i = 0; i < count; i++) {
    const h = min + (max - min) * random()
    const x = h / 2 + (width - h) * ((i + random()) / count)
    const p = (dx: number, dy: number) => `${(x + h * dx).toFixed(1)} ${(base - h * dy).toFixed(1)}`
    path += `M${p(0, 1)}L${p(0.15, 0.66)}L${p(0.07, 0.66)}L${p(0.22, 0.34)}L${p(0.1, 0.34)}L${p(0.28, -0.1)}L${p(-0.28, -0.1)}L${p(-0.1, 0.34)}L${p(-0.22, 0.34)}L${p(-0.07, 0.66)}L${p(-0.15, 0.66)}Z`
  }
  return path
}
const terrain = [
  {
    name: 'far',
    width: 1100,
    path: ridge(1100, 150, [
      [4, 62, 0.1],
      [7, 38, 0.4],
      [23, 10, 0],
      [61, 4, 0.3],
    ]),
  },
  {
    name: 'mid',
    width: 1300,
    path: hills(1300, 118, [
      [2, 24, 0.2],
      [5, 11, 0.6],
    ]),
  },
  {
    name: 'near',
    width: 1500,
    path:
      hills(1500, 172, [
        [3, 12, 0.55],
        [7, 4, 0.1],
      ]) + pines(1500, 178, 46, 26, 74),
  },
]
const sparks = Array.from({ length: 90 }, () => [
  random() * 100,
  random() ** 1.4 * 74,
  0.5 + random() ** 3 * 1.5,
])

/* Shooting stars. */
const Meteors = () => (
  <div className="meteors">
    {[0, 1, 2, 3, 4].map((i) => (
      <i key={i} />
    ))}
  </div>
)
const field = [0, 1].map(() =>
  Array.from(
    { length: 34 },
    () =>
      `radial-gradient(circle at ${(random() * 100).toFixed(1)}% ${(random() * 100).toFixed(1)}%, var(--spark) ${(0.5 + random()).toFixed(1)}px, transparent 2px)`,
  ).join(),
)
/* The air behind every page. */
export const Backdrop = () => (
  <div className="backdrop" aria-hidden>
    {field.map((background, i) => (
      <div key={i} className="field" style={{ background }} />
    ))}
    <Meteors />
    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
      <i key={i} className="mote" />
    ))}
  </div>
)

function Critter({
  kind,
  x,
  y,
  flip,
  arms,
  pose = 'stand',
  asleep,
}: {
  kind: 'sprig' | 'luna'
  x: number
  y: number
  flip?: boolean
  arms?: string
  pose?: 'stand' | 'sit' | 'ride'
  asleep?: boolean
}) {
  return (
    <g transform={`translate(${x} ${y})${flip ? ' scale(-1 1)' : ''}`}>
      <g className={'critter ' + kind}>
        {pose === 'stand' && <path className="limb" d="M-9-13V-3h4M8-13V-3h4" />}
        <g className="breath" transform={pose === 'stand' ? 'translate(0 -11)' : undefined}>
          {kind === 'sprig' ? (
            <g className="sway">
              <path className="stem" d="M0-53q-2-9 2-15" />
              <path className="leaf" d="M2-67c2-10 14-13 20-8-3 9-13 13-20 8Z" />
              <path className="leaf" d="M1-65c-4-9-14-10-19-5 4 8 13 10 19 5Z" />
            </g>
          ) : (
            <g className="sway">
              <path className="skin" d="M-1-48C-14-58-20-82-12-87S4-66 6-51Z" />
              <path className="skin" d="M4-50C0-64 2-88 11-89S17-66 13-49Z" />
              <path className="inner" d="M7-58C6-70 8-82 11-82S13-68 11-57Z" />
            </g>
          )}
          {kind === 'luna' && <circle className="tail" cx="-22" cy="-7" r="7" />}
          <path
            className="skin"
            d="M0-56C17-56 23-38 23-20 23-4 14 2 0 2S-23-4-23-20C-23-38-17-56 0-56Z"
          />
          <ellipse className="belly" cx="5" cy="-12" rx="13" ry="11" />
          {kind === 'sprig' ? (
            <>
              <path className="scarf flutter" d="M-15-25q-12-1-19 6l5 1-2 6q9-2 18-8Z" />
              <path className="scarf" d="M-21-27q21 9 43 0l1 6q-22 9-45 0Z" />
            </>
          ) : (
            <path
              className="star"
              d="m2-54 2.4 4 4.7.8-3.4 3.3.8 4.7L2-43.400l-4.5 2.2.9-4.7-3.4-3.3 4.7-.8Z"
            />
          )}
          {asleep ? (
            <path className="smile" d="M1-36q3 3 6 0M12-36q3 3 6 0" />
          ) : (
            <g className="eyes">
              <ellipse cx="4" cy="-36" rx="3.2" ry="4.2" />
              <ellipse cx="15.5" cy="-36" rx="3.2" ry="4.2" />
              <g fill="#fff">
                <circle cx="5.2" cy="-37.6" r="1.2" />
                <circle cx="16.7" cy="-37.6" r="1.2" />
              </g>
            </g>
          )}
          <path className="smile" d={asleep ? 'M9-30h2' : 'M7-31q3 3.5 6 0'} />
          <circle className="cheek" cx="-1" cy="-30" r="3" />
          <circle className="cheek" cx="19.5" cy="-30" r="2.6" />
          {arms && <path className="limb" d={arms} />}
        </g>
        {pose === 'sit' && <path className="limb" d="M2 0h16M-4 1h14" />}
      </g>
    </g>
  )
}
/* An unsorted receipt, which has opinions. */
function Receipt({ x, y, glum }: { x: number; y: number; glum?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} className="receipt-pal">
      <path className="paper" d="M-12 0h24v31l-4-3-4 3-4-3-4 3-4-3-4 3Z" />
      <path className="ink" d="M-7 21H7M-7 25H2" />
      <path className="smile" d={glum ? 'M-4 16q4-4 8 0' : 'M-4 14q4 4 8 0'} />
      <circle cx="-5" cy="8" r="1.9" />
      <circle cx="5" cy="8" r="1.9" />
    </g>
  )
}
function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 124)`}>
      <circle className="tyre" r="25" />
      <path className="spokes" d="M-23 0H23M0-23V23M-16-16 16 16M16-16-16 16" />
      <circle className="hub" r="3.5" />
    </g>
  )
}
const seats = [58, 104]
/* Hip, knee and foot for one leg at a given crank angle. */
function leg(seat: number, angle: number) {
  const hip = [seat + 3, 81],
    foot = [seat + 9 + 9 * Math.cos(angle), 121 + 9 * Math.sin(angle)]
  const dx = foot[0] - hip[0],
    dy = foot[1] - hip[1],
    length = Math.hypot(dx, dy),
    bend = Math.sqrt(Math.max(0, 27 ** 2 - (length / 2) ** 2)) / length
  const f = (n: number) => n.toFixed(1)
  return `M${f(hip[0])} ${f(hip[1])}L${f(hip[0] + dx / 2 + dy * bend)} ${f(hip[1] + dy / 2 - dx * bend)}L${f(foot[0])} ${f(foot[1])}h5`
}
function Tandem({ riders }: { riders?: boolean }) {
  const legs = (side: number) =>
    riders &&
    seats.map((seat, i) => (
      <path
        key={seat}
        className={'limb pedal ' + (i ? 'sprig' : 'luna')}
        data-seat={seat}
        data-side={side}
        d={leg(seat, side * Math.PI + 0.5)}
      />
    ))
  return (
    <g>
      <g className="back">{legs(1)}</g>
      <Wheel x={32} />
      <Wheel x={168} />
      <path
        className="frame"
        d="M32 124 66 121 58 84ZM66 121H113L58 88M113 121 104 84 60 88M104 88 145 80 113 121M142 66 168 124M142 66l14-5M104 84l-8-8h-9"
      />
      <path className="saddle" d="M49 82h19M95 82h19" />
      <path className="basket" d="M154 68h27l-4 22h-19Z" />
      <path className="lamp" d="M176 92h9v8h-9Z" />
      <path className="beam" d="m185 92 62-12v44l-62-24Z" />
      {riders && (
        <>
          <Critter kind="luna" x={58} y={82} pose="ride" arms="M10-20Q22-10 30-7" />
          <Critter kind="sprig" x={104} y={82} pose="ride" arms="M10-20Q28-16 48-20" />
          {legs(0)}
        </>
      )}
      {seats.map((seat) => (
        <circle key={seat} className="chainring" cx={seat + 9} cy={121} r="6" />
      ))}
    </g>
  )
}
const Parked = ({ x, scale = 0.72 }: { x: number; scale?: number }) => (
  <g transform={`translate(${x} ${168 - 149 * scale}) scale(${scale})`} className="parked">
    <Tandem />
  </g>
)

function Lookout() {
  return (
    <>
      <path className="mound" d="M70 170C130 170 160 138 220 136S330 146 380 170Z" />
      <Parked x={-6} scale={0.68} />
      <g className="actors">
        <path className="wood" d="M283 98 262 142M283 98l4 44M283 98l25 45" />
        <g transform="rotate(-32 283 96)">
          <path className="brass" d="M252 90h52v13h-52Z" />
          <path className="brassDark" d="M243 92h10v9h-10ZM304 86h22v21h-22Z" />
          <path className="glass" d="M326 87h4v19h-4Z" />
        </g>
        <Critter kind="sprig" x={222} y={139} arms="M12-20Q22-24 28-20" />
        <Critter kind="luna" x={346} y={152} flip arms="M12-22Q26-34 33-48" />
        <Receipt x={184} y={82} />
      </g>
    </>
  )
}
function Stall({ x, cloth, children }: { x: number; cloth: string; children: ReactNode }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <path className="wood" d="M8 62V168M112 62V168" />
      <path className="stallBack" d="M8 74H112v62H8Z" />
      {children}
      <path className="counter" d="M2 126H118v10H2ZM8 136H112v33H8Z" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <path
          key={i}
          d={`M${10 + i * 16.7} 40h16.700l${(i - 2) * 1.5 + 0.7} 28a9 8 0 0 1-${20 - 0.7} 0Z`}
          fill={i % 2 ? '#fff3dc' : cloth}
        />
      ))}
    </g>
  )
}
function Market() {
  return (
    <>
      <path className="wire" d="M-20 34Q60 62 128 32T270 34T400 28" />
      {[
        [12, 46],
        [58, 48],
        [104, 42],
        [160, 30],
        [212, 26],
        [250, 32],
        [316, 38],
        [362, 36],
      ].map(([x, y], i) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <circle className="glow" cy="7" r="20" />
          <path className={i % 2 ? 'lantern plum' : 'lantern'} d="M-5 0H5q6 7 0 15H-5q-6-8 0-15Z" />
        </g>
      ))}
      <Stall x={104} cloth="#e8705a">
        <g className="fruit">
          <circle cx="28" cy="119" r="8" />
          <circle cx="43" cy="119" r="8" />
          <circle cx="36" cy="108" r="8" />
        </g>
        <path className="crock" d="M70 104h26v22H70ZM74 98h18v6H74Z" />
      </Stall>
      <Stall x={252} cloth="#4aa38f">
        <path className="crock" d="M22 108h20v18H22ZM42 112h6v8h-6" />
        <path className="cloth" d="M64 100h34v26H64Z" />
        <path className="clothFold" d="M64 109h34M64 117h34" />
      </Stall>
      <Parked x={-22} scale={0.6} />
      <g className="actors">
        <Receipt x={192} y={78} />
        <Critter kind="luna" x={218} y={170} arms="M10-20Q22-14 26-8" />
        <path className="tote" d="M235 139h22l3 23h-28ZM240 139q6-13 12 0" />
        <Critter kind="sprig" x={298} y={170} flip arms="M12-22Q24-30 27-38" />
        <circle className="coin" cx="270" cy="118" r="8" />
      </g>
    </>
  )
}
/* A jar that fills as the pair near their goals. */
function Orchard({ saved }: { saved: number }) {
  const top = 160 - 84 * saved
  return (
    <>
      <path className="mound" d="M60 170C130 170 150 152 236 152S340 158 390 170Z" />
      <Parked x={-14} scale={0.62} />
      <circle className="glow" cx="226" cy="112" r="92" />
      <clipPath id="jar">
        <path d="M184 76q-8 6-8 18v52q0 14 14 14h72q14 0 14-14V94q0-12-8-18Z" />
      </clipPath>
      <g clipPath="url(#jar)">
        <path className="glass inside" d="M170 70h112v94H170Z" />
        {Array.from({ length: 6 }, (_, row) =>
          Array.from({ length: 7 }, (_, i) => (
            <circle
              key={row + '-' + i}
              className="coin"
              cx={178 + i * 16 + (row % 2) * 8}
              cy={top + 8 + row * 15}
              r="9"
            />
          )),
        )}
      </g>
      <path
        className="jar"
        d="M184 76q-8 6-8 18v52q0 14 14 14h72q14 0 14-14V94q0-12-8-18M180 68h92v9h-92Z"
      />
      <path className="wood" d="M138 168 150 92M160 168 170 92M142 146h21M145 126h20M148 107h20" />
      <g className="actors">
        <Critter kind="luna" x={158} y={99} arms="M10-20Q24-30 34-42" />
        <circle className="coin" cx="198" cy="52" r="8" />
        <Critter kind="sprig" x={334} y={166} flip arms="M10-18Q18-18 24-20" />
        <circle className="coin" cx="298" cy="148" r="17" />
        <path className="ridgeline" d="M298 138v20" />
      </g>
    </>
  )
}
/* The pair on their way to one goal. */
export const Journey = ({ progress }: { progress: number }) => (
  <span className="journey" aria-hidden>
    <svg className="finish" viewBox="0 0 60 90">
      <path className="wood" d="M10 90V6" />
      <path className="pennant" d="M12 8h40l-10 12 10 12H12Z" />
    </svg>
    <svg
      className="traveller"
      viewBox="0 0 200 152"
      style={{ left: `calc(${progress} * (100% - 92px))` }}
    >
      <Tandem riders />
    </svg>
  </span>
)
function Camp({ waiting }: { waiting: number }) {
  return (
    <>
      <path className="wood" d="M14 70V168M156 70V168" />
      <path className="wire" d="M14 74Q85 92 156 74" />
      {Array.from({ length: Math.min(waiting, 5) }, (_, i) => (
        <g key={i} className="hung" style={{ animationDelay: -i * 0.7 + 's' }}>
          <Receipt x={36 + i * 25} y={80 + 5 * Math.sin((i + 1) / 2)} glum={i === 0} />
          <path className="peg" d={`M${36 + i * 25} ${76 + 5 * Math.sin((i + 1) / 2)}v8`} />
        </g>
      ))}
      <path className="tent" d="M282 168 330 74 390 168Z" />
      <path className="tentDark" d="M330 74 312 168H346Z" />
      <circle className="glow" cx="235" cy="146" r="84" />
      <g className="actors">
        <Critter
          kind="sprig"
          x={192}
          y={167}
          pose="sit"
          asleep={!waiting}
          arms="M10-18Q18-14 24-18"
        />
        <Critter
          kind="luna"
          x={280}
          y={167}
          pose="sit"
          flip
          asleep={!waiting}
          arms="M10-18Q18-14 24-18"
        />
        {!waiting && (
          <text className="zed" x="302" y="82">
            z z
          </text>
        )}
      </g>
      <path className="log" d="M218 166 252 158M218 158l34 8" />
      <g className="fire">
        <path d="M235 118c4 14 17 19 14 32-2 10-10 13-15 13s-14-4-14-14c0-9 6-10 6-17 5 3 6 6 7 9 3-7 4-14 2-23Z" />
        <path d="M236 140c1 7 7 9 6 15s-4 7-7 7-7-3-7-8 4-5 4-8l2 3q2-4 2-9Z" />
      </g>
    </>
  )
}
function Workshop() {
  return (
    <>
      <path className="shed" d="M112 66H372V168H112Z" />
      <path className="roof" d="M98 72 138 34H348L388 72Z" />
      <path className="window" d="M308 88h44v34h-44Z" />
      <path className="pane" d="M330 88v34M308 105h44" />
      <path className="wire" d="M205 72v14" />
      <circle className="glow" cx="205" cy="92" r="56" />
      <circle className="bulb" cx="205" cy="91" r="6" />
      <path className="hooks" d="M124 88h30M129 88v14M139 88v18M149 88v11" />
      <path className="wood" d="M196 168l12-30 12 30" />
      <g className="lifted">
        <Parked x={146} scale={0.62} />
      </g>
      <g className="actors">
        <Critter kind="luna" x={128} y={170} arms="M10-20Q22-22 30-26" />
        <path className="spanner" d="m150 142 16-12" />
        <Critter kind="sprig" x={302} y={170} flip arms="M10-18Q22-18 30-22" />
        <path className="oilcan" d="M258 146h14v12h-14ZM258 149l-14-8" />
        <Receipt x={346} y={130} />
      </g>
    </>
  )
}

/* The month's payments, one star per day. A higher, larger star is a costlier day. */
function Constellation({ daily, length }: { daily: number[]; length: number }) {
  const max = Math.max(1, ...daily)
  const points = daily.map((amount, i) => {
    const size = Math.sqrt(Math.max(0, amount) / max)
    return { x: 6 + (i * 288) / (length - 1), y: 74 - 64 * size, size }
  })
  return (
    <svg className="constellation" viewBox="0 0 300 84">
      <path d={'M' + points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')} />
      {points.map(({ x, y, size }, i) => (
        <circle key={i} cx={x} cy={y} r={0.9 + 2.5 * size} />
      ))}
    </svg>
  )
}

/* Receipts that arrived since this phone last looked. */
export type News = { caught: number; missed: boolean; by?: 'sprig' | 'luna' }

export default function Scene({
  stop = 0,
  progress = 0.6,
  waiting = 0,
  saved = 0,
  daily = [],
  length = 31,
  news,
}: {
  stop?: number
  progress?: number
  waiting?: number
  saved?: number // how full the jar is, from 0 to 1
  daily?: number[]
  length?: number
  news?: News
}) {
  const riders = useRef<SVGSVGElement>(null)
  const last = useRef({ stop: -1, progress: 0, angle: 0 })
  const [ride, setRide] = useState(0) // 1 forwards, -1 back, 0 stopped
  useLayoutEffect(() => {
    const from = last.current
    const first = from.stop < 0
    const moved = stop - from.stop || progress - from.progress
    last.current = { ...from, stop, progress }
    if (!moved || still()) return
    const direction = moved < 0 ? -1 : 1
    const turns = first ? 3 : 1.5 + 1.5 * Math.abs(stop - from.stop)
    const svg = riders.current!
    const pedals = [...svg.querySelectorAll<SVGPathElement>('.pedal')]
    const spokes = svg.querySelectorAll('.spokes')
    const began = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const time = Math.min(1, Math.max(0, now - began) / RIDE)
      const eased = time < 0.5 ? 4 * time ** 3 : 1 - (2 - 2 * time) ** 3 / 2
      const angle = from.angle + eased * turns * Math.PI * 2
      last.current.angle = angle
      for (const p of pedals)
        p.setAttribute(
          'd',
          leg(Number(p.dataset.seat), Number(p.dataset.side) * Math.PI + 0.5 + angle),
        )
      for (const s of spokes)
        s.setAttribute('transform', `rotate(${((angle * 180) / Math.PI) * 1.4})`)
      if (time < 1) frame = requestAnimationFrame(step)
      else setRide(0)
    })
    if (first)
      svg.parentElement!.animate([{ translate: '-45vw' }, { translate: '0' }], {
        duration: RIDE,
        easing: 'cubic-bezier(.3,.6,.3,1)',
      })
    setRide(direction)
    return () => cancelAnimationFrame(frame)
  }, [stop, progress])
  useLayoutEffect(() => {
    if (!news || still()) return
    const hop = (selector: string, height: number, delay: number) =>
      riders.current!.querySelectorAll(selector).forEach((el) =>
        el.animate([{}, { transform: `translateY(${height}px)`, easing: 'ease-in' }, {}], {
          duration: 380,
          delay,
          easing: 'ease-out',
        }),
      )
    if (news.caught) hop('.bike', 5, LAND)
    hop(news.by ? '.critter.' + news.by : '.critter', -15, LAND + 120)
  }, [news])
  const cells = [
    null,
    <Lookout />,
    <Market />,
    <Orchard saved={saved} />,
    <Camp waiting={waiting} />,
    <Workshop />,
  ]
  return (
    <div
      className={'scene' + (ride ? ' riding' : '') + (stop ? '' : ' open')}
      style={{ '--stop': stop, '--progress': progress } as React.CSSProperties}
      aria-hidden
    >
      <div className="sky" />
      <svg className="stars">
        <radialGradient id="ember">
          <stop stopOpacity=".55" />
          <stop offset="1" stopOpacity="0" />
        </radialGradient>
        {sparks.map(([x, y, r], i) => (
          <circle key={i} cx={x + '%'} cy={y + '%'} r={r} className={i % 9 ? '' : 'twinkle'} />
        ))}
      </svg>
      <Meteors />
      <svg className="sun" viewBox="-60 -60 120 120">
        <circle className="halo" r="58" />
        <circle r="25" />
      </svg>
      <div className="lane">
        <svg className="whale" viewBox="0 0 190 110">
          <path
            className="hide"
            d="M8 62C14 38 48 28 84 32s56 20 74 14c4-8 2-18 10-26 4 8 5 12 5 16 5-4 9-5 15-4-3 12-12 20-22 25-10 22-42 36-84 35S4 84 8 62Z"
          />
          <path className="under" d="M9 68c20 10 62 14 96 7-14 14-34 17-52 16S12 84 9 68Z" />
          <path className="groove" d="M24 78q16 6 36 7M34 86q14 3 28 2" />
          <path className="hide fin" d="M72 74c8 6 12 18 8 30-12-4-20-14-22-26Z" />
          <path className="groove" d="M28 60q5 5 10 0" />
          <path className="whaleHut" d="M74 32V18h18v15ZM70 19 83 7l13 12Z" />
          <path className="whaleLight" d="M80 23h6v7h-6Z" />
          <path className="whaleTree" d="M106 34V22M106 8l8 16h-16Z" />
        </svg>
        {!stop && daily.length > 1 && <Constellation daily={daily} length={length} />}
      </div>
      {terrain.map(({ name, width, path }) => (
        <Fragment key={name}>
          {name === 'mid' && (
            <div className="giant">
              <svg viewBox="0 0 300 150">
                <g className="snore">
                  <path className="snooze" d="M0 150C30 60 80 14 146 14s122 50 154 136V260H0Z" />
                  <path className="hair" d="M118 18l9-26 9 25 8-34 11 34 8-22 8 26Z" />
                  <path className="face" d="M92 66q13 10 26 0M172 66q13 10 26 0M134 92q11 7 22 0" />
                  <path className="nose" d="M138 64q-10 18 7 18t7-18" />
                </g>
              </svg>
            </div>
          )}
          <div className={'range ' + name}>
            <svg>
              <defs>
                <pattern id={name} width={width} height="400" patternUnits="userSpaceOnUse">
                  <path d={path} />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill={`url(#${name})`} />
            </svg>
          </div>
        </Fragment>
      ))}
      <div className="mist" />
      <div className="ground" />
      <div className="road">
        {cells.map((cell, i) => (
          <div key={stops[i]} className="cell">
            <div className="lane">
              {cell ? (
                <svg className="place" viewBox="0 0 380 170">
                  {cell}
                </svg>
              ) : (
                <svg className="finish" viewBox="0 0 60 90">
                  <path className="wood" d="M10 90V6" />
                  <path className="pennant" d="M12 8h40l-10 12 10 12H12Z" />
                  <text x="26" y="25">
                    {length}
                  </text>
                </svg>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="lane">
        <div className={'riders' + (ride < 0 ? ' back' : '')}>
          <svg ref={riders} viewBox="-66 -24 316 176">
            <g className="kite">
              <path className="string" d="M36 84Q-6 72-34 42" />
              <Receipt x={-36} y={12} />
            </g>
            {news && (
              <g key={news.caught + '-' + news.missed} className="news">
                {Array.from({ length: Math.min(news.caught, 3) }, (_, i) => (
                  <g key={i} className="falling" style={{ animationDelay: i * 0.16 + 's' }}>
                    <Receipt x={167 + [0, -7, 7][i]} y={[47, 51, 53][i]} />
                  </g>
                ))}
                {news.caught > 0 && (
                  <path
                    className="pop"
                    d="M144 50l-9-7M150 38l-5-10M184 38l5-10M190 50l9-7M167 32V20"
                  />
                )}
                {news.missed && (
                  <g className="falling missed">
                    <Receipt x={214} y={112} glum />
                  </g>
                )}
              </g>
            )}
            <g className="bike">
              <Tandem riders />
            </g>
          </svg>
        </div>
      </div>
    </div>
  )
}

/* The forest at the foot of every page. */
export function Outro() {
  return (
    <svg className="outro" aria-hidden>
      <defs>
        <pattern id="outro" width="1500" height="400" patternUnits="userSpaceOnUse">
          <path d={terrain[2].path} />
        </pattern>
      </defs>
      <rect width="100%" height="400" fill="url(#outro)" transform="translate(0 -92)" />
    </svg>
  )
}

/* The maker, an owl still at work on a stump in the forest. */
export function Maker() {
  return (
    <a
      className="maker"
      href="https://github.com/atharv2802/tandem"
      target="_blank"
      rel="noreferrer"
    >
      <svg viewBox="0 0 126 118" aria-hidden>
        <g className="peek">
          <path className="wing" d="M35 58Q20 80 33 100L44 90Z" />
          <path className="wing wave" d="M85 58Q100 80 87 100L76 90Z" />
          <path className="owl" d="M40 48 28 25 54 32ZM80 48 92 25 66 32Z" />
          <path className="owl" d="M31 100C27 58 38 26 60 26S93 58 89 100Z" />
          <path
            className="plume"
            d="M42 48a14 14 0 0 1 18-8 14 14 0 0 1 18 8c4 12-6 20-18 28-12-8-22-16-18-28Z"
          />
          <g className="look">
            <circle cx="48" cy="47" r="5" />
            <circle cx="72" cy="47" r="5" />
          </g>
          <path className="shine" d="M50 45h.01M74 45h.01" />
          <path
            className="glasses"
            d="M37 47a11 11 0 1 0 22 0 11 11 0 1 0-22 0M61 47a11 11 0 1 0 22 0 11 11 0 1 0-22 0M59 46h2"
          />
          <path className="beak" d="M55.500 56h9L60 65Z" />
          <path className="cap" d="M43 18v11q17 7 34 0V18Z" />
          <path className="board" d="M60 5 93 17 60 28 27 17Z" />
          <path className="tassel" d="M60 16 87 20v13" />
          <circle className="beak" cx="87" cy="35" r="3" />
        </g>
        <path className="stump" d="M20 100h80l5 18H15Z" />
        <path className="rings" d="M20 100h80M38 106v7M64 107v6M86 106v8" />
        <path className="lid" d="M36 70h48a4 4 0 0 1 4 4v24H32V74a4 4 0 0 1 4-4Z" />
        <path className="base" d="M26 97h68v4H26Z" />
        <path
          className="sprout"
          d="M60 91v-8M60 84c-1-6-6-7-10-6 1 5 5 7 10 6ZM60 82c1-6 6-8 11-6-1 5-6 8-11 6Z"
        />
      </svg>
      <span>
        <b>Developed by Atharv</b>
        <small>
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
          See how it’s made on GitHub
        </small>
      </span>
    </a>
  )
}

/* What the pair have to say. Each tap brings the next line and a hop. */
export function Tale({
  lines,
  side,
  late,
  open,
}: {
  lines: string[]
  side: 'left' | 'right'
  late?: boolean // speak once the receipt has landed
  open?: () => void
}) {
  const [index, setIndex] = useState(0)
  function next() {
    setIndex(index + 1)
    if (!still())
      document
        .querySelectorAll('.scene .critter')
        .forEach((el, i) =>
          el.animate(
            [
              { transform: 'none' },
              { transform: 'translateY(-16px) rotate(-5deg)', easing: 'ease-in' },
              { transform: 'none' },
            ],
            { duration: 420, delay: (i % 2) * 90, easing: 'ease-out' },
          ),
        )
  }
  return (
    <button
      className={'tale ' + side + (late && !index ? ' late' : '')}
      onClick={open ?? next}
      title={open ? 'Open Review' : 'Hear more'}
    >
      <span key={index}>{lines[index % lines.length]}</span>
    </button>
  )
}
