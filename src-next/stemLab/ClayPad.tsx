import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { EDIT_COLOR } from '../editColors'
import { PRESS_N } from './style'
import { ptsToPress, type PressPt } from './pressPts'
import styles from './BalancePad.module.css'

/**
 * 압력 동그라미 판(하니무스 12-15 「그 줄 안에 동그라미 원을 집어넣는다던가 뺀다던가」).
 * 가로 획 하나 안에 동그라미를 놓으면 그 자리 두께 = 동그라미 지름. 동그라미 사이는 매끄럽게 잇는다.
 * 빈 자리를 누르면 동그라미가 생기고, 동그라미를 위아래로 끌면 크기, 옆으로 끌면 자리, 누르기만 하면 빠진다(두 끝은 안 빠짐).
 * 굵기마다 가장 얇은 · 가장 두꺼운 두께(점선)를 넘지 못한다 [임시].
 */
const W = 240, H = 120, X0 = 18, X1 = 222, CY = 60, HW = 16
const xOf = (t: number) => X0 + t * (X1 - X0)
const tOf = (sx: number) => Math.max(0, Math.min(1, (sx - X0) / (X1 - X0)))

export function ClayPad({ pts, lo, hi, ring = false, onChange, onActive }: { pts: PressPt[]; lo: number; hi: number; ring?: boolean; onChange: (pts: PressPt[]) => void; onActive?: (on: boolean) => void }) {
  const ref = useRef<SVGSVGElement>(null)
  const drag = useRef<{ i: number; x: number; y: number; moved: boolean; added: boolean; base: PressPt[] } | null>(null)
  const local = (event: ReactPointerEvent): [number, number] => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return [0, 0]
    return [(event.clientX - r.left) * W / r.width, (event.clientY - r.top) * H / r.height]
  }
  const press = ptsToPress(pts, lo, hi)
  const clampK = (k: number) => Math.round(Math.max(lo, Math.min(hi, k)) * 100) / 100
  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    const [sx, sy] = local(event)
    // 가장 가까운 동그라미(반지름 + 8 안), 없으면 그 자리에 새 동그라미(지금 두께로)
    let i = -1, best = Infinity
    pts.forEach((p, n) => { const d = Math.abs(xOf(p.t) - sx); if (d < Math.max(10, HW * p.k * 0.8) && d < best) { best = d; i = n } })
    let next = pts, added = false
    if (i < 0) {
      const t = tOf(sx), k = press[Math.round(t * (PRESS_N - 1))]
      next = [...pts, { t, k }].sort((a, b) => a.t - b.t)
      i = next.findIndex((p) => p.t === t)
      added = true
      onChange(next)
    }
    onActive?.(true)
    drag.current = { i, x: sx, y: sy, moved: false, added, base: next }
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const g = drag.current
    if (!g) return
    const [sx, sy] = local(event)
    if (Math.hypot(sx - g.x, sy - g.y) > 3) g.moved = true
    if (!g.moved) return
    const p = g.base[g.i]
    const end = g.i === 0 || g.i === g.base.length - 1
    // 위아래 = 크기(가운데에서 멀어지면 큼, 1/3 민감도), 옆 = 자리(두 끝 동그라미는 자리 고정)
    const k = clampK(p.k + (Math.abs(sy - CY) - Math.abs(g.y - CY)) / (HW * 3))
    const t = end ? p.t : Math.max(0.02, Math.min(0.98, tOf(sx)))
    onChange(g.base.map((q, n) => n === g.i ? { t, k } : q).sort((a, b) => a.t - b.t))
  }
  const up = () => {
    const g = drag.current
    drag.current = null
    onActive?.(false)
    // 있던 동그라미를 누르기만 했으면 뺀다
    if (g && !g.moved && !g.added && g.i > 0 && g.i < g.base.length - 1) onChange(g.base.filter((_, n) => n !== g.i))
  }
  const N = 48
  const top: string[] = [], bot: string[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = xOf(t)
    const f = t * (PRESS_N - 1), j = Math.min(PRESS_N - 2, Math.floor(f)), k = press[j] + (press[j + 1] - press[j]) * (f - j)
    top.push(`${i ? 'L' : 'M'}${x.toFixed(1)} ${(CY - HW * k).toFixed(1)}`)
    bot.unshift(`L${x.toFixed(1)} ${(CY + HW * k).toFixed(1)}`)
  }
  return <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className={styles.pad} role="img" aria-label="압력 · 줄 안 동그라미로 두께를 정해요"
    data-testid="stem-press-pad" data-press={press.map((v) => v.toFixed(2)).join(',')} data-pts={pts.length}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <rect x={2} y={2} width={W - 4} height={H - 4} rx={8} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.editGuide} />
    {/* 이 굵기의 가장 얇은 · 가장 두꺼운 두께 */}
    {[lo, hi].flatMap((k) => [CY - HW * k, CY + HW * k].map((y) => <line key={`${k}-${y}`} x1={X0} x2={X1} y1={y} y2={y} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />))}
    {/* 동그라미 띠: 꼭대기에서 왼쪽으로 한 바퀴를 편 것 — 왼 · 아래 · 오른 자리 눈금 */}
    {ring && [0.25, 0.5, 0.75].map((t) => <line key={t} x1={xOf(t)} x2={xOf(t)} y1={10} y2={H - 10} stroke={EDIT_COLOR.editGuide} strokeDasharray="2 4" />)}
    <path d={`${top.join('')}${bot.join('')}Z`} fill={EDIT_COLOR.foreground} opacity={0.8} />
    {pts.map((p, n) => <circle key={n} cx={xOf(p.t)} cy={CY} r={HW * p.k} fill="none" stroke={EDIT_COLOR.editSelect} strokeWidth={2} pointerEvents="none" data-testid={`stem-press-pt-${n}`} />)}
  </svg>
}
