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

/**
 * 닿자 자리 패드(하니무스 12-15 「자소 나눔처럼 한 번에」): 점 하나로 닿자를 가로 · 세로로 같이 옮긴다.
 * 네모 안 작은 닿자 칸이 같이 움직이고, 가운데(0, 0)에서 딱 걸림. 값은 u(−max~max), 세로 + = 아래.
 */
const OW = 160, OH = 120, OR = 40
export function OffsetPad({ x, y, max, onChange, onActive, label = '닿자 자리', id = 'offset' }: { x: number; y: number; max: number; onChange: (x: number, y: number) => void; onActive?: (on: boolean) => void; label?: string; id?: string }) {
  const ref = useRef<SVGSVGElement>(null)
  const drag = useRef(false)
  const cx = OW / 2, cy = OH / 2
  const px = cx + (x / max) * OR, py = cy + (y / max) * OR
  const at = (event: ReactPointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const sx = (event.clientX - r.left) * OW / r.width, sy = (event.clientY - r.top) * OH / r.height
    onChange(Math.round(snap(clamp((sx - cx) / OR)) * max), Math.round(snap(clamp((sy - cy) / OR)) * max))
  }
  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    const d = event.shiftKey ? max / 4 : max / 20
    const k: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }
    const m = k[event.key]
    if (!m) return
    event.preventDefault()
    onChange(Math.round(Math.max(-max, Math.min(max, x + m[0]))), Math.round(Math.max(-max, Math.min(max, y + m[1]))))
  }
  return <svg ref={ref} viewBox={`0 0 ${OW} ${OH}`} className={styles.pad} role="slider" tabIndex={0} aria-label={label}
    aria-valuetext={`가로 ${x}u · 세로 ${y}u`} data-testid={`stem-${id}-pad`} data-x={x} data-y={y}
    onPointerDown={(event) => { drag.current = true; event.currentTarget.setPointerCapture(event.pointerId); onActive?.(true); at(event) }}
    onPointerMove={(event) => { if (drag.current) at(event) }}
    onPointerUp={() => { drag.current = false; onActive?.(false) }}
    onPointerCancel={() => { drag.current = false; onActive?.(false) }}
    onKeyDown={key}>
    <rect x={PAD} y={PAD} width={OW - 2 * PAD} height={OH - 2 * PAD} rx={8} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.editGuide} />
    <line x1={cx} x2={cx} y1={PAD} y2={OH - PAD} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    <line x1={PAD} x2={OW - PAD} y1={cy} y2={cy} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    {/* 처음 자리(점선 칸)와 지금 자리(닿자 칸) */}
    <rect x={cx - 22} y={cy - 18} width={44} height={36} rx={4} fill="none" stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    <rect x={px - 22} y={py - 18} width={44} height={36} rx={4} fill="none" stroke={EDIT_COLOR.foreground} strokeWidth={2} />
    <text x={px} y={py + 5} textAnchor="middle" className={styles.label}>{label.replace(' 자리', '')}</text>
    <circle cx={px + 22} cy={py + 18} r={7} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
  </svg>
}

/**
 * 홀자 패드(하니무스 12-15 「보 높이 · 두 기둥 대비 · 기둥 맞춤 막대 셋 말고 홀자를 직접 만지는 것 하나」).
 * ㅐ 꼴 그림: 보 점을 위아래로 끌면 보 높이, 왼(짧은) 기둥 위 끝 · 아래 끝을 끌면 두 기둥 대비와 맞춤.
 * 위 끝만 내리면 아래 맞춤(+1), 아래 끝만 올리면 위 맞춤(−1), 둘 다면 그 몫만큼 가운데 쪽.
 * pillar = 위 몫 + 아래 몫(0~pMax), align = (위 − 아래) / pillar.
 */
