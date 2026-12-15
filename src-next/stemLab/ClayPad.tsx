import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { EDIT_COLOR } from '../editColors'
import { pressAt } from './style'
import styles from './BalancePad.module.css'

/**
 * 압력 점토 판(하니무스 12-15 「획 가장자리를 손가락으로 당기면 주변이 점토처럼 부풀거나 들어감」).
 * 가로 획 하나: 위 · 아래 가장자리를 바깥으로 당기면 그 둘레가 부풀고, 안으로 밀면 들어간다.
 * 두 손가락을 벌린 폭 = 영향 범위(손가락 둘이 닿아 있는 동안), 손을 떼면 매끄럽게 다듬는다. 값 = 획 처음 → 끝 두께 몫 [임시]
 */
const W = 240, H = 120, X0 = 18, X1 = 222, CY = 60, HW = 16
const MIN = 0.3, MAX = 1.8
const tOf = (sx: number) => Math.max(0, Math.min(1, (sx - X0) / (X1 - X0)))
const smooth = (p: number[]) => {
  let q = p
  for (let k = 0; k < 4; k++) q = q.map((v, i) => i === 0 || i === q.length - 1 ? v : 0.25 * q[i - 1] + 0.5 * v + 0.25 * q[i + 1])
  return q.map((v) => Math.round(v * 1000) / 1000)
}

export function ClayPad({ press, ring = false, range, onRange, onChange, onActive }: { press: number[]; ring?: boolean; range: number; onRange: (r: number) => void; onChange: (p: number[]) => void; onActive?: (on: boolean) => void }) {
  const ref = useRef<SVGSVGElement>(null)
  const pts = useRef(new Map<number, [number, number]>())
  const pull = useRef<{ t: number; side: number; y: number; base: number[] } | null>(null)
  const [at, setAt] = useState<number | null>(null)
  const local = (event: ReactPointerEvent): [number, number] => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return [0, 0]
    return [(event.clientX - r.left) * W / r.width, (event.clientY - r.top) * H / r.height]
  }
  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    const p = local(event)
    pts.current.set(event.pointerId, p)
    if (pts.current.size === 1) {
      onActive?.(true)
      pull.current = { t: tOf(p[0]), side: p[1] < CY ? -1 : 1, y: p[1], base: press }
      setAt(tOf(p[0]))
    } else {
      // 손가락 둘 = 범위 정하기(당기기는 멈춤)
      pull.current = null
    }
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!pts.current.has(event.pointerId)) return
    const p = local(event)
    pts.current.set(event.pointerId, p)
    if (pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()]
      onRange(Math.max(0.04, Math.min(0.5, Math.abs(a[0] - b[0]) / (X1 - X0) / 2)))
      setAt(tOf((a[0] + b[0]) / 2))
      return
    }
    const g = pull.current
    if (!g) return
    const out = g.side < 0 ? g.y - p[1] : p[1] - g.y
    // 민감도: 손가락 움직임의 1/3만(하니무스 12-15 「민감도가 너무 높다」)
    const dk = out / (HW * 3)
    onChange(g.base.map((v, i) => {
      const ti = i / (g.base.length - 1)
      return Math.max(MIN, Math.min(MAX, v + dk * Math.exp(-((ti - g.t) ** 2) / (2 * range * range))))
    }))
  }
  const up = (event: ReactPointerEvent<SVGSVGElement>) => {
    pts.current.delete(event.pointerId)
    if (pts.current.size === 0) {
      if (pull.current) onChange(smooth(press))
      pull.current = null
      onActive?.(false)
    }
  }
  const N = 48
  const top: string[] = [], bot: string[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = X0 + t * (X1 - X0), k = pressAt(press, t)
    top.push(`${i ? 'L' : 'M'}${x.toFixed(1)} ${(CY - HW * k).toFixed(1)}`)
    bot.unshift(`L${x.toFixed(1)} ${(CY + HW * k).toFixed(1)}`)
  }
  const spot = at ?? null
  return <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className={styles.pad} role="img" aria-label="압력 · 획 가장자리를 당겨요"
    data-testid="stem-press-pad" data-press={press.map((v) => v.toFixed(2)).join(',')}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <rect x={2} y={2} width={W - 4} height={H - 4} rx={8} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.editGuide} />
    <line x1={X0} x2={X1} y1={CY - HW} y2={CY - HW} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    <line x1={X0} x2={X1} y1={CY + HW} y2={CY + HW} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    {/* 동그라미: 꼭대기에서 왼쪽으로 한 바퀴를 편 띠 — 왼 · 아래 · 오른 자리 눈금 */}
    {ring && [0.25, 0.5, 0.75].map((t) => <line key={t} x1={X0 + t * (X1 - X0)} x2={X0 + t * (X1 - X0)} y1={10} y2={H - 10} stroke={EDIT_COLOR.editGuide} strokeDasharray="2 4" />)}
    {spot != null && <rect x={X0 + (spot - range) * (X1 - X0)} y={8} width={2 * range * (X1 - X0)} height={H - 16} rx={6} fill={EDIT_COLOR.editSelect} opacity={0.12} pointerEvents="none" />}
    <path d={`${top.join('')}${bot.join('')}Z`} fill={EDIT_COLOR.foreground} />
  </svg>
}
