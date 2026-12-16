import { useState, useRef } from 'react'
import type React from 'react'
import type { InputHTMLAttributes } from 'react'
import styles from './LabRange.module.css'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'step' | 'min' | 'max'> & {
  value: number
  min: number
  max: number
  /** 값이 바뀔 때(끌 땐 매끄럽게, 걸림 자리 가까이선 그 값으로) */
  onValue: (value: number) => void
  /** 걸림 자리(기본값 · 심어 둔 값). 막대 위에 작은 점으로 보이고, 가까이 끌면 딱 걸린다 */
  detents?: readonly number[]
  /** 끄는 중인지(손 댐 true · 뗌 false) — 끄는 동안엔 꼴만, 뗀 뒤 칸 · 줄바꿈을 맞추게 */
  onActive?: (active: boolean) => void
  /** 걸림 점 아래 짧은 이름(값 → 글). 양 끝 값은 막대 끝에 맞춰 붙임 */
  labels?: Readonly<Record<number, string>>
}

/** 걸림 너비: 막대 길이의 4% */
const SNAP = 0.04

/**
 * 줄기 시험판 막대(하니무스 12-15 「핸들러도 없고 손가락 인식면도 작고」 · 「움직일 때는 매끄럽게, 심어 둔 값에서만 딱딱 걸리게」).
 * 공용 RangeBar는 제품 화면이 같이 쓰니 건드리지 않고, 시험판에만 둥근 손잡이 + 높이 44px 닿는 면 + 걸림 자리.
 */
export function LabRange({ value, min, max, onValue, detents: all = [], onActive, labels, ...props }: Props) {
  const detents = all.filter((d, i) => d >= min && d <= max && all.indexOf(d) === i)
  const last = useRef<number | null>(null)
  const [held, setHeld] = useState(false)
  const hold = (on: boolean) => { setHeld(on); onActive?.(on) }
  /** 끌기는 직접 받는다(기본 막대는 대각선 · 빠른 끌기에서 손가락을 놓침): 손가락을 붙잡아 두고 가로 자리만으로 값을 냄 */
  const drag = useRef<{ id: number; off: number } | null>(null)
  const wrapRef = useRef<HTMLSpanElement | null>(null)
  const THUMB = 36
  const at = (x: number) => { const r = wrapRef.current!.getBoundingClientRect()
    return min + Math.min(1, Math.max(0, (x - r.left - THUMB / 2) / Math.max(1, r.width - THUMB))) * span }
  const setWrap = (el: HTMLSpanElement | null) => { wrapRef.current = el
    // 끄는 동안 화면이 같이 밀리지 않게(리액트 touchmove는 막을 수 없는 꼴이라 직접 붙임)
    el?.addEventListener('touchmove', (event) => { if (drag.current) event.preventDefault() }, { passive: false }) }
  const down = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.button > 0 || props.disabled) return
    const r = event.currentTarget.getBoundingClientRect()
    const knobX = r.left + THUMB / 2 + (r.width - THUMB) * ((value - min) / span)
    // 손잡이를 잡았으면 잡은 자리 그대로(튀지 않게), 길을 눌렀으면 그 자리로
    const off = Math.abs(event.clientX - knobX) <= 22 ? event.clientX - knobX : 0
    drag.current = { id: event.pointerId, off }
    event.currentTarget.setPointerCapture(event.pointerId)
    hold(true)
    // 손 뗌을 놓치지 않게 창에서도 한 번 더 받음(기기에 따라 붙잡은 칸으로 pointerup이 안 올 때가 있음)
    const end = () => { window.removeEventListener('pointerup', end, true); window.removeEventListener('pointercancel', end, true); window.removeEventListener('touchend', end, true)
      if (drag.current) { drag.current = null; hold(false) } }
    window.addEventListener('pointerup', end, true); window.addEventListener('pointercancel', end, true); window.addEventListener('touchend', end, true)
    if (!off) input(at(event.clientX))
  }
  const move = (event: React.PointerEvent<HTMLSpanElement>) => { const d = drag.current; if (d && d.id === event.pointerId) input(at(event.clientX - d.off)) }
  const up = (event: React.PointerEvent<HTMLSpanElement>) => { if (drag.current?.id !== event.pointerId) return; drag.current = null; hold(false) }
  const span = max - min || 1
  const p = ((value - min) / span) * 100
  const input = (raw: number) => {
    let v = raw, hit: number | null = null
    for (const d of detents) if (Math.abs(raw - d) <= SNAP * span && (hit === null || Math.abs(raw - d) < Math.abs(raw - hit))) hit = d
    if (hit !== null) v = hit
    if (hit !== null && hit !== last.current) navigator.vibrate?.(8)
    last.current = hit
    onValue(v)
  }
  /** 이름 붙일 점 옆(dir 쪽) 가까이에 다른 걸림 점이 있나 — 있으면 이름을 반대쪽에 */
  const near = (d: number, dir: 1 | -1) => detents.some((o) => o !== d && (o - d) * dir > 0 && Math.abs(o - d) < 0.28 * span)
  return <span className={styles.wrap} data-lab-range ref={setWrap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
    <input type="range" className={styles.range} value={value} min={min} max={max} step="any" style={{ ['--p' as string]: `${p}%`, ['--f' as string]: p / 100 }}
      onChange={(event) => input(Number(event.target.value))}
      {...props} />
    {/* 손잡이는 직접 그림: 거꾸로 선 물방울(뾰족한 끝이 아래 걸림 점을 가리킴). 평소 속 채움, 잡는 동안 속 빔 */}
    <span className={styles.knob} data-held={held || undefined} style={{ left: `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${p / 100})` }} aria-hidden="true">
      <svg viewBox="0 0 18 24" width="18" height="24">{held
        ? <path d="M9 22.5C9 22.5 1.5 14.5 1.5 9a7.5 7.5 0 0 1 15 0c0 5.5-7.5 13.5-7.5 13.5Z" strokeWidth="2" strokeLinejoin="round" />
        : <circle cx="9" cy="15" r="6.5" strokeWidth="2.5" />}</svg>
    </span>
    {detents.map((d) => <span key={d} className={styles.tick} data-on={d === value || undefined} style={{ left: `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${(d - min) / span})` }} aria-hidden="true" />)}
    {labels && Object.entries(labels).map(([d, text]) => { const f = (Number(d) - min) / span
      return <span key={d} className={styles.tickLabel} data-at={f >= 0.75 || (f > 0.25 && near(Number(d), 1) && !near(Number(d), -1)) ? 'end' : 'start'} style={{ left: `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${f})` }} aria-hidden="true">{text}</span> })}
  </span>
}