const VW = 160, VH = 140, VT = 16, VB = 124, VL = 62, VR = 106
// 패드 = 실제 글자 비율(하니무스 12-15 「패드 보 높이와 글자 보 높이 비율이 다름」): 평균 글자 기둥 ≈ 900u,
// 보 하나는 기둥 위에서 45.5%, 보 둘(ㅑ)은 사이 약 290u(avg-400 가 · 야 잼)
const PILLAR_U = 900, BEAM_REST = 0.455, GAP0 = (VB - VT) * 290 / PILLAR_U
// 보 한도: 기둥 위 끝 · 아래 끝 가까이까지(글자마다 기둥 끝은 엔진이 막음, style.ts personality)
const BEAM_UP = 360, BEAM_DN = 440
type VowelValue = { beam: number; pillar: number; align: number; gap: number }
export function VowelPad({ beam, gap = 0, two = false, pillar, align, pMax, onChange, onActive }: { beam: number; gap?: number; two?: boolean; pillar: number; align: number; pMax: number; onChange: (v: VowelValue) => void; onActive?: (on: boolean) => void }) {
  const ref = useRef<SVGSVGElement>(null)
  const grab = useRef<'beam' | 'up' | 'down' | 'top' | 'bot' | null>(null)
  const len = VB - VT, mid = VT + len * BEAM_REST, uPx = len / PILLAR_U
  const top = pillar * (1 + align) / 2, bot = pillar * (1 - align) / 2
  const yTop = VT + top * len, yBot = VB - bot * len
  const yBeam = mid + beam * uPx
  // 보 둘: 위 보 · 아래 보 자리(처음 간격 GAP0 px)
  const yUp = mid + beam * uPx - GAP0 / 2 - (gap / 2) * uPx, yDown = mid + beam * uPx + GAP0 / 2 + (gap / 2) * uPx
  const emit = (t: number, b: number, bm: number, g: number, moving: 'top' | 'bot' | null) => {
    t = Math.max(0, t); b = Math.max(0, b)
    if (moving === 'top') t = Math.min(t, pMax - b)
    else if (moving === 'bot') b = Math.min(b, pMax - t)
    else if (t + b > pMax) { const k = pMax / (t + b); t *= k; b *= k }
    const p = t + b
    onChange({ beam: Math.round(Math.max(-BEAM_UP, Math.min(BEAM_DN, bm)) * 10) / 10, gap: Math.round(g * 10) / 10, pillar: Math.round(p * 100) / 100, align: p > 0.005 ? Math.round((t - b) / p * 100) / 100 : align })
  }
  const pos = (event: ReactPointerEvent<SVGSVGElement>) => {
    // 그림이 상자 안 가운데로 맞춰져(meet) 남는 띠가 있어도 바른 자리로
    const r = ref.current?.getBoundingClientRect()
    if (!r) return [0, 0]
    const k = Math.min(r.width / VW, r.height / VH), ox = (r.width - VW * k) / 2, oy = (r.height - VH * k) / 2
    return [(event.clientX - r.left - ox) / k, (event.clientY - r.top - oy) / k]
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const [, sy] = pos(event)
    const g = grab.current
    if (g === 'beam') {
      let v = (sy - mid) / uPx
      if (Math.abs(v) < 80 * SNAP) v = 0
      emit(top, bot, v, gap, null)
    } else if (g === 'up' || g === 'down') {
      // 끄는 보만 움직임: 다른 보는 그대로, 가운데 · 간격을 새로 셈(보가 서로 넘지 않게 최소 간격 3px, 실제 사이는 엔진이 막음)
      const other = g === 'up' ? yDown : yUp
      // 패드 안에서만(하니무스 12-15 「아래 보를 화면 밖으로 끌 수 있음」), 가운데가 한도(BEAM_UP · BEAM_DN)를 넘으면 끄는 보를 멈춤(다른 보는 그대로)
      const lo = Math.max(VT + 4, 2 * (mid - BEAM_UP * uPx) - other), hi = Math.min(VB - 4, 2 * (mid + BEAM_DN * uPx) - other)
      const yc = Math.max(lo, Math.min(hi, sy))
      const y = g === 'up' ? Math.min(yc, other - 3) : Math.max(yc, other + 3)
      // 걸림은 끄는 보 자기 처음 자리에서만(가운데에 걸면 다른 보가 같이 움직임)
      const home = g === 'up' ? mid - GAP0 / 2 : mid + GAP0 / 2
      const yy = Math.abs(y - home) < 3 ? home : y
      const uu = g === 'up' ? yy : other, dd = g === 'up' ? other : yy
      const c = ((uu + dd) / 2 - mid) / uPx, w = ((dd - uu) - GAP0) / uPx
      emit(top, bot, c, w, null)
    } else if (g === 'top') {
      const t = (sy - VT) / len
      emit(t < 0.02 ? 0 : t, bot, beam, gap, 'top')
    } else if (g === 'bot') {
      const b = (VB - sy) / len
      emit(top, b < 0.02 ? 0 : b, beam, gap, 'bot')
    }
  }
  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    const [sx, sy] = pos(event)
    const d = (x: number, y: number) => Math.hypot(sx - x, sy - y)
    const cx = (VL + VR) / 2
    const c: [typeof grab.current, number][] = two
      ? [['up', d(cx, yUp)], ['down', d(cx, yDown)], ['top', d(VL, yTop)], ['bot', d(VL, yBot)]]
      : [['beam', d(cx, yBeam)], ['top', d(VL, yTop)], ['bot', d(VL, yBot)]]
    grab.current = c.sort((a, b) => a[1] - b[1])[0][0]
    event.currentTarget.setPointerCapture(event.pointerId)
    onActive?.(true)
  }
  const up = () => { grab.current = null; onActive?.(false) }
  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    const k: Record<string, () => void> = {
      ArrowUp: () => emit(top, bot, beam - 5, gap, null), ArrowDown: () => emit(top, bot, beam + 5, gap, null),
      ArrowRight: () => emit(top + 0.02, bot, beam, gap, 'top'), ArrowLeft: () => emit(Math.max(0, top - 0.02), bot, beam, gap, 'top'),
    }
    const f = k[event.key]
    if (!f) return
    event.preventDefault(); f()
  }
  const beams = two ? [yUp, yDown] : [yBeam]
  return <svg ref={ref} viewBox={`0 0 ${VW} ${VH}`} className={styles.pad} role="slider" tabIndex={0} aria-label={two ? '홀자 · 보 둘' : '홀자 · 보 하나'}
    aria-valuetext={`보 ${beam}u · 기둥 대비 ${Math.round(pillar * 100)}%`} data-testid="stem-vowel-pad" data-beam={beam} data-gap={gap} data-pillar={pillar} data-align={align}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
    <rect x={4} y={4} width={VW - 8} height={VH - 8} rx={8} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.editGuide} />
    {/* 처음 꼴(점선) */}
    <line x1={VL} x2={VL} y1={VT} y2={VB} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    {(two ? [mid - GAP0 / 2, mid + GAP0 / 2] : [mid]).map((y) => <line key={y} x1={VL} x2={VR} y1={y} y2={y} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />)}
    {/* 지금 꼴 */}
    <line x1={VR} x2={VR} y1={VT} y2={VB} stroke={EDIT_COLOR.foreground} strokeWidth={10} />
    <line x1={VL} x2={VL} y1={yTop} y2={yBot} stroke={EDIT_COLOR.foreground} strokeWidth={10} />
    {beams.map((y, i) => <line key={i} x1={VL} x2={VR} y1={y} y2={y} stroke={EDIT_COLOR.foreground} strokeWidth={8} />)}
    {beams.map((y, i) => <circle key={`d${i}`} cx={(VL + VR) / 2} cy={y} r={8} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />)}
    <circle cx={VL} cy={yTop} r={7} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
    <circle cx={VL} cy={yBot} r={7} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
  </svg>
}
