import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { EDIT_COLOR } from '../editColors'
import styles from './BalancePad.module.css'

/**
 * 자소 나눔 네모 패드(하니무스 12-15 「크기 막대 셋 말고 엮인 네모 하나」).
 * 글자 꼴과 상관없는 추상 네모: 위 칸 = 닿자 | 홀자, 아래 칸 = 받침. 점 하나를 끌면
 * 가로 = 닿자↔홀자 나눔(세로 모임 글자는 위↔아래 나눔으로 읽음), 세로 = 윗부분↔받침 나눔.
 * 값은 −1~1, 가운데(0)에서 딱 걸림.
 */
const W = 160, H = 120, PAD = 10
const BX = (W - 2 * PAD) * 0.3, BY = (H - 2 * PAD) * 0.25
const CX = W / 2, CY = PAD + (H - 2 * PAD) * 0.62
const SNAP = 0.08
const clamp = (v: number) => Math.max(-1, Math.min(1, v))
const snap = (v: number) => Math.abs(v) < SNAP ? 0 : v

export function BalancePad({ x, y, onChange, onActive }: { x: number; y: number; onChange: (x: number, y: number) => void; onActive?: (on: boolean) => void }) {
  const ref = useRef<SVGSVGElement>(null)
  const drag = useRef(false)
  const px = CX + x * BX, py = CY - y * BY
  const at = (event: ReactPointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const sx = (event.clientX - r.left) * W / r.width, sy = (event.clientY - r.top) * H / r.height
    onChange(snap(clamp((sx - CX) / BX)), snap(clamp((CY - sy) / BY)))
  }
  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    const d = event.shiftKey ? 0.25 : 0.05
    const k: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }
    const m = k[event.key]
    if (!m) return
    event.preventDefault()
    onChange(snap(clamp(x + m[0])), snap(clamp(y + m[1])))
  }
  return <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className={styles.pad} role="slider" tabIndex={0} aria-label="자소 나눔"
    aria-valuetext={`닿자 ${x > 0 ? '크게' : x < 0 ? '작게' : '그대로'} · 받침 ${y > 0 ? '크게' : y < 0 ? '작게' : '그대로'}`}
    data-testid="stem-split-pad" data-x={x.toFixed(2)} data-y={y.toFixed(2)}
    onPointerDown={(event) => { drag.current = true; event.currentTarget.setPointerCapture(event.pointerId); onActive?.(true); at(event) }}
    onPointerMove={(event) => { if (drag.current) at(event) }}
    onPointerUp={() => { drag.current = false; onActive?.(false) }}
    onPointerCancel={() => { drag.current = false; onActive?.(false) }}
    onKeyDown={key}>
    <rect x={PAD} y={PAD} width={W - 2 * PAD} height={H - 2 * PAD} rx={8} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.editGuide} />
    {/* 가운데(처음 값) 표시 */}
    <line x1={CX} x2={CX} y1={PAD} y2={CY} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    <line x1={PAD} x2={W - PAD} y1={CY} y2={CY} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    {/* 지금 나눔 */}
    <line x1={px} x2={px} y1={PAD} y2={py} stroke={EDIT_COLOR.foreground} strokeWidth={2} />
    <line x1={PAD} x2={W - PAD} y1={py} y2={py} stroke={EDIT_COLOR.foreground} strokeWidth={2} />
    <text x={(PAD + px) / 2} y={(PAD + py) / 2 + 5} textAnchor="middle" className={styles.label}>닿자</text>
    <text x={(px + W - PAD) / 2} y={(PAD + py) / 2 + 5} textAnchor="middle" className={styles.label}>홀자</text>
    <text x={W / 2} y={(py + H - PAD) / 2 + 5} textAnchor="middle" className={styles.label}>받침</text>
    <circle cx={px} cy={py} r={9} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
  </svg>
}
