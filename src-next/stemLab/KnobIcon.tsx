import type { ReactNode } from 'react'
import { EDIT_COLOR } from '../editColors'

const F = EDIT_COLOR.foreground
const cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const W = 28, H = 20, CX = W / 2, CY = H / 2

/** 막대마다 값 그림: 숫자 대신 그 값이 만드는 꼴을 작게 보여 줌(하니무스 12-16 「네모 0% 말고 도형으로」 · 「다른 필드도 다 그렇게」). 없는 id면 null → 글로 */
function draw(id: string, v: number, corner: number): ReactNode {
  switch (id) {
    case 'corner': return <rect x={3} y={2} width={22} height={16} rx={8 * cl(v, 0, 1)} fill={F} />
    case 'nib': { const h = 16 * (1 - cl(v, 0, 0.8) * 0.85); return <rect x={3} y={CY - h / 2} width={22} height={h} rx={(h / 2) * cl(corner, 0, 1)} fill={F} /> }
    case 'nibAngle': return <rect x={2} y={CY - 2.5} width={24} height={5} fill={F} transform={`rotate(${-cl(v, 0, 90)} ${CX} ${CY})`} />
    case 'nibFollow': return <>
      <path d="M5 17 A13 13 0 0 1 22 4" fill="none" stroke={F} strokeOpacity={0.35} strokeWidth={1.5} />
      <rect x={1} y={15.5} width={9} height={3} fill={F} transform="rotate(-30 5.5 17)" />
      <rect x={17.5} y={2.5} width={9} height={3} fill={F} transform={`rotate(${-30 - 60 * cl(v, 0, 1)} 22 4)`} />
    </>
    case 'width': { const w = 14 * cl(v, 0.5, 1.6); return <rect x={CX - w / 2} y={2} width={w} height={16} fill={F} /> }
    case 'slant': return <rect x={CX - 5} y={2} width={10} height={16} fill={F} transform={`translate(${CX} ${CY}) skewX(${-cl(v, -20, 20) * 1.6}) translate(${-CX} ${-CY})`} />
    case 'waist': { const y = CY + (cl(v, -60, 60) / 60) * 5; return <>
      <rect x={6} y={2} width={16} height={16} fill="none" stroke={F} strokeOpacity={0.35} strokeWidth={1.5} />
      <rect x={3} y={y - 1.25} width={22} height={2.5} fill={F} />
    </> }
    case 'double': { const a = 10 * (1 + cl(v, -0.3, 0.3) * 1.5), b = 10 * (1 - cl(v, -0.3, 0.3) * 1.5); return <>
      <rect x={13 - a} y={18 - a} width={a} height={a} fill={F} />
      <rect x={15} y={18 - b} width={b} height={b} fill={F} />
    </> }
    case 'cho': case 'ju': case 'jong': { const s = cl(10 + (v - 1) * 28, 3, 17); return <>
      <rect x={CX - 9} y={1} width={18} height={18} fill="none" stroke={F} strokeOpacity={0.35} strokeWidth={1} strokeDasharray="2 2" />
      <rect x={CX - s / 2} y={CY - s / 2} width={s} height={s} fill={F} />
    </> }
    case 'contrast': { const c = cl(v, 0, 1), h = 5 * (1 - 0.75 * c), w = 5 * (1 + 0.35 * c); return <>
      <rect x={4} y={CY - h / 2} width={20} height={h} fill={F} />
      <rect x={CX - w / 2} y={1} width={w} height={18} fill={F} />
    </> }
    case 'rough': { const a = (cl(v, 0, 12) / 12) * 2.4, n = 28
      const pts = Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2, r = 7 + a * Math.sin(i * 2.7 + 1) * (i % 2 ? 1 : -0.6); return `${(CX + r * Math.cos(t)).toFixed(1)},${(CY + r * Math.sin(t)).toFixed(1)}` })
      return <polygon points={pts.join(' ')} fill={F} /> }
    case 'bleed': return <>
      <circle cx={CX} cy={CY} r={5 + (cl(v, 0, 30) / 30) * 4.5} fill={F} fillOpacity={0.3} />
      <circle cx={CX} cy={CY} r={5} fill={F} />
    </>
    case 'htSize': { const r = cl(2 * v, 0.5, 4.6); return <>{[-8, 0, 8].flatMap((x) => [-4.5, 4.5].map((y) => <circle key={`${x},${y}`} cx={CX + x} cy={CY + y} r={r} fill={F} />))}</> }
    case 'htStep': { const s = 3.6 + ((cl(v, 14, 120) - 14) / 106) * 8.4, ks = [-4, -3, -2, -1, 0, 1, 2, 3, 4]
      return <>{ks.flatMap((i) => ks.map((j) => Math.abs(i * s) <= 12 && Math.abs(j * s) <= 8 ? <circle key={`${i},${j}`} cx={CX + i * s} cy={CY + j * s} r={1.4} fill={F} /> : null))}</> }
    case 'htAngle': return <g transform={`rotate(${-cl(v, 0, 90)} ${CX} ${CY})`}>{[-6, 0, 6].flatMap((x) => [-6, 0, 6].map((y) => <circle key={`${x},${y}`} cx={CX + x} cy={CY + y} r={1.7} fill={F} />))}</g>
    case 'serifSize': { const s = 2 + 7 * cl(v, 0, 1); return <>
      <rect x={13} y={2} width={5} height={16} fill={F} />
      <polygon points={`13,2 13,${2 + s} ${13 - s},${2 + s * 0.35}`} fill={F} />
    </> }
    case 'serifLen': { const l = 1 + 9 * cl(v, 0, 1); return <>
      <rect x={13} y={2} width={5} height={16} fill={F} />
      <rect x={13 - l} y={2} width={l} height={3.5} fill={F} />
    </> }
    case 'gap': { const g = 0.5 + (cl(v, 0, 60) / 60) * 8; return <>
      <rect x={CX - g / 2 - 9} y={2} width={9} height={16} fill={F} />
      <rect x={CX + g / 2} y={2} width={9} height={16} fill={F} />
    </> }
    case 'track': { const s = 6.5 + (cl(v, -100, 200) / 100) * 2.6; return <>{[-1, 0, 1].map((i) => <rect key={i} x={CX + i * s - 1.75} y={3} width={3.5} height={14} fill={F} />)}</> }
    case 'lead': { const s = 4 + (cl(v, 1, 2) - 1) * 4.5; return <>{[-1, 0, 1].map((i) => <rect key={i} x={4} y={CY + i * s - 1.25} width={20} height={2.5} fill={F} />)}</> }
    case 'dotStep': { const s = 3.5 + ((cl(v, 20, 125) - 20) / 105) * 6.5, nx = Math.max(1, Math.floor(24 / s)), ny = Math.max(1, Math.floor(18 / s))
      return <>{Array.from({ length: nx * ny }, (_, i) => { const x = i % nx, y = Math.floor(i / nx); return <rect key={i} x={CX - (nx * s) / 2 + x * s + 0.5} y={CY - (ny * s) / 2 + y * s + 0.5} width={s - 1} height={s - 1} fill={F} fillOpacity={(x + y) % 2 ? 0.35 : 1} /> })}</> }
    case 'snap': { const k = cl(v, 0, 1); return <>
      <circle cx={CX} cy={CY} r={8} fill={F} fillOpacity={1 - k} />
      <path d="M10 2h8v4h4v8h-4v4h-8v-4h-4v-8h4z" fill={F} fillOpacity={k} />
    </> }
    case 'mineK': { const a = 6 * cl(v, 0, 1); return <path d={`M3 ${CY} C 9 ${CY - a * 1.6}, 13 ${CY - a * 1.6}, ${CX} ${CY} S 21 ${CY + a * 1.6}, 25 ${CY}`} fill="none" stroke={F} strokeWidth={3} strokeLinecap="round" /> }
    case 'weight': { const t = 2 + 12 * cl((v - 100) / 800, 0, 1); return <rect x={3} y={CY - t / 2} width={22} height={t} fill={F} /> }
    default: return null
  }
}

export function knobIcon(id: string, v: number, label: string, corner = 0): ReactNode {
  const body = draw(id, v, corner)
  if (!body) return label
  return <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} data-testid={`stem-icon-${id}`} style={{ display: 'block' }}>{body}</svg>
}
