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
export function OffsetPad({ x, y, max, onChange, onActive }: { x: number; y: number; max: number; onChange: (x: number, y: number) => void; onActive?: (on: boolean) => void }) {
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
  return <svg ref={ref} viewBox={`0 0 ${OW} ${OH}`} className={styles.pad} role="slider" tabIndex={0} aria-label="닿자 자리"
    aria-valuetext={`가로 ${x}u · 세로 ${y}u`} data-testid="stem-offset-pad" data-x={x} data-y={y}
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
    <text x={px} y={py + 5} textAnchor="middle" className={styles.label}>닿자</text>
    <circle cx={px + 22} cy={py + 18} r={7} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
  </svg>
}

/**
 * 홀자 패드(하니무스 12-15 「보 높이 · 두 기둥 대비 · 기둥 맞춤 막대 셋 말고 홀자를 직접 만지는 것 하나」).
 * ㅐ 꼴 그림: 보 점을 위아래로 끌면 보 높이, 왼(짧은) 기둥 위 끝 · 아래 끝을 끌면 두 기둥 대비와 맞춤.
 * 위 끝만 내리면 아래 맞춤(+1), 아래 끝만 올리면 위 맞춤(−1), 둘 다면 그 몫만큼 가운데 쪽.
 * pillar = 위 몫 + 아래 몫(0~pMax), align = (위 − 아래) / pillar.
 */
const VW = 160, VH = 140, VT = 16, VB = 124, VL = 62, VR = 106, BEAM_MAX = 80
export function VowelPad({ beam, pillar, align, pMax, onChange, onActive }: { beam: number; pillar: number; align: number; pMax: number; onChange: (v: { beam: number; pillar: number; align: number }) => void; onActive?: (on: boolean) => void }) {
  const ref = useRef<SVGSVGElement>(null)
  const grab = useRef<'beam' | 'top' | 'bot' | null>(null)
  const len = VB - VT
  const top = pillar * (1 + align) / 2, bot = pillar * (1 - align) / 2
  const yTop = VT + top * len, yBot = VB - bot * len
  const yBeam = (VT + VB) / 2 + (beam / BEAM_MAX) * len * 0.32
  // 끄는 끝만 움직임: 합이 pMax를 넘으면 끄는 쪽만 멈춤(다른 끝은 그대로, 하니무스 12-15 「위를 끄는데 아래가 같이 움직임」)
  const put = (t: number, b: number, bm = beam, moving: 'top' | 'bot' | null = null) => {
    t = Math.max(0, t); b = Math.max(0, b)
    if (moving === 'top') t = Math.min(t, pMax - b)
    else if (moving === 'bot') b = Math.min(b, pMax - t)
    else if (t + b > pMax) { const k = pMax / (t + b); t *= k; b *= k }
    const p = t + b
    onChange({ beam: Math.round(bm), pillar: Math.round(p * 100) / 100, align: p > 0.005 ? Math.round((t - b) / p * 100) / 100 : align })
  }
  const pos = (event: ReactPointerEvent<SVGSVGElement>) => {
    const r = ref.current?.getBoundingClientRect()
    return r ? [(event.clientX - r.left) * VW / r.width, (event.clientY - r.top) * VH / r.height] : [0, 0]
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const [, sy] = pos(event)
    if (grab.current === 'beam') {
      let v = ((sy - (VT + VB) / 2) / (len * 0.32)) * BEAM_MAX
      if (Math.abs(v) < BEAM_MAX * SNAP) v = 0
      put(top, bot, Math.max(-BEAM_MAX, Math.min(BEAM_MAX, v)))
    } else if (grab.current === 'top') {
      const t = (sy - VT) / len
      put(t < 0.02 ? 0 : t, bot, beam, 'top')
    } else if (grab.current === 'bot') {
      const b = (VB - sy) / len
      put(top, b < 0.02 ? 0 : b, beam, 'bot')
    }
  }
  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    const [sx, sy] = pos(event)
    const d = (x: number, y: number) => Math.hypot(sx - x, sy - y)
    const c = [['beam', d((VL + VR) / 2, yBeam)], ['top', d(VL, yTop)], ['bot', d(VL, yBot)]] as const
    grab.current = [...c].sort((a, b) => a[1] - b[1])[0][0]
    event.currentTarget.setPointerCapture(event.pointerId)
    onActive?.(true)
  }
  const up = () => { grab.current = null; onActive?.(false) }
  const key = (event: KeyboardEvent<SVGSVGElement>) => {
    const k: Record<string, () => void> = {
      ArrowUp: () => put(top, bot, Math.max(-BEAM_MAX, beam - 5)), ArrowDown: () => put(top, bot, Math.min(BEAM_MAX, beam + 5)),
      ArrowRight: () => put(top + 0.02, bot, beam, 'top'), ArrowLeft: () => put(Math.max(0, top - 0.02), bot, beam, 'top'),
    }
    const f = k[event.key]
    if (!f) return
    event.preventDefault(); f()
  }
  const hint = beam ? `보 ${beam > 0 ? '+' : ''}${beam}u` : '보 그대로'
  return <svg ref={ref} viewBox={`0 0 ${VW} ${VH}`} className={styles.pad} role="slider" tabIndex={0} aria-label="홀자"
    aria-valuetext={`${hint} · 기둥 대비 ${Math.round(pillar * 100)}%`} data-testid="stem-vowel-pad" data-beam={beam} data-pillar={pillar} data-align={align}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
    <rect x={4} y={4} width={VW - 8} height={VH - 8} rx={8} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.editGuide} />
    {/* 처음 꼴(점선) */}
    <line x1={VL} x2={VL} y1={VT} y2={VB} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    <line x1={VL} x2={VR} y1={(VT + VB) / 2} y2={(VT + VB) / 2} stroke={EDIT_COLOR.editGuide} strokeDasharray="3 3" />
    {/* 지금 꼴 */}
    <line x1={VR} x2={VR} y1={VT} y2={VB} stroke={EDIT_COLOR.foreground} strokeWidth={10} />
    <line x1={VL} x2={VL} y1={yTop} y2={yBot} stroke={EDIT_COLOR.foreground} strokeWidth={10} />
    <line x1={VL} x2={VR} y1={yBeam} y2={yBeam} stroke={EDIT_COLOR.foreground} strokeWidth={8} />
    <circle cx={(VL + VR) / 2} cy={yBeam} r={8} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
    <circle cx={VL} cy={yTop} r={7} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
    <circle cx={VL} cy={yBot} r={7} fill={EDIT_COLOR.foreground} stroke={EDIT_COLOR.surface} strokeWidth={3} />
  </svg>
}
