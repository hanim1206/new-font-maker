import { Fragment, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { AlignHorizontalSpaceAround, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, Shuffle, AlignVerticalJustifyStart, Check, Copy, Dices, Download, Smartphone, Info, ThumbsUp, ThumbsDown, Trash2, Undo2, LayoutList, PenLine, PenTool, RotateCcw, Shapes, Sparkles } from 'lucide-react'
import type { PenPoint } from '../../src/services/penStrokeFit'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { pointsToSvgD } from '../../src/utils/pathUtils'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { ChoiceGroup, ChoiceItem } from '../components/ui/choice-group'
import { Switch } from '../components/ui/switch'
import { Input } from '../components/ui/input'
import { Pressable } from '../components/ui/pressable'
import { openGallery, type Mark, type Saved } from './gallery'
import { Field } from '../components/ui/range'
import { LabRange } from './LabRange'
import { knobIcon } from './KnobIcon'
import { BalancePad, OffsetPad, VowelPad } from './BalancePad'
import { EDIT_COLOR } from '../editColors'
import { drawnStem, STEMS, type DrawnStem, type StemKind } from '../strokeLab'
import { bendStems, densify, type DrawnBends } from '../stemEngine/bend'
import { keepApart } from '../stemEngine/rules'
import { resolveTouches, type Cut, type TouchMode } from '../stemEngine/touch'
import { frontOrder, jamoGroups, minGapStems, settleGaps, shortStemBridge, type GapMode } from './spacing'
import { drawStems } from '../stemEngine/draw'
import type { Stem } from '../stemEngine/types'
import { DEFAULT_PRESET, loadAvg, loadFull, WEIGHTS, WIDE_META, type Preset, type Weight } from './data'
import { closeLoop } from './closeLoop'
import { applyEdits, type StemEdit, type StemEdits } from './editStems'
import { choOf, familyOf, reaches, spreadEdits, type Scope } from './family'
import { FLAT_PRESS, keepPoke, nibEnds, nibStems, PLAIN_STYLE, pressStems, roundCorners, bleedKeep, halftoneInk, serifs, styleBase, textureInk, type GlyphStyle, type SerifMode } from './style'
import { ClayPad } from './ClayPad'
import { FLAT_PTS, ptsToPress, type PressPt } from './pressPts'
import { difference, union } from '../../src/services/polygonBoolean'
import { PRESETS, previewPath, spectrumBends, spectrumLabel, spectrumPreview, SPECTRUM_MAX, strengthBends } from './presets'
import styles from './StemLabPage.module.css'

/**
 * 줄기 시험판(P7 · 엔진 2). 줄기 여섯을 그으면 글자가 생기고, 판에서 본다.
 * 옛 빚기 시험판(`/mold-lab`)과 섞지 않는다 — 가져오는 것은 긋기 판의 입력 읽기(`strokeLab.ts` `drawnStem`)뿐이고,
 * 그 뒤(뼈대 · 휨 입히기 · 그리기)는 모두 `stemEngine`이 한다. 칸 상자 · 흐림 선 · 사다리 · 저장 · 써 넣기 없음.
 * 뼈대 = P1 평균 글자 줄기(`data.ts`). 그은 것은 이 기기에만(localStorage), 휨만 옮긴다.
 */

const PAD_W = 0.75
const VIEW = 1000
const PAD_INK = 0.06
const UNIT_BOX = { x: 0, y: 0, width: 1, height: 1 }
const SAVE_KEY = 'stem-lab-raws-v1'
const SAMPLE = '한글가나다마바하파 바퀴 지우개 여우 개해 깨빠'
/** 긋기 창 본보기 글자: 여섯 줄기(기둥 · 짧은기둥 · 곁줄기 · 보 · 삐침 · 동그라미)가 다 든 셋 */
const DRAW_SAMPLE = '가을수'

/** 주사위 문장 낱말: 줄기 자료(P1 통과 906자) 안 글자로만 된 낱말 */
const WORDS = '바퀴 고파 하루 수고 여유 비가 오는 바다 위로 해가 함께 피고 새가 우는 하나 코가 위에 지우개 마당 나무 오후 글자 노을 붉게 지나 어머니 가을 한글 마을 조건 포도 바나나 우유 두부 과자 토끼 나비 여우 하마 까치 상어 조개 대나무 고구마 가지 토마토 자두 레몬 노란 파란 초록 주황 새벽 휴가 자유 가게 시계 의자 계단 마루 화분 모자 바지 치마 구두 야구 농구 요가 도화지 가위 지도 우주 지구 파도 바위 호수 도시 카페 표준화 귀여운 흔들림'.split(' ')

/** 낱말 여섯을 골라 한 문장으로(have에 없는 글자가 든 낱말은 뺌) */
function rollSentence(have?: (c: string) => boolean): string {
  const pool = WORDS.filter((w) => !have || [...w].every(have))
  const out: string[] = []
  while (out.length < 6 && out.length < pool.length) {
    const w = pool[Math.floor(Math.random() * pool.length)]
    if (!out.includes(w)) out.push(w)
  }
  return out.join(' ')
}

type Raws = Partial<Record<StemKind, PenPoint[]>>

function Guide({ kind }: { kind: StemKind }) {
  const props = { fill: 'none', stroke: EDIT_COLOR.editGuide, strokeWidth: 4, strokeDasharray: '12 16', strokeLinecap: 'round' as const }
  const cx = PAD_W * VIEW / 2
  if (kind === 'vertical') return <line x1={cx} y1={150} x2={cx} y2={850} {...props} />
  if (kind === 'shortVertical') return <line x1={cx} y1={340} x2={cx} y2={660} {...props} />
  if (kind === 'horizontal') return <line x1={cx - 150} y1={500} x2={cx + 150} y2={500} {...props} />
  if (kind === 'longHorizontal') return <line x1={70} y1={500} x2={PAD_W * VIEW - 70} y2={500} {...props} />
  if (kind === 'diagonal') return <line x1={cx + 200} y1={240} x2={cx - 200} y2={760} {...props} />
  return <circle cx={cx} cy={500} r={240} {...props} />
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value))
function pointsOf(event: ReactPointerEvent<SVGSVGElement>): PenPoint[] {
  const rect = event.currentTarget.getBoundingClientRect()
  const native = event.nativeEvent as globalThis.PointerEvent & { getCoalescedEvents?: () => globalThis.PointerEvent[] }
  const list = native.getCoalescedEvents?.() ?? []
  const one = (x: number, y: number) => ({ x: clamp((x - rect.left) / rect.width * PAD_W, PAD_W), y: clamp((y - rect.top) / rect.height, 1) })
  return list.length ? list.map((item) => one(item.clientX, item.clientY)) : [one(event.clientX, event.clientY)]
}
const rawPath = (raw: readonly PenPoint[]) => raw.map((point, i) => `${i === 0 ? 'M' : 'L'}${(point.x * VIEW).toFixed(1)} ${(point.y * VIEW).toFixed(1)}`).join(' ')

function readRaws(): Raws {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}') as Raws } catch { return {} }
}

/** 그은 줄기 → 엔진 2 입력(휨 모양만) */
function bendsOf(stems: Partial<Record<StemKind, DrawnStem>>): DrawnBends {
  const out: DrawnBends = {}
  for (const [kind, stem] of Object.entries(stems) as [StemKind, DrawnStem | undefined][]) {
    if (stem?.ok) out[kind] = { shape: stem.shape, loop: stem.loop }
  }
  return out
}

function inkD(ink: MultiPolygon): string {
  let d = ''
  for (const polygon of ink) for (const ring of polygon) {
    d += ring.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * VIEW).toFixed(1)} ${(y * VIEW).toFixed(1)}`).join('') + 'Z'
  }
  return d
}

export type Look = Pick<GlyphStyle, 'end' | 'rough' | 'bleed' | 'ht' | 'htSize' | 'htStep' | 'htAngle' | 'serifHead' | 'serifTail' | 'serifSize' | 'serifLen' | 'corner' | 'nib' | 'nibAngle' | 'nibFollow'> & { space?: GapMode }
// eslint-disable-next-line react-refresh/only-export-components -- 폰트 추출(stemExport)이 같은 길을 쓴다. 따로 모듈로 옮기는 건 다음
export const lookOf = (st: GlyphStyle, space: GapMode): Look => ({ end: st.end, rough: st.rough, bleed: st.bleed, ht: st.ht, htSize: st.htSize, htStep: st.htStep, htAngle: st.htAngle, serifHead: st.serifHead, serifTail: st.serifTail, serifSize: st.serifSize, serifLen: st.serifLen, corner: st.corner, nib: st.nib, nibAngle: st.nibAngle, nibFollow: st.nibFollow, space })
/** 펜 · 부리 · 모서리 · 질감까지 다 그린 잉크 */
function finishInk(stems: Stem[], cuts: Cut[] | undefined, gap: number | undefined, look?: Look): MultiPolygon {
  let ink = drawStems(stems, { joins: true, cuts, gap, round: look?.end === 'round' }).ink
  // 납작 촉이면 열린 끝을 촉 날 방향으로(부리 켠 끝 · 둥근 끝은 그대로)
  if ((look?.nib || look?.corner) && look.end !== 'round') ink = nibEnds(ink, stems, look.nib, look.nibAngle, look.nibFollow, look.serifHead !== 'none', look.serifTail !== 'none', look.corner)
  const sf = look ? serifs(stems, look.serifHead, look.serifTail, look.serifSize, look.serifLen) : []
  if (sf.length && ink.length) ink = union(ink, sf)
  if (look?.corner) ink = roundCorners(ink, stems, look.corner)
  if (!look || !(look.rough || look.bleed)) return ink
  // 번짐은 틈을 메우지 않게: 이어지지 않은 줄기 사이 빈 곳은 번진 뒤 다시 비움 → 거칠기는 그 뒤에
  let out = look.bleed ? textureInk(ink, 0, look.bleed) : ink
  if (look.bleed) { const keep = bleedKeep(ink, stems, look.bleed, gap ?? 0); if (keep.length) out = difference(out, keep) }
  if (look.rough) out = textureInk(out, look.rough, 0)
  // 틈 컷(ㅐ 두 기둥 사이 얇은 일자 틈 등)도 번진 뒤 다시 비움 — 번짐이 흰 선을 메우지 않게(하니무스 12-15 「개 해 깨 두 기둥 사이 틈이 없어」)
  if (cuts?.length) {
    const whole = drawStems(stems, { joins: true, gap, round: look.end === 'round' }).ink
    const slit = difference(whole, drawStems(stems, { joins: true, cuts, gap, round: look.end === 'round' }).ink)
    if (slit.length) out = difference(out, slit)
  }
  return out
}
/**
 * 틈은 맨 마지막 후보정(하니무스 12-15 「그렇게 하자」): ① 한 자소 안에서 원래 떨어진 획끼리는 최소 틈(열린 끝을 짧게, 안 되면 얇은 일자로 깎음,
 * 원래 이어진 꺾임 · 이음은 안 건드림) → ② 자소끼리 붙는 곳은 흰 선(필순 뒤 자소가 깎임). orig = 고치기 전 뼈대(원래 떨어져 있었나 보려고)
 */
// eslint-disable-next-line react-refresh/only-export-components -- 폰트 추출(stemExport)이 같은 길을 쓴다. 따로 모듈로 옮기는 건 다음
export const inkOf = (stems: Stem[], cuts: Cut[] | undefined, gap: number | undefined, look?: Look, orig?: readonly Stem[]) => {
  const ink = gappedInk(stems, cuts, gap, look, orig)
  // 망점은 맨 끝: 다 그린 잉크(틈 · 흰 선까지 낸 뒤) 안만 점으로
  return look?.ht ? halftoneInk(ink, look.htSize, look.htStep, look.htAngle) : ink
}
const gappedInk = (stems: Stem[], cuts: Cut[] | undefined, gap: number | undefined, look?: Look, orig?: readonly Stem[]) => {
  if (!look?.space || look.space === 'off' || !gap) return finishInk(stems, cuts, gap, look)
  const m = minGapStems(stems, gap, look.end === 'round', { within: true, orig })
  const ink = settleGaps(frontOrder(jamoGroups(m.stems), orig).map((g) => {
    const ns = new Set(g.map((x) => x.n))
    const own = [...(cuts ?? []), ...m.cuts].filter((c) => ns.has(c[0]) && ns.has(c[1]))
    return finishInk(g, own, gap, look)
  }), gap, 'cut')
  const bridge = shortStemBridge(m.stems, gap, (g) => finishInk(g, undefined, gap, look))
  return bridge.length ? union(ink, bridge) : ink
}

interface Ext { x0: number; y0: number; x1: number; y1: number }
/** 보통 칸(−20~1040)에 잉크가 넘치면 넘친 만큼 넓힌 테두리(u). 여러 글자를 같이 넣으면 판 전체가 한 테두리 — 한 글자만 커져도 다른 글자는 그대로 */
function extentOf(inks: readonly (MultiPolygon | undefined)[]): Ext {
  // 여유 45u: 굵은 글자 · 자소 나눔처럼 조금 넘치는 일로 판 전체 크기가 출렁이지 않게(하니무스 12-15)
  let x0 = -45, y0 = -45, x1 = 1065, y1 = 1065
  for (const ink of inks) if (ink) for (const poly of ink) for (const [x, y] of poly[0] ?? []) {
    x0 = Math.min(x0, x * VIEW - 20); x1 = Math.max(x1, x * VIEW + 20)
    y0 = Math.min(y0, y * VIEW - 20); y1 = Math.max(y1, y * VIEW + 20)
  }
  return { x0, y0, x1, y1 }
}
/** 판 테두리: 여유 둔 em 네모(−70~1070u)를 너비 · 기울기로 옮긴 바깥 상자 */
function boardExt(width: number, slant: number): Ext {
  const k = Math.tan((slant * Math.PI) / 180), m = 70
  const xs = [-m, VIEW + m].flatMap((x) => [-m, VIEW + m].map((y) => VIEW / 2 + (x - VIEW / 2) * width + (VIEW / 2 - y) * k))
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: -m, y1: VIEW + m }
}
function squareBox(e: Ext): string {
  const side = Math.max(e.x1 - e.x0, e.y1 - e.y0)
  const cx = (e.x0 + e.x1) / 2, cy = (e.y0 + e.y1) / 2
  return `${(cx - side / 2).toFixed(1)} ${(cy - side / 2).toFixed(1)} ${side.toFixed(1)} ${side.toFixed(1)}`
}
const fitBox = (ink: MultiPolygon) => {
  const e = extentOf([ink]), m = 0.06 * Math.max(e.x1 - e.x0, e.y1 - e.y0)
  return squareBox({ x0: e.x0 - m, x1: e.x1 + m, y0: e.y0 - m, y1: e.y1 + m })
}

type GridKind = 'square' | 'circle'
const GRIDS: { id: GridKind; label: string }[] = [{ id: 'square', label: '네모' }, { id: 'circle', label: '동그라미' }]
/** 잉크 안 점인지(짝홀 규칙, 모든 고리) */
function insideInk(ink: MultiPolygon, x: number, y: number): boolean {
  let inside = false
  for (const polygon of ink) for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j]
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}
/** 격자 칸(u, 0에서 시작) 가운데 중 잉크가 반 넘게 덮은 칸(3×3 표본 5개 이상) [임시] */
function gridCells(ink: MultiPolygon, stepU: number): [number, number][] {
  const e = extentOf([ink]), out: [number, number][] = []
  for (let i = Math.floor(e.x0 / stepU); i * stepU < e.x1; i++) for (let j = Math.floor(e.y0 / stepU); j * stepU < e.y1; j++) {
    let n = 0
    for (const a of [1, 3, 5]) for (const b of [1, 3, 5]) if (insideInk(ink, (i * stepU + a * stepU / 6) / VIEW, (j * stepU + b * stepU / 6) / VIEW)) n++
    if (n >= 5) out.push([(i + 0.5) * stepU, (j + 0.5) * stepU])
  }
  return out
}

/** 문장 보기 글자 크기 = 한 줄에 몇 자(하니무스 12-16 「1 · 2 · 3 · 4열로 딱딱, 열이 꽉 차게」). 위가 큼 */
const LINE_COLS = [1, 2, 3, 4, 5, 6, 8] as const

/** 글자 크기 세로 막대: 자리 = 한 줄 글자 수, 단계마다 딱 걸림 */
function SizeBar({ value, onValue }: { value: number; onValue: (v: number) => void }) {
  const [held, setHeld] = useState(false)
  const n = LINE_COLS.length, at = Math.max(0, LINE_COLS.indexOf(value as typeof LINE_COLS[number]))
  const top = (i: number) => `calc(12px + (100% - 24px) * ${i / (n - 1)})`
  const set = (event: ReactPointerEvent<HTMLDivElement>) => { const r = event.currentTarget.getBoundingClientRect(), pad = 12
    const i = Math.round(Math.min(1, Math.max(0, (event.clientY - r.top - pad) / Math.max(1, r.height - pad * 2))) * (n - 1))
    if (LINE_COLS[i] !== value) { navigator.vibrate?.(8); onValue(LINE_COLS[i]) } }
  return <div className={styles.sizeTrack} role="slider" tabIndex={0} aria-label="한 줄 글자 수" aria-orientation="vertical" aria-valuemin={LINE_COLS[0]} aria-valuemax={LINE_COLS[n - 1]} aria-valuenow={value} data-testid="stem-size-bar"
    onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setHeld(true); set(event) }}
    onPointerMove={(event) => { if (held) set(event) }} onPointerUp={() => setHeld(false)} onPointerCancel={() => setHeld(false)} onLostPointerCapture={() => setHeld(false)}
    onKeyDown={(event) => { const d = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0; if (d) { event.preventDefault(); onValue(LINE_COLS[Math.min(n - 1, Math.max(0, at + d))]) } }}>
    {LINE_COLS.map((c, i) => <span key={c} className={styles.sizeTick} style={{ top: top(i) }} aria-hidden="true" />)}
    <span className={styles.sizeKnob} data-held={held || undefined} style={{ top: top(at) }} aria-hidden="true" />
  </div>
}
const RAND_NAME = { mix: '아무거나', gothic: '고딕', char: '개성' } as const

const Glyph = memo(function Glyph({ ink, box, width, height, testId, dots, char, grid, fixed }: { ink: MultiPolygon | undefined; box: string; width: number; height: number; testId?: string; dots?: number; char?: string; grid?: { kind: GridKind; k: number }; fixed?: boolean }) {
  const d = useMemo(() => ink ? inkD(ink) : '', [ink])
  const cells = useMemo(() => ink && dots && grid && grid.k > 0 ? gridCells(ink, dots) : [], [ink, dots, grid])
  const pid = useId()
  const [bx, by, bw, bh] = box.split(' ').map(Number)
  return <svg viewBox={box} width={width} height={height} className={styles.glyph} style={fixed ? { width, height } : undefined} data-testid={testId} data-empty={!ink || undefined} overflow="visible">
    {/* 바탕 점 격자(u 눈금, 0에서 시작해 모든 글자가 같은 격자 위) */}
    {dots ? <>
      <defs><pattern id={pid} width={dots} height={dots} patternUnits="userSpaceOnUse"><circle cx={0} cy={0} r={Math.max(3, dots * 0.07)} fill={EDIT_COLOR.editGuide} /><circle cx={dots} cy={0} r={Math.max(3, dots * 0.07)} fill={EDIT_COLOR.editGuide} /><circle cx={0} cy={dots} r={Math.max(3, dots * 0.07)} fill={EDIT_COLOR.editGuide} /><circle cx={dots} cy={dots} r={Math.max(3, dots * 0.07)} fill={EDIT_COLOR.editGuide} /></pattern></defs>
      <rect x={bx} y={by} width={bw} height={bh} fill={`url(#${pid})`} data-testid="stem-dots" />
    </> : null}
    {ink && grid && cells.length ? <>
      {grid.k < 1 && <path d={d} fill={EDIT_COLOR.foreground} fillOpacity={1 - grid.k} fillRule="evenodd" />}
      <g fill={EDIT_COLOR.foreground} fillOpacity={grid.k} data-testid="stem-grid-ink">
        {cells.map(([cx, cy]) => grid.kind === 'circle'
          ? <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={dots! / 2} />
          : <rect key={`${cx},${cy}`} x={cx - dots! / 2} y={cy - dots! / 2} width={dots} height={dots} />)}
      </g>
    </> : ink ? <path d={d} fill={EDIT_COLOR.foreground} fillRule="evenodd" /> : <text x={500} y={780} textAnchor="middle" fontSize={800} fill={EDIT_COLOR.editGuide}>{char}</text>}
  </svg>
})

/** 줄기 하나 긋는 판(하니무스 12-15 「긋기 여섯 개 캔버스가 한 화면에 다 보이게, 탭 말고」) */
function DrawPad({ kind, no, raw, stem, setRaws }: { kind: StemKind; no: number; raw: PenPoint[] | undefined; stem: DrawnStem | undefined; setRaws: (update: (all: Raws) => Raws) => void }) {
  const [current, setCurrent] = useState<PenPoint[] | null>(null)
  const drawing = useRef<PenPoint[] | null>(null)
  const active = useRef<number | null>(null)
  const padRef = useRef<SVGSVGElement>(null)
  // iOS Safari는 SVG의 `touch-action: none`을 건너뛰기도 한다. 터치 이동을 직접 막는다.
  useEffect(() => {
    const pad = padRef.current
    if (!pad) return
    const block = (event: TouchEvent) => { if (event.cancelable) event.preventDefault() }
    pad.addEventListener('touchstart', block, { passive: false })
    pad.addEventListener('touchmove', block, { passive: false })
    return () => { pad.removeEventListener('touchstart', block); pad.removeEventListener('touchmove', block) }
  }, [])
  const label = STEMS.find((item) => item.kind === kind)?.label ?? ''
  return <div className={styles.padCell} data-state={stem && !stem.ok ? 'warn' : stem?.ok ? 'done' : undefined}>
    <div className={styles.padHead}>
      <span className={styles.padLabel}>{stem?.ok ? <Check aria-hidden="true" /> : <span className={styles.stemNo}>{no}</span>}{label}</span>
      {raw && <Button variant="ghost" size="chip-sm" aria-label={`${label} 다시 긋기`} onClick={() => setRaws((all) => ({ ...all, [kind]: undefined }))} data-testid={`stem-redo-${kind}`}><RotateCcw aria-hidden="true" /></Button>}
    </div>
    <svg ref={padRef} viewBox={`0 0 ${PAD_W * VIEW} ${VIEW}`} className={styles.pad} data-testid={`stem-pad-${kind}`} aria-label={`${label} 긋기`}
      onPointerDown={(event) => {
        if ((event.pointerType === 'mouse' && event.button !== 0) || active.current !== null) return
        event.currentTarget.setPointerCapture(event.pointerId)
        active.current = event.pointerId
        drawing.current = pointsOf(event)
        setCurrent(drawing.current)
      }}
      onPointerMove={(event) => {
        if (!drawing.current || event.pointerId !== active.current) return
        drawing.current = [...drawing.current, ...pointsOf(event)]
        setCurrent(drawing.current)
      }}
      onPointerUp={(event) => {
        if (event.pointerId !== active.current) return
        active.current = null
        const points = drawing.current
        drawing.current = null
        setCurrent(null)
        if (points && points.length >= 2) setRaws((all) => ({ ...all, [kind]: points }))
      }}
      onPointerCancel={() => { active.current = null; drawing.current = null; setCurrent(null) }}>
      <Guide kind={kind} />
      {!current && stem?.ok && <path d={pointsToSvgD(stem.fit.stroke.points, kind === 'circle', UNIT_BOX, VIEW)} fill="none" stroke={EDIT_COLOR.foreground} strokeWidth={PAD_INK * VIEW} strokeLinecap="round" strokeLinejoin="round" />}
      {current && <path d={rawPath(current)} fill="none" stroke={EDIT_COLOR.foreground} strokeWidth={PAD_INK * VIEW} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  </div>
}

function DrawStep({ raws, setRaws, stems, onDone, sample }: { raws: Raws; setRaws: (update: (all: Raws) => Raws) => void; stems: Partial<Record<StemKind, DrawnStem>>; onDone: () => void; sample?: ReactNode }) {
  const warn = STEMS.find((item) => stems[item.kind] && !stems[item.kind]?.ok)
  const done = STEMS.filter((item) => stems[item.kind]?.ok).length
  const note = warn ? `${warn.label}: 다시 한 번 그어 주세요` : done === STEMS.length ? '다 받았어요. 휨만 글자에 옮겨요.' : '점선을 따라 하나씩 그어 주세요'
  return <section className={styles.panel} aria-label="긋기">
    <div className={styles.padGrid} data-testid="stem-pad">
      {STEMS.map((item, at) => <DrawPad key={item.kind} kind={item.kind} no={at + 1} raw={raws[item.kind]} stem={stems[item.kind]} setRaws={setRaws} />)}
    </div>
    {sample}
    <p className={styles.padNote} data-state={warn ? 'warn' : done === STEMS.length ? 'done' : undefined}>{note}</p>
    <Button size="block" onClick={onDone} disabled={done === 0} data-testid="stem-to-board"><Check aria-hidden="true" />이 획으로 쓰기</Button>
  </section>
}

type Source = 'mine' | 'preset'

/** 굵기 몫을 모든 줄기 두께에 곱한다 */
function thicken(stems: Stem[], k: number): Stem[] {
  if (k === 1) return stems
  return stems.map((s) => s.closed
    ? { ...s, thickness: s.thickness.map((t) => t * k), ring: s.ring && { tx: s.ring.tx * k, ty: s.ring.ty * k } }
    : { ...s, thickness: s.thickness * k })
}

type FontJob =
  | { phase: 'make'; key: string; done: number; total: number }
  | { phase: 'ready'; key: string; made: number; failed: number; rough: number; otf: ArrayBuffer; ttf?: ArrayBuffer }
  | { phase: 'error'; key: string; message: string }

/** 뼈대 → 굵기 → 휨 → 기본 규칙(닿자 · 홀자 안 넘기, 안 이어진 줄기 안 넘기) → 만날 때 풀기 */
// eslint-disable-next-line react-refresh/only-export-components -- 폰트 추출(stemExport)이 같은 길을 쓴다. 따로 모듈로 옮기는 건 다음
export function makeGlyph(avg: Stem[], bends: DrawnBends, thick: number, gap: number, mode: TouchMode, st: GlyphStyle = PLAIN_STYLE): { stems: Stem[]; cuts: Cut[] } {
  const base = thicken(densify(styleBase(avg, st)), thick)
  // 자소 사이 틈은 여기서 안 함: 다 그린 뒤 맨 마지막(inkOf · spacing.ts)
  const out = resolveTouches(bendStems(base, bends, (own) => keepApart(base, own, gap).stems), gap, mode)
  const nibbed = st.nib ? nibStems(out.stems, st.nib, st.nibAngle, st.nibFollow) : out.stems
  // 곁줄기 · 짧은기둥이 닿은 줄기 속으로 숨지 않게(획은 안 사라짐)
  return { ...out, stems: keepPoke(pressStems(nibbed, st.press, st.pressV, st.pressO), avg) }
}

/**
 * 펜 하나(하니무스 12-15 「다 하자」): 이어지는 값 넷 = 촉 모양(네모 0 ~ 둥근 1) · 납작함 · 촉 각도(+따라 돎) · 압력.
 * 프리셋 단추는 뺌(하니무스 12-15), 뾰족은 압력 끝을 줄여 만든다. 값 모두 [임시]
 */
const sameVal = (a: unknown, b: unknown) => Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-3) : a === b
/**
 * 굵기마다 압력이 넘지 못하는 두께 몫(하니무스 12-15 「각 두께별로 min max 두께가 있어야」) [임시]:
 * 평균 글자 줄기 두께(u) 한 굵기 아래의 가장 얇은 줄기 ~ 한 굵기 위의 가장 두꺼운 줄기를 이 굵기 가운데값으로 나눈 몫.
 * 값은 stemLab/data/avg-*.json 줄기 두께(가운데 · 가장 얇은 · 가장 두꺼운)에서 잼.
 */
const GAP_PCT0 = 20
// eslint-disable-next-line react-refresh/only-export-components -- 폰트 추출(stemExport)이 같은 길을 쓴다. 따로 모듈로 옮기는 건 다음
export const STEM_T: Record<number, [number, number, number]> = { 100: [30, 23, 35], 200: [41, 34, 49], 300: [52, 42, 62], 400: [68, 51, 82], 500: [81, 59, 99], 600: [92, 65, 114], 700: [104, 72, 129], 800: [116, 78, 144], 900: [135, 87, 176] }
/** 프리셋에 맞는 줄기 두께(새 프리셋은 wide/meta.json에서 잰 값) */
// eslint-disable-next-line react-refresh/only-export-components -- STEM_T와 같은 까닭
export const stemT = (w: number, preset: Preset = DEFAULT_PRESET): [number, number, number] => (preset === 'wide' ? WIDE_META?.stemT[w] : undefined) ?? STEM_T[w]
const pressBounds = (w: number): [number, number] => {
  const mid = stemT(w)[0]
  const lo = w > 100 ? stemT(w - 100)[1] : stemT(100)[1] * 0.8
  const hi = w < 900 ? stemT(w + 100)[2] : stemT(900)[2] * 1.1
  return [Math.round(lo / mid * 100) / 100, Math.round(hi / mid * 100) / 100]
}
/** 꼴 바꾸기 단추 여섯: 고른 하나의 막대만 아래 한 줄에(높이가 안 바뀌게) */
const KNOBS: { id: keyof GlyphStyle; stage: 'tool' | 'form'; label: string; hint: string; tid: string; min: number; max: number; step: number; scale: number; show: (v: number) => string; tickLabels?: Readonly<Record<number, string>>; marks?: number[]; info?: string; sample?: string }[] = [
  { id: 'end', stage: 'tool', label: '맺음', hint: '맺음 · 획 끝', tid: 'end', min: 0, max: 0, step: 1, scale: 1, show: String },
  { id: 'slant', stage: 'form', label: '기울기', hint: '글자를 눕힘', tid: 'slant', min: -15, max: 15, step: 1, scale: 1, show: (v) => `${Math.round(v)}°`, info: '붓을 눕혀 쓰듯 글자 전체를 오른쪽(+) · 왼쪽(−)으로 기울여요. 줄기 두께는 그대로예요.', sample: '한' },
  { id: 'width', stage: 'form', label: '너비', hint: '너비(장평)', tid: 'width', min: 75, max: 125, step: 1, scale: 100, marks: [85, 115], show: (v) => `${Math.round(v * 100)}%`, info: '글자를 옆으로 늘이거나 줄여요(장평). 문장 보기에선 글자 폭도 같이 바뀌어요.', sample: '한' },
  { id: 'waist', stage: 'form', label: '무게 중심', hint: '무게 중심(− 아래 · + 위)', tid: 'waist', min: -60, max: 60, step: 1, scale: -1, show: (v) => `${Math.round(-v) > 0 ? '+' : ''}${Math.round(-v)}u`, info: '글자 키는 그대로 두고 허리선만 아래(−) · 위(+)로 옮겨요. 곁줄기 · 보와 닿자 밑이 같이 움직여요.', sample: '한' },
  { id: 'contrast', stage: 'tool', label: '획 대비', hint: '획 대비 · 가로 가늘게 세로 굵게', tid: 'contrast', min: 0, max: 100, step: 5, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '가로 줄기는 가늘게, 세로 줄기는 굵게 해요. 붓을 쓰는 방향과 상관없는 대비예요.', sample: '한' },
  { id: 'nib', stage: 'tool', label: '납작함', hint: '촉 납작함', tid: 'nib', min: 0, max: 80, step: 5, scale: 100, marks: [60], show: (v) => `${Math.round(v * 100)}%`, info: '촉이 납작할수록, 줄기가 가는 방향에 따라 두께 차이가 커져요. 0이면 어느 방향이든 같은 두께예요.', sample: '한' },
  { id: 'nibFollow', stage: 'tool', label: '따라 돎', hint: '촉이 획 방향을 따라 돎', tid: 'nib-follow', min: 0, max: 100, step: 5, scale: 100, marks: [20, 100], show: (v) => `${Math.round(v * 100)}%`, info: '0이면 촉을 늘 같은 각으로 쥐고, 100이면 획이 꺾이는 만큼 촉도 같이 돌아요. 납작함이 있어야 보여요.', sample: '를' },
  { id: 'serifSize', stage: 'tool', label: '세기', hint: '부리 세기', tid: 'serif-size', min: 0, max: 100, step: 5, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '얹기는 판 너비, 틀기는 솟는 높이예요.', sample: '한' },
  { id: 'serifLen', stage: 'tool', label: '길이', hint: '부리 길이', tid: 'serif-len', min: 0, max: 100, step: 5, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '얹기는 판 두께와 이음 길이, 틀기는 꺾이기 시작하는 자리예요.', sample: '한' },
  { id: 'nibAngle', stage: 'tool', label: '촉 각도', hint: '촉 각도(이 방향 줄기가 가늚)', tid: 'nib-angle', min: 0, max: 60, step: 5, scale: 1, marks: [30], show: (v) => `${Math.round(v)}°`, info: '납작한 촉을 쥔 각도예요. 이 각도로 가는 줄기는 가늘고, 직각으로 가는 줄기는 굵어요. 굽은 줄기는 굽이마다 두께가 바뀌어요.', sample: '한' },
  { id: 'corner', stage: 'tool', label: '촉 모양', hint: '촉 모양(네모 ~ 둥근)', tid: 'corner', min: 0, max: 100, step: 5, scale: 100, marks: [100, 50], tickLabels: { 0: '네모', 100: '둥근' }, show: (v) => v <= 0.02 ? '네모' : v >= 0.98 ? '둥근' : `${Math.round(v * 100)}%`, info: '0은 네모 촉(모서리 · 끝이 각짐), 100은 둥근 촉(끝 · 꺾이는 모서리가 둥긂)이에요. 모서리와 획 끝이 함께 조금씩 둥글어져요.', sample: '글' },
  { id: 'rough', stage: 'tool', label: '거칠기', hint: '거칠기', tid: 'rough', min: 0, max: 12, step: 1, scale: 1, show: (v) => `${Math.round(v)}u`, info: '테두리를 잘게 흔들어 마른 붓으로 쓴 느낌을 내요.', sample: '한' },
  { id: 'bleed', stage: 'tool', label: '번짐', hint: '잉크 번짐', tid: 'bleed', min: 0, max: 30, step: 1, scale: 1, show: (v) => `${Math.round(v)}u`, info: '잉크가 종이에 번진 듯 모서리가 뭉근해지고 조금 두꺼워져요.', sample: '한' },
  { id: 'htSize', stage: 'tool', label: '점 크기', hint: '망점 점 크기', tid: 'ht-size', min: 20, max: 200, marks: [100], step: 5, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '점 하나의 크기예요. 100이면 이웃 점과 맞닿고, 더 키우면 점끼리 겹쳐 이어져요. 가장자리 점은 저절로 작아져요.', sample: '한' },
  { id: 'htStep', stage: 'tool', label: '간격', hint: '망점 간격', tid: 'ht-step', min: 14, max: 120, step: 1, scale: 1, show: (v) => `${Math.round(v)}u`, info: '점과 점 사이 거리예요. 좁을수록 촘촘하고 획이 또렷해요.', sample: '한' },
  { id: 'htAngle', stage: 'tool', label: '각도', hint: '망점 줄 각도', tid: 'ht-angle', min: 0, max: 90, step: 1, scale: 1, marks: [0], show: (v) => `${Math.round(v)}°`, info: '점이 늘어선 줄의 각도예요. 인쇄 망점은 보통 45°예요.', sample: '한' },
  { id: 'cho', stage: 'form', label: '닿자 크기', hint: '닿자 크기', tid: 'cho', min: 80, max: 120, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '닿자를 제 가운데 기준으로 키우거나 줄여요. 자리는 그대로이고, 옮기는 건 아래 가로 · 세로 막대로 해요.', sample: '가' },
  { id: 'ju', stage: 'form', label: '홀자 크기', hint: '홀자 크기', tid: 'ju', min: 80, max: 120, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '홀자를 제 가운데 기준으로 키우거나 줄여요. 닿자 · 받침은 그대로예요.', sample: '한' },
  { id: 'jong', stage: 'form', label: '받침 크기', hint: '받침 크기', tid: 'jong', min: 80, max: 120, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '받침을 제 가운데 기준으로 키우거나 줄여요. 받침 없는 글자는 그대로예요.', sample: '한' },
  { id: 'choX', stage: 'form', label: '닿자 가로', hint: '닿자 가로 자리', tid: 'cho-x', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: '닿자를 왼쪽(−) · 오른쪽(+)으로 옮겨요.', sample: '가' },
  { id: 'juX', stage: 'form', label: '홀자 가로', hint: '홀자 가로 자리', tid: 'ju-x', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v)}u` },
  { id: 'juY', stage: 'form', label: '홀자 세로', hint: '홀자 세로 자리', tid: 'ju-y', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v)}u` },
  { id: 'juHX', stage: 'form', label: '가로 홀자 가로', hint: '가로 홀자 가로 자리', tid: 'juh-x', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v)}u` },
  { id: 'juHY', stage: 'form', label: '가로 홀자 세로', hint: '가로 홀자 세로 자리', tid: 'juh-y', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v)}u` },
  { id: 'jongX', stage: 'form', label: '받침 가로', hint: '받침 가로 자리', tid: 'jong-x', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v)}u` },
  { id: 'jongY', stage: 'form', label: '받침 세로', hint: '받침 세로 자리', tid: 'jong-y', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v)}u` },
  { id: 'choY', stage: 'form', label: '닿자 세로', hint: '닿자 세로 자리', tid: 'cho-y', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: '닿자를 위(−) · 아래(+)로 옮겨요.', sample: '가' },
  { id: 'beam', stage: 'form', label: '보 높이', hint: '보 높이 · ㅏ ㅐ 가운데 가로(− 위 · + 아래)', tid: 'beam', min: -360, max: 440, step: 5, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: 'ㅏ ㅐ ㅓ처럼 기둥에 붙은 곁줄기 높이를 위(−) · 아래(+)로 옮겨요.', sample: '개' },
  { id: 'pillar', stage: 'form', label: '두 기둥 대비', hint: '두 기둥 높이 대비', tid: 'pillar', min: 0, max: 35, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: 'ㅐ ㅔ처럼 기둥이 둘인 홀자에서 두 기둥의 높이 차이를 키워요(왼 기둥이 짧아져요). 어디에 맞출지는 「기둥 맞춤」에서요.', sample: '개' },
  { id: 'pillarAlign', stage: 'form', label: '기둥 맞춤', hint: '짧은 기둥 맞춤', tid: 'pillar-align', min: -100, max: 100, step: 5, scale: 100, marks: [-100, 100], show: (v) => v <= -0.96 ? '위' : v >= 0.96 ? '아래' : Math.abs(v) < 0.04 ? '가운데' : `${Math.round(v * 100)}`, info: '짧아진 왼 기둥을 위(−100) · 가운데(0) · 아래(100) 중 어디에 맞출지예요. 두 기둥 대비가 0이면 바뀌지 않아요.', sample: '개' },
  { id: 'double', stage: 'form', label: '쌍닿자', hint: '쌍닿자 크기 · ㄲ ㄸ ㅃ ㅆ ㅉ(+ 앞이 큼 · − 뒤가 큼)', tid: 'double', min: -30, max: 30, step: 1, scale: 100, show: (v) => `${Math.round(v * 100) > 0 ? '+' : ''}${Math.round(v * 100)}%`, info: 'ㄲ ㄸ ㅃ ㅆ ㅉ에서 앞(+) · 뒤(−) 닿자 크기 몫을 바꿔요. 묶음 전체 자리는 그대로예요.', sample: '깨' },
]
/**
 * 아래 판 새 구조(하니무스 12-15 「새 구조들 다 반영해 보자」, 그림 board/beaver/img/줄기시험판-새구조-바둑판.png):
 * 왼쪽 휠 = 큰 분류 둘(형태 · 도구)만, 오른쪽 = 그 분류의 아이콘 바둑판. 칸을 누르면 왼쪽이 그 분류 항목 목록(아이콘 + 이름)으로,
 * 오른쪽이 그 항목 막대 판으로 바뀐다. 왼쪽 맨 위 「‹ 형태 · 도구」로 돌아감.
 */
type Group = 'form' | 'tool' | 'finish' | 'type'
const GROUPS: Group[] = ['form', 'tool', 'finish', 'type']
// 형태 = 뼈대(큰 것 → 작은 것) · 도구 = 무엇으로 긋나 · 마무리 = 다 그린 뒤 얹는 것(그리는 순서) · 조판 = 글줄
const GROUP_NAME: Record<Group, string> = { form: '형태', tool: '도구', finish: '마무리', type: '조판' }
const GROUP_ICON: Record<Group, ReactNode> = { form: <Shapes aria-hidden="true" />, tool: <PenTool aria-hidden="true" />, finish: <Sparkles aria-hidden="true" />, type: <AlignHorizontalSpaceAround aria-hidden="true" /> }
type Item = 'whole' | 'split' | 'cho' | 'ju' | 'vowel' | 'jong' | 'stem' | 'nib' | 'weight' | 'brush' | 'serif' | 'gap' | 'texture' | 'filter' | 'grid' | 'track' | 'lead'
/** 판 하나가 쥔 값(처음 값인지 · 처음으로 돌리기에 씀). 손잡이는 한 판에만 둔다 */
const ITEMS: { id: Item; keys?: (keyof GlyphStyle)[] }[] = [
  { id: 'whole', keys: ['width', 'slant', 'waist'] },
  { id: 'split', keys: ['splitX', 'splitY'] },
  { id: 'cho', keys: ['choX', 'choY', 'cho', 'double'] },
  { id: 'ju', keys: ['juX', 'juY', 'juHX', 'juHY', 'ju'] },
  { id: 'vowel', keys: ['beam', 'beam2', 'beamGap', 'pillar', 'pillarAlign'] },
  { id: 'jong', keys: ['jongX', 'jongY', 'jong'] },
  { id: 'stem' },
  { id: 'nib', keys: ['end', 'corner', 'nib', 'nibAngle', 'nibFollow'] },
  { id: 'weight', keys: ['contrast', 'press', 'pressV', 'pressO'] },
  { id: 'brush' },
  { id: 'serif', keys: ['serifHead', 'serifTail', 'serifSize', 'serifLen'] },
  { id: 'gap' },
  { id: 'texture', keys: ['rough', 'bleed'] },
  { id: 'filter', keys: ['ht', 'htSize', 'htStep', 'htAngle'] },
  { id: 'grid' },
  { id: 'track' },
  { id: 'lead' },
]
type PressKind = 'press' | 'pressV' | 'pressO'
const PRESS_KINDS: { id: PressKind; label: string }[] = [{ id: 'press', label: '가로' }, { id: 'pressV', label: '세로' }, { id: 'pressO', label: '동그라미' }]
/**
 * 무리 = 왼쪽 휠 한 칸 = 오른쪽 판 한 화면(하니무스 12-16 묶음 트리, board/lab/줄기시험판-묶음-트리.md).
 * 늘 「큰 분류 › 무리 › 손잡이」 세 칸이고 더 깊어지지 않는다. 판 하나는 막대 4개까지, 또는 패드 1 + 막대 1.
 * 새 손잡이는 맞는 무리에 넣고, 한 화면을 넘으면 무리를 하나 더 만든다(판 안에 쌓아 굴리지 않는다).
 */
type Mid = { id: string; group: Group; label: string; items: Item[] }
const MIDS: Mid[] = [
  { id: 'whole', group: 'form', label: '전체', items: ['whole'] },
  { id: 'split', group: 'form', label: '짜임', items: ['split'] },
  { id: 'cho', group: 'form', label: '닿자', items: ['cho'] },
  { id: 'ju', group: 'form', label: '홀자', items: ['ju', 'vowel'] },
  { id: 'jong', group: 'form', label: '받침', items: ['jong'] },
  { id: 'stem', group: 'form', label: '줄기', items: ['stem'] },
  { id: 'nib', group: 'tool', label: '촉', items: ['nib'] },
  { id: 'weight', group: 'tool', label: '굵기 변화', items: ['weight'] },
  { id: 'brush', group: 'tool', label: '휨', items: ['brush'] },
  { id: 'serif', group: 'tool', label: '부리', items: ['serif'] },
  { id: 'gap', group: 'finish', label: '틈', items: ['gap'] },
  { id: 'texture', group: 'finish', label: '질감', items: ['texture'] },
  { id: 'filter', group: 'finish', label: '필터', items: ['filter'] },
  { id: 'grid', group: 'finish', label: '그리드', items: ['grid'] },
  { id: 'typeset', group: 'type', label: '조판', items: ['track', 'lead'] },
]
type PosKind = 'cho' | 'ju' | 'juH' | 'jong'
const POS_KINDS: { id: PosKind; label: string; short: string }[] = [{ id: 'cho', label: '닿자', short: '닿자' }, { id: 'ju', label: '세로 홀자', short: '기둥' }, { id: 'juH', label: '가로 홀자', short: '보' }, { id: 'jong', label: '받침', short: '받침' }]
const SERIF_MODES: { id: SerifMode; label: string }[] = [{ id: 'none', label: '끔' }, { id: 'add', label: '얹기' }, { id: 'twist', label: '틀기' }]
/** 막대가 아닌 칸 설명(글자 그림 없이 한 줄) */
const NOTE_INFO: Record<string, { label: string; info: string }> = {
  track: { label: '자간', info: '글자 사이를 넓히거나(+) 좁혀요(−). 너비를 바꾸면 글자 폭은 저절로 따라가요.' },
  lead: { label: '줄 높이', info: '줄과 줄 사이 높이예요. 글자 크기의 몇 배인지로 보여요.' },
}


/** 판에서 글자 하나 고치기: 줄기를 눌러 고르고 끌어 옮긴다, 두께는 막대. 휨 · 규칙은 고친 뼈대 위에 다시 건다 */
function GlyphEditor({ char, base, made, cuts, gap, look, edits, setEdit, sel, setSel, strip }: {
  char: string; base: Stem[]; made: Stem[]; cuts?: Cut[]; gap: number; look: Look
  edits: StemEdits; setEdit: (n: number, edit: StemEdit) => void; sel: number | null; setSel: (n: number | null) => void; strip?: ReactNode
}) {
  const drag = useRef<{ n: number; x: number; y: number; dx: number; dy: number; k: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const ink = useMemo(() => inkOf(made, cuts, gap, look, base), [made, cuts, gap, look, base])
  const d = useMemo(() => inkD(ink), [ink])
  // 끄는 동안은 칸을 그대로(손가락 아래 좌표가 밀리지 않게), 놓으면 넘친 만큼 넓힘
  const [dragging, setDragging] = useState(false)
  const fit = useMemo(() => fitBox(ink), [ink])
  const box = useRef(fit)
  if (!dragging) box.current = fit
  const at = (event: ReactPointerEvent): [number, number] => {
    const m = svg.current?.getScreenCTM()
    if (!m) return [0, 0]
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m.inverse())
    return [p.x / VIEW, p.y / VIEW]
  }
  const start = (n: number) => (event: ReactPointerEvent<SVGPathElement>) => {
    event.stopPropagation()
    svg.current?.setPointerCapture(event.pointerId)
    setSel(n)
    const [x, y] = at(event)
    const e = edits[n] ?? { dx: 0, dy: 0, k: 1 }
    drag.current = { n, x, y, ...e }
    setDragging(true)
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const g = drag.current
    if (!g) return
    const [x, y] = at(event)
    setEdit(g.n, { dx: g.dx + x - g.x, dy: g.dy + y - g.y, k: g.k })
  }
  const end = () => { drag.current = null; setDragging(false) }
  const selStem = sel != null ? made.find((s) => s.n === sel) : undefined
  const line = (s: Stem) => s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * VIEW).toFixed(1)} ${(y * VIEW).toFixed(1)}`).join('') + (s.closed ? 'Z' : '')
  return <section className={styles.editor} aria-label={`「${char}」 고치기`} data-testid="stem-editor">
    <div className={styles.editorHead}><strong>「{char}」</strong></div>
    <svg ref={svg} viewBox={box.current} className={styles.editorPad} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerDown={() => setSel(null)}>
      <path d={d} fill={EDIT_COLOR.foreground} fillRule="evenodd" opacity={0.85} />
      {selStem && <path d={line(selStem)} fill="none" stroke={EDIT_COLOR.editSelect} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />}
      {base.map((s) => <path key={s.n} d={line(made.find((m) => m.n === s.n) ?? s)} fill="none" stroke="transparent" strokeWidth={70} strokeLinecap="round" onPointerDown={start(s.n)} data-testid={`stem-edit-${s.n}`} style={{ cursor: 'grab' }} />)}
    </svg>
    {strip}
  </section>
}

function Board({ bends, raws, setRaws, stems }: { bends: DrawnBends; raws: Raws; setRaws: (update: (all: Raws) => Raws) => void; stems: Partial<Record<StemKind, DrawnStem>> }) {
  // 큰 분류 = 형태 · 도구(위 탭 말고 왼쪽 분류 줄 맨 위에서, 하니무스 12-15)
  const [drawOpen, setDrawOpen] = useState(false)
  const [typing, setTyping] = useState(false)
  const typingOff = useRef(0)
  /** 입력 중 커서 자리(글자 번호). 글자를 누르면 그 앞 · 뒤로 옮김 */
  const [caret, setCaret] = useState(9999)
  const caretTo = useRef<(x: number, y: number) => void>(() => {})
  const [lineW, setLineW] = useState(0)
  const previewRef = useRef<HTMLDivElement>(null)
  const [lineMaxH, setLineMaxH] = useState(0)
  /** 키패드는 완료(엔터) · 「다 됐어요」 단추로만 닫음. 다른 곳을 눌러 포커스가 빠지면 되돌림 */
  const wantClose = useRef(false)
  const lineRef = useCallback((el: HTMLDivElement | null) => {
    if (el) { const box = el.parentElement ?? el, ro = new ResizeObserver(() => { setLineW(el.clientWidth); setLineMaxH(box.clientHeight - 16) }); ro.observe(el); ro.observe(box) }
    // 입력 중 글자를 눌러도 키패드가 안 닫히게 touchend를 막고 직접 커서를 옮김(아이폰)
    el?.addEventListener('touchend', (event) => { if (el.dataset.typing === undefined) return; event.preventDefault(); const t = event.changedTouches[0]; if (t) caretTo.current(t.clientX, t.clientY) }, { passive: false })
  }, [])
  // 입력 중 주사위: 눌러도 키패드가 안 닫히게(하니무스 12-16, 아이폰). 아이폰은 touchend 기본 동작을 막아야 포커스가 안 옮겨 가고, 혹시 풀려도 입력 칸을 다시 잡음
  const lineInputRef = useRef<HTMLTextAreaElement>(null)
  const rollRef = useRef(() => {})
  const rollText = () => rollRef.current()
  const diceRef = useCallback((el: HTMLButtonElement | null) => {
    if (!el) return
    el.addEventListener('touchend', (event) => { event.preventDefault(); rollRef.current() }, { passive: false })
  }, [])
  // 바탕 점 격자: 0 = 없음, 아니면 점 사이 u
  const [dots, setDots] = useState(0)
  const [dotStep, setDotStep] = useState(50)
  // 그리드 입히기(하니무스 12-15): 그려진 글자를 뒤 격자 칸에 입혀 네모(픽셀) · 동그라미 꼴로. 세기 0 원래 ~ 1 격자 꼴
  const [gridKind, setGridKind] = useState<GridKind>('square')
  const [snap, setSnap] = useState(1)
  const gridLook = useMemo(() => ({ kind: gridKind, k: snap }), [gridKind, snap])
  const [vowelTwo, setVowelTwo] = useState(false)
  const [text, setText] = useState(SAMPLE)
  const [weight, setWeight] = useState<Weight>(400)
  const mine = Object.keys(bends).length > 0
  // 처음은 곧은 기본 붓(하니무스 12-15 「기본은 내 획 말고 곧은 획」)
  const [source, setSource] = useState<Source>('preset')
  const thick = 100
  // 틈 = 이 굵기 가장 얇은 줄기 두께에 대한 몫(하니무스 12-15 「가장 얇은 획 기준」)(하니무스 12-15 「두께 기준으로」: 900에서 틈이 너무 커져 다른 줄기를 없애지 않게). 처음 30% · 범위 0~60% [임시]
  const [gapPct, setGapPct] = useState(GAP_PCT0)
  const gapU = (gapPct / 100) * stemT(weight)[1] * (thick / 100)
  const mode: TouchMode = 'keep'
  /** 자소 사이 틈 방식(맨 마지막 후보정): 끔 · 흰 선 · 최소 틈 */
  const [space, setSpace] = useState<GapMode>('on') // 틈은 켠 게 처음(하니무스 12-15)
  const [avg, setAvg] = useState<Map<string, Stem[]> | null>(null)
  useEffect(() => {
    let live = true
    setAvg(null)
    void loadAvg(weight).then((map) => { if (live) setAvg(map) })
    return () => { live = false }
  }, [weight])
  const [seed, setSeed] = useState(0)
  // 붓 스펙트럼 0 곧게 · 1 살짝 휨 · 2 물결 · 3 흔들림(사이 값은 섞음), 주사위 = seed+1(같은 자리 다른 파장 · 세기)
  const [spec, setSpec] = useState(0)
  const lastNib = 0.6
  // 압력 점토 판 영향 범위(반폭, 획 길이 몫)
  const [pressKind, setPressKind] = useState<PressKind>('press')
  // 압력 동그라미(줄기 셋마다) → st.press* 표본. 굵기가 바뀌면 그 굵기 한도로 다시 맞춤
  const [pressPts, setPressPtsAll] = useState<Record<PressKind, PressPt[]>>({ press: FLAT_PTS, pressV: FLAT_PTS, pressO: FLAT_PTS })
  const [pLo, pHi] = pressBounds(weight)
  const pressOf = (all: Record<PressKind, PressPt[]>) => ({ press: ptsToPress(all.press, pLo, pHi), pressV: ptsToPress(all.pressV, pLo, pHi), pressO: ptsToPress(all.pressO, pLo, pHi) })
  const setPressPts = (all: Record<PressKind, PressPt[]>, base: GlyphStyle = st) => { setPressPtsAll(all); setSt({ ...base, ...pressOf(all) }) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setSt((cur) => ({ ...cur, ...pressOf(pressPts) })) }, [weight])
  // 막대를 끄는 동안엔 꼴만 바꾸고 칸 테두리 · 글자 폭 · 줄바꿈은 손을 뗀 뒤에(하니무스 12-15 「줄바꿈 바뀌니 정신없다」)
  const [busy, setBusy] = useState(false)
  /** 둘째 줄 바뀜 점: 막대에서 손을 뗀 뒤에만 다시 셈(끄는 동안 깜박이지 않게) */
  const changedMids = useRef<Record<string, boolean>>({})
  // 「내 획」 세기: 0 곧게 ~ 1 그은 그대로
  const [mineK, setMineK] = useState(1)
  const used = useMemo(() => source === 'mine' ? strengthBends(bends, mineK) : spectrumBends(spec, seed), [source, spec, seed, bends, mineK])
  const [st, setSt] = useState<GlyphStyle>(PLAIN_STYLE)
  const look = useMemo<Look>(() => lookOf(st, space), [st, space])
  const [view, setView] = useState<'cells' | 'line'>('line')
  // 조판: 자간(u, 너비를 바꾸면 글자 폭은 저절로 따라감 = 너비 × 1000u + 자간) · 줄 높이(em 몫)
  const [track, setTrack] = useState(0)
  const [lead, setLead] = useState(1.3)
  const [edits, setEditsAll] = useState<Record<string, StemEdits>>({})
  const [open, setOpen] = useState<string | null>(null)
  // 닿자 줄기 고침이 먹는 범위(12-15 안: 처음 = 닿자 가족) [임시]
  const [scope, setScope] = useState<Scope>('family')
  /** 글자에 실제로 걸리는 고침 = 다른 글자에서 범위로 건너온 것 + 제 것(제 것이 이김) */
  const effOf = useMemo(() => {
    const sources = Object.keys(edits).filter((c) => Object.keys(edits[c]).length > 0)
    const memo = new Map<string, StemEdits>()
    return (char: string): StemEdits => {
      const hit = memo.get(char)
      if (hit) return hit
      const raw = avg?.get(char)
      let out: StemEdits = {}
      if (raw) for (const src of sources) {
        const srcRaw = avg?.get(src)
        if (src !== char && srcRaw) out = { ...out, ...spreadEdits(src, srcRaw, edits[src], char, raw, scope) }
      }
      out = { ...out, ...(edits[char] ?? {}) }
      memo.set(char, out)
      return out
    }
  }, [avg, edits, scope])
  // 랜덤: 무리마다 「바꿀까」를 먼저 정하고, 바꾸면 끝 쪽으로 크게(가운데 값은 원래 꼴과 거의 같아 보여서)
  const [randHist, setRandHist] = useState<string[]>([])
  const randomBack = () => {
    const last = randHist[randHist.length - 1]
    if (!last) return
    setRandHist(randHist.slice(0, -1))
    loadSnapshot(last)
  }
  const [randKind, setRandKind] = useState<'mix' | 'gothic' | 'char'>('mix')
  const [randMenu, setRandMenu] = useState(false)
  const [fontPane, setFontPane] = useState(false)
  const randHold = useRef({ t: 0, long: false })
  const randomAll = (kind: 'gothic' | 'char') => {
    // 뒤로 단추용: 바꾸기 전 값을 쌓아 둠(하니무스 12-15 「이전 글자 다시 보여주게 뒤로」)
    setRandHist((h) => [...h.slice(-49), snapshot()])
    const g = kind === 'gothic'
    const r = Math.random
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
    const base = PLAIN_STYLE as unknown as Record<string, number>
    const next: GlyphStyle = g ? { ...PLAIN_STYLE } : { ...PLAIN_STYLE, press: st.press, pressV: st.pressV, pressO: st.pressO }
    const n = next as unknown as Record<string, number>
    // 원래 값에서 한쪽 끝을 향해, 거리의 50~100%
    // 고딕은 자소 크기 · 나눔 · 자리를 원래 근처(끝까지 거리의 0~25%)에서만(하니무스 12-15 「고딕은 자소 비율이 안정적으로」)
    // 고딕은 보 높이도 가운데 근처에서만(하니무스 12-16 「보 위치가 너무 다이나믹하지 않게, 중간값 정도에서」)
    const JAMO = ['beam', 'cho', 'ju', 'jong', 'double', 'waist', 'choX', 'choY', 'juX', 'juY', 'juHX', 'juHY', 'jongX', 'jongY']
    const far = (id: string) => {
      const k = KNOBS.find((x) => x.id === id)
      if (!k || k.max <= k.min) return
      const d = base[id] * k.scale, lo = k.min - d, hi = k.max - d
      const side = hi <= 0 ? lo : lo >= 0 ? hi : r() < 0.5 ? lo : hi
      const f = g && JAMO.includes(id) ? r() * 0.25 : 0.5 + r() * 0.5
      const q = Math.round((d + side * f) / k.step) * k.step
      n[id] = q / k.scale
    }
    const some = (p: number, ids: string[]) => { if (r() < p) ids.forEach(far) }
    const fp = g ? 1 : 0.5 // 개성은 형태를 덜
    // 효과 큰 무리: 자주 · 크게
    some(0.7 * fp, ['width']); if (r() < 0.2) n.slant = Math.round((r() < 0.5 ? -1 : 1) * (2 + r() * 4)) // 기울기는 가끔 · 작게(하니무스 12-15)
    const sp = () => Math.round((r() < 0.5 ? -1 : 1) * (g ? r() * 0.25 : 0.5 + r() * 0.5) * 100) / 100
    if (r() < 0.6) next.splitX = sp()
    if (r() < 0.6) next.splitY = sp()
    // 고딕: 네모 펜 · 대비 조금만. 개성: 펜을 크게
    if (g) { if (r() < 0.4) n.contrast = Math.round(r() * 25) / 100 }
    else { some(0.85, ['contrast']); some(0.7, ['nib', 'nibAngle']); some(0.5, ['nibFollow']); some(0.6, ['corner']) }
    some(0.5 * fp, ['beam']); some(0.4 * fp, ['pillar', 'pillarAlign']); some(0.4 * fp, ['waist'])
    // 자잘한 무리: 가끔
    some(0.3 * fp, ['cho']); some(0.3 * fp, ['ju']); some(0.3 * fp, ['jong']); some(0.3 * fp, ['double'])
    some(0.25 * fp, ['choX', 'choY']); some(0.2 * fp, ['juX', 'juY']); some(0.2 * fp, ['juHX', 'juHY']); some(0.2 * fp, ['jongX', 'jongY'])
    next.beam2 = next.beam
    next.beamGap = r() < 0.4 ? Math.round((r() * 2 - 1) * (g ? 40 : 150)) : 0
    if (!g && r() < 0.7) {
      next.serifHead = pick(['add', 'twist'] as const); next.serifTail = pick(['none', 'add', 'twist'] as const)
      far('serifSize'); far('serifLen')
    }
    // 질감은 효과라 가끔 · 약하게
    for (const id of ['rough', 'bleed']) {
      const k = KNOBS.find((x) => x.id === id)
      if (k && !g && r() < 0.5) n[id] = Math.round(r() * 0.7 * k.max / k.step) * k.step / k.scale
    }
    // 망점은 개성에서만 가끔(하니무스 12-15 통화)
    if (!g && r() < 0.15) {
      next.ht = 1
      next.htSize = Math.round((0.5 + r() * 0.5) * 20) / 20; next.htStep = Math.round(20 + r() * 30); next.htAngle = pick([0, 15, 30, 45, 45, 60, 75])
    }
    setSt(next)
    setWeight(pick(WEIGHTS))
    setSource('preset'); setSpec(g || r() < 0.25 ? 0 : Math.round((0.4 + r() * 0.6) * SPECTRUM_MAX * 100) / 100); setSeed(Math.floor(r() * 1000))
    setTrack(!g && r() < 0.6 ? 0 : Math.round(-100 + r() * 300)); setLead(!g && r() < 0.6 ? 1.3 : Math.round(100 + r() * 100) / 100)
  }
  // 실험실 「값 복사」(하니무스 12-15): 문장 + 굵기 + 모든 값을 한 덩어리 글로. 채팅에 붙이면 그대로 다시 그려 볼 수 있게.
  // 거꾸로 글자 넣기 칸에 이 글을 붙여 넣으면 값을 불러옴. 직접 그은 획은 담지 않음
  const [copied, setCopied] = useState(false)
  const snapshot = () => JSON.stringify({ stemLab: 1, text, weight, st: { ...st, press: undefined, pressV: undefined, pressO: undefined }, pressPts, source, spec, seed, mineK, gapPct, space, gridKind, snap, track, lead, edits, vowelTwo })
  const copyAll = () => {
    const t = snapshot()
    const done = () => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }
    const fallback = () => {
      const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select()
      try { document.execCommand('copy') } finally { a.remove() }
      done()
    }
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(done, fallback)
    else fallback()
  }
  // 폰트 파일 받기(하니무스 12-16 「아티팩트에서도 다운받을 수 있게」): 지금 보이는 모양 그대로 뼈대 있는 글자를 OTF · TTF로.
  // 그리기는 화면과 같은 길(휨 · 줄기 고치기 · 압력 포함), 그리드 점은 화면 보기라 안 들어감
  // 아이콘 줄이 미리보기 키에 다 안 들어가면 두 줄로(글자 칸도 그만큼 비움)
  const railRef = useRef<HTMLDivElement>(null)
  const midRailRef = useRef<HTMLDivElement>(null)
  const [railCols, setRailCols] = useState(1)
  useEffect(() => {
    const el = railRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const n = el.querySelectorAll('button').length
      setRailCols(Math.min(3, Math.max(1, Math.ceil((n * 40 - 4) / Math.max(40, el.clientHeight)))))
    })
    ro.observe(el)
    return () => ro.disconnect()
  })
  const [font, setFont] = useState<FontJob | null>(null)
  // 만드는 중 창을 닫으면 「취소할까요?」(하니무스 12-16), 예면 멈추고 닫음
  const fontAbort = useRef<AbortController | null>(null)
  const [askCancel, setAskCancel] = useState(false)
  // 파일 이름: 기본값을 채워 두고 바꿀 수 있게(하니무스 12-16). 확장자는 받을 때 붙임
  const [fontFile, setFontFile] = useState('')
  const fileBase = () => {
    const clean = fontFile.replace(/\.(otf|ttf|mobileconfig)$/i, '').replace(/[\\/:*?"<>|]/g, '').trim()
    return clean || (font && font.phase !== 'make' ? `Julgi-${font.key}-${weight}` : 'Julgi')
  }
  const closeFont = () => { fontAbort.current?.abort(); fontAbort.current = null; setAskCancel(false); setFont(null) }
  // 받기 판에서 미리 고르는 형식(하니무스 12-16 「받기 누르면 파일 이름 · 형식 설정부터」). 이름을 직접 안 고쳤으면 만들 때마다 새 기본 이름
  const [fontKind, setFontKind] = useState<'otf' | 'ttf' | 'ios'>('otf')
  const fontNameTyped = useRef(false)
  const makeFont = async () => {
    if (!avg || font?.phase === 'make') return
    const key = (() => { let h = 0; for (const c of snapshot()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36).slice(-4).toUpperCase() })()
    const ctrl = new AbortController(); fontAbort.current = ctrl
    setAskCancel(false)
    setFont({ phase: 'make', done: 0, total: 0, key })
    try {
      // 통과한 글자 전부(G2, p28 9,792자): 받을 때만 그 굵기 자료를 불러옴(화면은 906자). 통과 못 한 글자는 뺌
      const [{ exportStemFont }, full] = await Promise.all([import('../stemExport/exportFont'), loadFull(weight)])
      if (ctrl.signal.aborted) return
      const settings = { weight, st, spec, seed, gapPct, space, track }
      const r = await exportStemFont(full.stems, settings, {
        familyName: `줄기체 ${key}`, asciiFamilyName: `Julgi ${key}`, ttf: true,
        inkFor: (char, raw) => { const base = applyEdits(raw, effOf(char)); const m = makeGlyph(base, used, thick / 100, gap, mode, st); return inkOf(m.stems, m.cuts, gap, look, base) },
        onProgress: (done, total) => setFont((f) => f && f.phase === 'make' && f.key === key ? { ...f, done, total } : f),
        signal: ctrl.signal,
      })
      if (ctrl.signal.aborted) return
      if (!r.otf.bytes) throw new Error(r.otf.error ?? '폰트를 만들지 못했어요.')
      fontAbort.current = null; setAskCancel(false)
      const name = fontNameTyped.current && fontFile.trim() ? fontFile : `Julgi-${key}-${weight}`
      setFontFile(name)
      const rough = full.fail.filter((c) => !full.stems.has(c)).length
      const ready = { phase: 'ready' as const, key, made: r.made, failed: r.failed.length, rough, otf: r.otf.bytes, ttf: r.ttf }
      setFont(ready)
      // 고른 형식으로 바로 받기(막히면 창의 단추로 다시 받을 수 있음). 아이폰 설치는 창에서 직접 누름
      if (fontKind !== 'ios') void saveFont(fontKind, ready, name)
    } catch (error) {
      if (ctrl.signal.aborted) return
      fontAbort.current = null; setAskCancel(false)
      setFont({ phase: 'error', key, message: error instanceof Error ? error.message : String(error) })
    }
  }
  const [fontNote, setFontNote] = useState('')
  // 아이폰 · 아이패드: 설정 프로파일(.mobileconfig)로 싸서 사파리가 열게 함(앱 없이 설치). 아티팩트는 이 파일 종류를 못 내려받아 웹에서만
  const inArtifact = typeof window !== 'undefined' && !!(window as unknown as { claude?: unknown }).claude
  const installOnIos = async () => {
    if (font?.phase !== 'ready') return
    const { fontProfile } = await import('../stemExport/mobileconfig')
    const xml = fontProfile({ displayName: `줄기체 ${font.key} ${weight}`, fileName: `${fileBase()}.otf`, bytes: font.otf, key: `${font.key}-${weight}` })
    const url = URL.createObjectURL(new Blob([xml], { type: 'application/x-apple-aspen-config' }))
    const a = document.createElement('a'); a.href = url; a.download = `${fileBase()}.mobileconfig`; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    setFontNote('「허용」을 누른 뒤 설정 앱 › 「프로파일 다운로드됨」에서 설치해 주세요.')
  }
  const saveFont = async (kind: 'otf' | 'ttf', job: FontJob | null = font, name?: string) => {
    if (job?.phase !== 'ready') return
    const bytes = kind === 'otf' ? job.otf : job.ttf
    if (!bytes) return
    const filename = `${name ? name.replace(/\.(otf|ttf|mobileconfig)$/i, '').replace(/[\\/:*?"<>|]/g, '').trim() || 'Julgi' : fileBase()}.${kind}`
    setFontNote('')
    const claude = (window as unknown as { claude?: { use(name: string): Promise<unknown> } }).claude
    const downloads = claude ? await claude.use('downloads').catch(() => null) as { save(r: { filename: string; data: Blob }): Promise<unknown> } | null : null
    const blob = new Blob([bytes], { type: kind === 'otf' ? 'font/otf' : 'font/ttf' })
    if (downloads) {
      try { await downloads.save({ filename, data: blob }); setFontNote(`${filename} 받았어요.`) }
      catch (error) { const code = (error as { code?: string }).code; setFontNote(code === 'declined' ? '받기를 취소했어요.' : `받지 못했어요(${code ?? '알 수 없음'}).`) }
      return
    }
    if (claude) { setFontNote('여기선 파일을 받을 수 없어요. claude.ai에서 열어 주세요.'); return }
    // 개발 서버(아티팩트 밖): 브라우저 다운로드
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setFontNote(`${filename} 받았어요.`)
  }
  const loadSnapshot = (raw: string) => {
    try {
      const v = JSON.parse(raw) as Record<string, unknown>
      if (v.stemLab !== 1) return false
      if (typeof v.text === 'string') setText(v.text)
      if (WEIGHTS.includes(v.weight as Weight)) setWeight(v.weight as Weight)
      const pp = (v.pressPts ?? pressPts) as Record<PressKind, PressPt[]>
      setPressPtsAll(pp)
      setSt({ ...PLAIN_STYLE, ...(v.st as Partial<GlyphStyle>), ...pressOf(pp) })
      if (v.source === 'preset' || v.source === 'mine') setSource(v.source)
      if (typeof v.spec === 'number') setSpec(v.spec)
      if (typeof v.seed === 'number') setSeed(v.seed)
      if (typeof v.mineK === 'number') setMineK(v.mineK)
      if (typeof v.gapPct === 'number') setGapPct(v.gapPct)
      if (v.space) setSpace(v.space as GapMode)
      if (v.gridKind) setGridKind(v.gridKind as GridKind)
      if (typeof v.snap === 'number') setSnap(v.snap)
      if (typeof v.track === 'number') setTrack(v.track)
      if (typeof v.lead === 'number') setLead(v.lead)
      if (v.edits) setEditsAll(v.edits as Record<string, StemEdits>)
      if (typeof v.vowelTwo === 'boolean') setVowelTwo(v.vowelTwo)
      return true
    } catch { return false }
  }
  // 글자는 한꺼번에 다시 그리지 않고 프레임마다 조금씩(약 8ms) 돌아가며 그림(하니무스 12-16 「막대 끌 때 반응이 느리다」).
  // 스무 자를 한 번에 그리면 85~350ms 동안 화면이 멈춰 막대 손잡이가 손을 못 따라옴. 값이 또 바뀌면 그리던 자리에서 새 값으로 이어 감
  const job = useMemo(() => ({ avg, used, thick, gapU, mode, effOf, st, look }), [avg, used, thick, gapU, mode, effOf, st, look])
  const chars = useMemo(() => [...new Set([...text].filter((c) => c.trim()))], [text])
  type Drawn = { base: Stem[]; made: { stems: Stem[]; cuts: Cut[] }; ink: MultiPolygon }
  const work = useRef({ job, chars, first: open, done: new Map<string, { job: object; r: Drawn | null }>(), at: 0, raf: 0 })
  const [drawn, setDrawn] = useState<Map<string, Drawn>>(() => new Map())
  useEffect(() => {
    const w = work.current
    w.job = job; w.chars = chars; w.first = open
    if (w.raf) return
    w.at = Math.max(0, open ? chars.indexOf(open) : 0)
    const step = () => {
      w.raf = 0
      const { job: j, chars: cs } = w
      if (!j.avg || !cs.length) return
      const t0 = performance.now()
      let changed = false, left = false
      for (let n = 0; n < cs.length; n++) {
        const at = (w.at + n) % cs.length, c = cs[at]
        if (w.done.get(c)?.job === j) continue
        if (changed && performance.now() - t0 > 8) { left = true; w.at = at; break }
        const raw = j.avg.get(c)
        const base = raw && applyEdits(raw, j.effOf(c))
        const made = base && makeGlyph(base, j.used, j.thick / 100, j.gapU / 1000, j.mode, j.st)
        w.done.set(c, { job: j, r: base && made ? { base, made, ink: inkOf(made.stems, made.cuts, j.gapU / 1000, j.look, base) } : null })
        changed = true
      }
      if (changed) {
        if (w.done.size > 300) for (const k of [...w.done.keys()]) if (!cs.includes(k)) w.done.delete(k)
        const m = new Map<string, Drawn>()
        for (const [k, v] of w.done) if (v.r) m.set(k, v.r)
        setDrawn(m)
      }
      if (left) w.raf = requestAnimationFrame(step)
    }
    step()
  }, [job, chars, open])
  useEffect(() => { const w = work.current; return () => { cancelAnimationFrame(w.raf); w.raf = 0 } }, [])
  rollRef.current = () => { window.clearTimeout(typingOff.current); setCaret(9999); setText(rollSentence(avg ? (c) => avg.has(c) : undefined)); const el = lineInputRef.current; if (el && document.activeElement !== el) el.focus({ preventScroll: true }) }
  const glyphs = useMemo(() => [...text].map((char) => {
    if (!char.trim()) return { char, space: true as const }
    const d = drawn.get(char)
    return { char, base: d?.base, made: d?.made }
  }), [text, drawn])
  const cells = glyphs.filter((g) => !('space' in g)) as { char: string; base?: Stem[]; made?: { stems: Stem[]; cuts: Cut[] } }[]
  const opened = open ? cells.find((g) => g.char === open) : undefined
  const missing = avg ? cells.filter((g) => !avg.get(g.char)).length : 0
  const gap = gapU / 1000
  const inkOfGlyph = useMemo(() => { const m = new Map<string, MultiPolygon>(); for (const [k, v] of drawn) m.set(k, v.ink); return m }, [drawn])
  // 전시용 개성체(하니무스 12-15): ☆ = 지금 값 저장(이름 자동, 전시 창에서 고침), 전시 창 = 저장한 것 모아 보기 · 누르면 불러옴
  const gallery = useMemo(() => openGallery(), [])
  const [saved, setSaved] = useState<Saved[]>([])
  useEffect(() => gallery.watch(setSaved), [gallery])
  const [shelf, setShelf] = useState(false)
  const [starred, setStarred] = useState<Mark | null>(null)
  const [shelfMark, setShelfMark] = useState<Mark>('pretty')
  const saveNow = (mark: Mark) => {
    const inks = cells.slice(0, 6).map((c) => inkOfGlyph.get(c.char)).filter((x): x is MultiPolygon => !!x)
    if (!inks.length) return
    const round = (ink: MultiPolygon) => inkD(ink).replace(/(\d+)\.\d/g, '$1')
    const item: Saved = { id: Date.now().toString(36), name: `${mark === 'ugly' ? '구림' : '개성체'} ${saved.filter((x) => x.mark === mark).length + 1}`, mark, at: Date.now(), snap: snapshot(), box: squareBox(extentOf(inks)), d: inks.map(round) }
    void gallery.save(item).then(() => { setStarred(mark); window.setTimeout(() => setStarred(null), 1500) })
  }
  // 판 전체가 한 테두리(한 글자만 넘쳐도 그 글자만 작아 보이지 않게)
  // 판 테두리는 잉크로 재지 않고 너비 · 기울기로만 정함(하니무스 12-15 「닿자 자리 옮기면 글자 크기 바뀜」 — 나눔 · 자리 · 크기 · 무게 중심 · 굵기 어느 막대로도 판 크기가 출렁이지 않게).
  // 조금 넘치는 잉크는 칸 밖으로 보이게 둠(overflow visible)
  const extNow = useMemo(() => boardExt(st.width, st.slant), [st.width, st.slant])
  const held = useRef({ ext: extNow, adv: 1000 * st.width + track, w: st.width })
  // 문장 보기는 한 줄 글자 수에 맞춰 크기를 셈하니 끄는 동안에도 바로 맞춤(하니무스 12-16 「너비 끝까지 끌면 놓을 때 크기가 튕김」). 칸 보기만 끄는 동안 묶어 둠
  if (!busy || view === 'line') held.current = { ext: extNow, adv: 1000 * st.width + track, w: st.width }
  const ext = held.current.ext
  // 너비를 바꿔도 글자 크기는 그대로(하니무스 12-15): 칸 크기는 높이로만 정하고 옆으로 넘친 잉크는 칸 밖으로
  // 칸 보기: 너비 · 기울기로 넓어진 잉크도 칸 안에 다 들게(하니무스 12-15 「카드 밖으로 삐쳐 나옴」). 넘칠 때만 작아지고, 끄는 동안에도 바로 맞춤
  const gridBox = squareBox(busy ? ext : extNow)
  // 보기는 문장 하나(하니무스 12-16 「합치고 크기만 바꾸게」): 글자 키를 왼쪽 세로 막대로 바꿈. 막대는 1차 화면의 자소 크기 조그(끄는 만큼 ±30%, 놓으면 가운데로)
  const [lineCols, setLineCols] = useState<number>(6)
  const lineH = ext.y1 - ext.y0
  const adv = held.current.adv
  // 글자 높이 = 한 줄에 lineCols자가 꽉 차는 크기(줄 폭을 아직 못 쟀으면 44px)
  // 큰 단계(1 · 2자)는 미리보기 높이도 넘지 않게(글자가 아래로 잘리지 않게)
  const LINE = lineW > 0 ? Math.max(8, Math.min(lineMaxH > 40 ? lineMaxH : Infinity, Math.floor(((lineW - 13) / lineCols) * (lineH / adv) * 100) / 100)) : 44
  const lineGap = Math.max(0, LINE * (1000 * lead / lineH) - LINE)

  const [sel, setSel] = useState<number | null>(null)
  // 묶음 트리: 큰 분류(형태 · 도구 · 마무리 · 조판) › 무리 › 손잡이. 큰 분류마다 마지막에 본 무리를 기억. 글자를 누르면 형태 › 줄기
  const [groupNow, setGroup] = useState<Group>('form')
  const [midBy, setMidBy] = useState<Record<Group, string>>({ form: 'whole', tool: 'nib', finish: 'gap', type: 'typeset' })
  const group: Group = opened ? 'form' : groupNow
  const mids = MIDS.filter((m) => m.group === group)
  const mid: Mid = (opened ? MIDS.find((m) => m.id === 'stem') : mids.find((m) => m.id === midBy[group] && m.id !== 'stem')) ?? mids[0]
  // 분류 줄을 누른 채 끌면 손가락 아래 항목이 바로 골라짐(하니무스 12-16). 「줄기」는 글자 고치기 창을 여니 톡 눌렀을 때만
  const slideId = (event: ReactPointerEvent<HTMLElement>) => event.buttons === 1
    ? document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-pick]')?.dataset.pick : undefined
  const pickGroup = (g: Group) => { setFontPane(false); if (opened) closeGlyph(); setGroup(g); if (g === 'type') setView('line') }
  const pickMid = (m: Mid) => {
    // 줄기 = 글자 하나를 골라 고치는 판: 고른 글자가 없으면 첫 글자를 연다
    if (m.id === 'stem') { const first = opened ?? cells.find((g) => g.made); if (first) openGlyph(first.char); return }
    if (opened) closeGlyph()
    setFontPane(false); setGroup(m.group); setMidBy((all) => ({ ...all, [m.group]: m.id }))
  }
  const [juKind, setJuKind] = useState<'ju' | 'juH'>('ju')
  const [juTab, setJuTab] = useState<'pos' | 'vowel'>('pos')
  const openGlyph = (char: string) => { setOpen(char); setSel(null) }
  const closeGlyph = () => { setOpen(null); setSel(null) }
  const curEdits = opened ? effOf(opened.char) : {}
  const ownEdits = opened ? edits[opened.char] ?? {} : {}
  const setCurEdit = (n: number, edit: StemEdit) => opened && setEditsAll((all) => ({ ...all, [opened.char]: { ...(all[opened.char] ?? {}), [n]: edit } }))
  const clearCurEdits = () => opened && setEditsAll((all) => ({ ...all, [opened.char]: {} }))
  // 긋기 창 본보기: 지금까지 그은 것만 입힌 글자(그을 때마다 바로 바뀜)
  const drawSample = useMemo(() => {
    if (!drawOpen || !avg) return []
    return [...DRAW_SAMPLE].flatMap((char) => {
      const raw = avg.get(char)
      if (!raw) return []
      const m = makeGlyph(raw, bends, thick / 100, gap, mode, st)
      return [{ char, ink: inkOf(m.stems, m.cuts, gap, look, raw) }]
    })
  }, [drawOpen, avg, bends, gap, mode, st, look])
  // 범위 띠: 판에 있는 글자 가운데 이 고침이 닿는 글자는 진하게
  const stripChars = useMemo(() => [...new Set(cells.filter((g) => g.made).map((g) => g.char))].slice(0, 9), [cells])
  const openCho = opened ? choOf(opened.char) : null
  const cur = sel != null ? curEdits[sel] ?? { dx: 0, dy: 0, k: 1 } : null
  const selStem = sel != null ? opened?.made?.stems.find((x) => x.n === sel) : undefined
  // 막대 설명 창: 그 값을 처음 · 양 끝으로 바꾼 글자 셋을 같이 보임
  const [info, setInfo] = useState<string | null>(null)
  const infoKnob = info ? KNOBS.find((k) => k.id === info) : undefined
  const infoNote = info && !infoKnob ? NOTE_INFO[info] : undefined
  const noteLabel = (id: string) => <span className={styles.knobLabel}>{NOTE_INFO[id].label}<Button variant="ghost" size="icon-md" className={styles.infoBtn} aria-label={`${NOTE_INFO[id].label} 설명`} onClick={() => setInfo(id)} data-testid={`stem-info-${id}`}><Info aria-hidden="true" /></Button></span>
  /** 막대 값 넣기: 촉 모양은 반을 넘으면 끝도 둥글게, 촉 각도 · 따라 돎은 납작함이 0이면 납작함을 같이 켬(안 그러면 안 보임) */
  const withKnob = (base: GlyphStyle, id: keyof GlyphStyle, v: number): GlyphStyle =>
    id === 'corner' ? { ...base, corner: v, end: 'flat' }
      : (id === 'nibAngle' || id === 'nibFollow') && !base.nib ? { ...base, [id]: v, nib: lastNib }
        : { ...base, [id]: v }
  const infoShots = useMemo(() => {
    if (info === 'gap' && avg) {
      // 틈 설명: 틈 0 · 처음 · 가장 넓게, 틈은 켠 것으로 그림
      const raw = avg.get('매')
      if (!raw) return []
      const base = applyEdits(raw, effOf('매'))
      return [0, GAP_PCT0, 60].map((v) => {
        const g = (v / 100) * stemT(weight)[1] * (thick / 100) / 1000
        const m = makeGlyph(base, used, thick / 100, g, mode, st)
        return { v, def: v === GAP_PCT0, ink: inkOf(m.stems, m.cuts, g, lookOf(st, 'on'), base) }
      })
    }
    if (!infoKnob || !avg || !infoKnob.sample) return []
    const raw = avg.get(infoKnob.sample)
    if (!raw) return []
    const base = applyEdits(raw, effOf(infoKnob.sample))
    const def = PLAIN_STYLE[infoKnob.id] as number
    const vals = [infoKnob.min / infoKnob.scale, def, infoKnob.max / infoKnob.scale].filter((v, i, all) => all.indexOf(v) === i)
    return vals.map((v) => {
      const s2 = withKnob(st, infoKnob.id, v)
      const m = makeGlyph(base, used, thick / 100, gap, mode, s2)
      return { v, def: v === def, ink: inkOf(m.stems, m.cuts, gap, lookOf(s2, space), base) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, infoKnob, avg, effOf, st, used, gap, mode, space, lastNib, weight, thick])
  const knobRange = (id: keyof GlyphStyle) => {
    const k = KNOBS.find((x) => x.id === id)!
    const v = st[id] as number
    return <Field key={id} as="div" label={<span className={styles.knobLabel}>{k.label}{k.info && <Button variant="ghost" size="icon-md" className={styles.infoBtn} aria-label={`${k.label} 설명`} onClick={() => setInfo(id)} data-testid={`stem-info-${k.tid}`}><Info aria-hidden="true" /></Button>}</span>} value={knobIcon(id, v, k.show(v), st.corner)}>
      <LabRange onActive={setBusy} min={k.min} max={k.max} value={v * k.scale} labels={k.tickLabels ?? { [(PLAIN_STYLE[id] as number) * k.scale]: k.show(PLAIN_STYLE[id] as number) }} detents={[(PLAIN_STYLE[id] as number) * k.scale, ...(k.marks ?? [])]} onValue={(x) => setSt(withKnob(st, id, x / k.scale))} aria-label={k.label} data-testid={`stem-${k.tid}`} />
    </Field>
  }
  /** 이 항목이 처음 값인가 */
  const isDefault = (id: Item): boolean => {
    if (id === 'brush') return source === 'preset' && spec === 0 && seed === 0 && mineK === 1
    if (id === 'gap') return space === 'on' && gapPct === GAP_PCT0
    if (id === 'track') return track === 0
    if (id === 'lead') return lead === 1.3
    if (id === 'grid') return dots === 0 && dotStep === 50
    if (id === 'stem') return Object.keys(ownEdits).length === 0
    return (ITEMS.find((x) => x.id === id)?.keys ?? []).every((k) => sameVal(st[k], PLAIN_STYLE[k]))
  }
  if (!busy) changedMids.current = Object.fromEntries(MIDS.map((m) => [m.id, m.items.some((x) => !isDefault(x))]))
  /** 이 항목만 처음 값으로(하니무스 12-15 「섹션 안 설정 초기화 단추」) */
  const resetItem = (item: Item, next: GlyphStyle): GlyphStyle => {
    if (item === 'brush') { setSource('preset'); setSpec(0); setSeed(0); setMineK(1); return next }
    if (item === 'track') { setTrack(0); return next }
    if (item === 'lead') { setLead(1.3); return next }
    if (item === 'grid') { setDots(0); setDotStep(50); setGridKind('square'); setSnap(1); return next }
    if (item === 'stem') { clearCurEdits(); setSel(null); return next }
    if (item === 'gap') { setSpace('on'); setGapPct(GAP_PCT0); return next }
    const out = { ...next }
    if (item === 'weight') { setPressPtsAll({ press: FLAT_PTS, pressV: FLAT_PTS, pressO: FLAT_PTS }); return { ...out, contrast: PLAIN_STYLE.contrast, press: FLAT_PRESS, pressV: FLAT_PRESS, pressO: FLAT_PRESS } }
    for (const k of ITEMS.find((x) => x.id === item)?.keys ?? []) (out as Record<string, unknown>)[k] = PLAIN_STYLE[k]
    return out
  }
  /** 이 무리만 처음 값으로 */
  const resetMid = () => { if (mid) setSt(mid.items.reduce((acc, it) => resetItem(it, acc), st)) }
  const panelOf = (id: string): ReactNode => (MIDS.find((m) => m.id === id)?.items ?? []).map((it) => <Fragment key={it}>{paneOf(it)}</Fragment>)
  const paneOf = (item: Item): ReactNode => {
    switch (item) {
      case 'brush': return <>
        {mine && <ChoiceGroup variant="segment" aria-label="붓 고르기">
          <ChoiceItem checked={source === 'preset'} onClick={() => setSource('preset')} data-testid="stem-source-preset">기본 붓</ChoiceItem>
          <ChoiceItem checked={source === 'mine'} onClick={() => setSource('mine')} data-testid="stem-source-mine">직접 그은 획</ChoiceItem>
        </ChoiceGroup>}
        {/* 다시 긋기는 「직접 그은 획」을 골랐을 때만(하니무스 12-15), 아직 안 그었으면 첫 긋기 단추 */}
        {(!mine || source === 'mine') && <Button variant="outline" size="sm" className={styles.drawOpen} onClick={() => setDrawOpen(true)} data-testid="stem-draw-open"><PenLine aria-hidden="true" />{mine ? '다시 긋기' : '직접 긋기'}</Button>}
        {source === 'preset' ? <>
          <div className={styles.brushHead}>
            <span>{spectrumLabel(spec)}</span>
            <Button variant="ghost" size="sm" onClick={() => setSeed((n) => n + 1)} data-testid="stem-dice"><Dices aria-hidden="true" />다시 뽑기</Button>
          </div>
          <div className={styles.brushRow}>
            <svg viewBox="0 0 40 60" className={styles.brushPreview} aria-hidden="true">
              <path d={spectrumPreview(spec, seed, 40, 60)} fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" />
            </svg>
            <div className={styles.brushRange}>
              <LabRange onActive={setBusy} min={0} max={SPECTRUM_MAX * 100} value={spec * 100} detents={[0, 100, 200, 300]} onValue={(x) => setSpec(x / 100)} aria-label="붓 스펙트럼" data-testid="stem-brush" />
              <div className={styles.ticks} aria-hidden="true">{PRESETS.map((p) => <span key={p.id}>{p.label}</span>)}</div>
            </div>
          </div>
        </> : <div className={styles.brushRow}>
          <svg viewBox="0 0 40 60" className={styles.brushPreview} aria-hidden="true">
            <path d={previewPath(used, 40, 60)} fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" />
          </svg>
          <Field as="div" label="세기" value={knobIcon('mineK', mineK, `${Math.round(mineK * 100)}%`)}>
            <LabRange onActive={setBusy} min={0} max={100} value={mineK * 100} labels={{ 100: '100%' }} detents={[100, 50]} onValue={(x) => setMineK(x / 100)} aria-label="내 획 세기" data-testid="stem-mine-k" />
          </Field>
        </div>}
      </>
      // 펜 촉: 막대만(하니무스 12-15 「프리셋 단추 없애고 촉 모양 · 납작함 · 획 대비만」). 뾰족(끝 가늘게)은 같은 무리 「압력」에서 끝 동그라미를 줄여 만든다
      // 촉 = 촉 모양 · 납작함 · 촉 각도 · 따라 돎(각도 · 따라 돎은 납작할 때만 보여서 납작함 0이면 흐리게, 끌면 납작함이 같이 켜짐)
      case 'nib': return <>{knobRange('corner')}{knobRange('nib')}<div className={styles.dimGroup} data-dim={!st.nib || undefined}>{knobRange('nibAngle')}{knobRange('nibFollow')}</div></>
      // 굵기 변화 = 굵기를 바꾸는 것끼리: 획 대비(가로 · 세로) + 압력(획 처음 ~ 끝)
      case 'weight': return <>
        {knobRange('contrast')}
        {/* 가로 · 세로 · 동그라미 따로(하니무스 12-15 「가로 세로 다르게, ㅇ ㅎ는?」): 동그라미는 꼭대기에서 왼쪽으로 한 바퀴를 편 띠 */}
        <ChoiceGroup variant="segment" aria-label="압력 줄기">
          {PRESS_KINDS.map((k) => <ChoiceItem key={k.id} checked={pressKind === k.id} onClick={() => setPressKind(k.id)} data-testid={`stem-press-${k.id}`}>{k.label}</ChoiceItem>)}
        </ChoiceGroup>
        <ClayPad pts={pressPts[pressKind]} lo={pLo} hi={pHi} ring={pressKind === 'pressO'} onActive={setBusy} onChange={(p) => setPressPts({ ...pressPts, [pressKind]: p })} />
      </>
      case 'serif': return <>
        {(['serifHead', 'serifTail'] as const).map((k) => <div key={k} className={styles.segRow}><span>{k === 'serifHead' ? '획 머리' : '획 끝'}</span>
          <ChoiceGroup variant="segment" aria-label={k === 'serifHead' ? '획 머리 부리' : '획 끝 부리'}>
            {SERIF_MODES.map((m) => <ChoiceItem key={m.id} checked={st[k] === m.id} onClick={() => setSt({ ...st, [k]: m.id })} data-testid={`stem-${k === 'serifHead' ? 'serif-head' : 'serif-tail'}-${m.id}`}>{m.label}</ChoiceItem>)}
          </ChoiceGroup>
        </div>)}
        {(st.serifHead !== 'none' || st.serifTail !== 'none') && <>{knobRange('serifSize')}{knobRange('serifLen')}</>}
      </>
      case 'texture': return <>{knobRange('rough')}{knobRange('bleed')}</>
      case 'filter': return <>
        {/* 필터 = 다 그리고 틈까지 낸 뒤 맨 마지막에 얹음. 켬 · 끔 토글, 꺼져도 막대는 보이되 못 만짐(하니무스 12-16 댓글) */}
        <div className={styles.knobsOff} data-off={!st.ht || undefined} inert={!st.ht || undefined}>{knobRange('htSize')}{knobRange('htStep')}{knobRange('htAngle')}</div>
      </>
      // 굵기(100~900)는 미리보기 아래 줄에서 이 판 맨 위 막대로(하니무스 12-16 「너비 위에」). 100씩 걸림
      case 'whole': return <>
        <Field as="div" label={<span className={styles.knobLabel}>굵기<b className={styles.knobNum}>{weight}</b></span>} value={knobIcon('weight', weight, String(weight))}>
          <LabRange onActive={setBusy} min={100} max={900} value={weight} detents={[...WEIGHTS]} labels={{}} onValue={(x) => { const w = Math.round(x / 100) * 100 as Weight; if (w !== weight && WEIGHTS.includes(w)) setWeight(w) }} aria-label="굵기" data-testid="stem-weight" />
        </Field>
        {knobRange('width')}{knobRange('slant')}{knobRange('waist')}
      </>
      // 나눔 = 몫 나누기끼리: 닿자 · 홀자 · 받침 나눔 패드 + 쌍닿자 앞뒤 몫
      case 'split': return <>
        <div className={styles.padBlock}><span className={styles.padTitle}>자소 나눔</span>
        <BalancePad x={st.splitX} y={st.splitY} onActive={setBusy} onChange={(x, y) => setSt({ ...st, splitX: x, splitY: y })} /></div>
      </>
      // 자소 하나 = 자리 패드 + 크기 막대(홀자만 기둥 · 보 탭)
      case 'cho': case 'ju': case 'jong': {
        const kind: PosKind = item === 'ju' ? (juKind === 'juH' ? 'juH' : 'ju') : item
        const kx = `${kind}X` as 'choX' | 'juX' | 'juHX' | 'jongX', ky = `${kind}Y` as 'choY' | 'juY' | 'juHY' | 'jongY'
        // 홀자 = 한 화면에 패드 둘이 안 들어가 탭 둘(자리 · 크기 | 보 · 기둥)로 나눔(하니무스 12-16 「보 · 기둥도 홀자 안에」)
        const juTabs = item === 'ju' && <ChoiceGroup variant="segment" aria-label="홀자 조작">
          <ChoiceItem checked={juTab === 'pos'} onClick={() => setJuTab('pos')} data-testid="stem-ju-tab-pos">자리 · 크기</ChoiceItem>
          <ChoiceItem checked={juTab === 'vowel'} onClick={() => setJuTab('vowel')} data-testid="stem-ju-tab-vowel">보 · 기둥</ChoiceItem>
        </ChoiceGroup>
        if (item === 'ju' && juTab === 'vowel') return juTabs
        return <>
          {juTabs}
          {item === 'ju' && <ChoiceGroup variant="segment" aria-label="옮길 홀자">
            <ChoiceItem checked={juKind === 'ju'} onClick={() => setJuKind('ju')} data-testid="stem-pos-ju">기둥</ChoiceItem>
            <ChoiceItem checked={juKind === 'juH'} onClick={() => setJuKind('juH')} data-testid="stem-pos-juH">보</ChoiceItem>
          </ChoiceGroup>}
          <div className={styles.padBlock}><span className={styles.padTitle}>{POS_KINDS.find((k) => k.id === kind)?.short} 자리</span>
          <OffsetPad label={`${POS_KINDS.find((k) => k.id === kind)?.short} 자리`} id={`${kind}-offset`} x={st[kx]} y={st[ky]} max={60} onActive={setBusy} onChange={(x, y) => setSt({ ...st, [kx]: x, [ky]: y })} /></div>
          {knobRange(item)}
          {item === 'cho' && knobRange('double')}
        </>
      }
      // 보 · 기둥 = 홀자 패드 하나(보 높이 · 짧은 기둥 길이 · 맞춤). 맞춤 단추는 패드 왼쪽 세로 줄
      case 'vowel': return juTab !== 'vowel' ? null : <>
        <ChoiceGroup variant="segment" aria-label="홀자 꼴">
          <ChoiceItem checked={!vowelTwo} onClick={() => setVowelTwo(false)} data-testid="stem-vowel-one">ㅐ 보 하나</ChoiceItem>
          <ChoiceItem checked={vowelTwo} onClick={() => setVowelTwo(true)} data-testid="stem-vowel-two">ㅒ 보 둘</ChoiceItem>
        </ChoiceGroup>
        <div className={styles.padBlock}><span className={styles.padTitle}>보 높이 · 짧은 기둥</span>
        <div className={styles.vowelRow}>
          <div className={styles.alignCol} role="group" aria-label="짧은 기둥 맞춤">
            {([[-1, '위 맞춤', AlignVerticalJustifyStart], [0, '가운데 맞춤', AlignVerticalJustifyCenter], [1, '아래 맞춤', AlignVerticalJustifyEnd]] as const).map(([a, label, Icon]) =>
              <Button key={a} variant={st.pillar && Math.abs(st.pillarAlign - a) < 0.05 ? 'secondary' : 'ghost'} size="icon" aria-label={label} aria-pressed={!!st.pillar && Math.abs(st.pillarAlign - a) < 0.05}
                onClick={() => setSt({ ...st, pillar: st.pillar || 0.15, pillarAlign: a })} data-testid={`stem-pillar-align-${a}`}><Icon aria-hidden="true" /></Button>)}
          </div>
          <VowelPad two={vowelTwo} beam={vowelTwo ? st.beam2 : st.beam} gap={st.beamGap} pillar={st.pillar} align={st.pillarAlign} pMax={0.35} onActive={setBusy}
            onChange={(v) => setSt(vowelTwo ? { ...st, beam2: v.beam, beamGap: v.gap, pillar: v.pillar, pillarAlign: v.align } : { ...st, beam: v.beam, pillar: v.pillar, pillarAlign: v.align })} />
        </div>
        </div>
      </>
      case 'gap': return <>
        {/* 틈 하나(하니무스 12-15 「그렇게 하자」): 켜면 자소끼리는 흰 선(필순 뒤가 깎임), 한 자소 안 원래 떨어진 획끼리는 최소 틈. 맨 마지막 후보정 */}
        {/* 옛 풀이: 두 방식(하니무스 12-15): 흰 선 = 뒤에 쓴 자소를 깎음 · 최소 틈 = 획을 짧게 줄여 처음부터 안 겹치게(홀자 기준, 닿자 · 받침이 양보). 둘 다 맨 마지막 후보정 */}
        <div className={styles.knobsOff} data-off={space === 'off' || undefined} inert={space === 'off' || undefined}>
          <Field label={<span className={styles.knobLabel}>틈<Button variant="ghost" size="icon-md" className={styles.infoBtn} aria-label="틈 설명" onClick={() => setInfo('gap')} data-testid="stem-info-gap"><Info aria-hidden="true" /></Button></span>} value={knobIcon('gap', gapPct, `${Math.round(gapPct)}%`)}>
            <LabRange onActive={setBusy} min={0} max={60} value={gapPct} labels={{ [GAP_PCT0]: `${GAP_PCT0}%` }} detents={[GAP_PCT0]} onValue={setGapPct} aria-label="틈 (줄기 두께에 대한 몫)" data-testid="stem-gap" />
          </Field>
        </div>
      </>
      case 'track': return <Field as="div" label={noteLabel('track')} value={knobIcon('track', track, `${Math.round(track) > 0 ? '+' : ''}${Math.round(track)}u`)}>
          <LabRange onActive={setBusy} min={-100} max={200} value={track} labels={{ 0: '0' }} detents={[0]} onValue={setTrack} aria-label="자간" data-testid="stem-track" />
        </Field>
      case 'lead': return <Field as="div" label={noteLabel('lead')} value={knobIcon('lead', lead, `${Math.round(lead * 100)}%`)}>
          <LabRange onActive={setBusy} min={100} max={200} value={lead * 100} labels={{ 130: '130%' }} detents={[130, 100, 150, 200]} onValue={(x) => setLead(x / 100)} aria-label="줄 높이" data-testid="stem-lead" />
        </Field>
      case 'grid': return <>
        <div className={styles.knobsOff} data-off={!dots || undefined} inert={!dots || undefined}>
          <ChoiceGroup variant="segment" aria-label="그리드 꼴">
            {GRIDS.map((g) => <ChoiceItem key={g.id} checked={gridKind === g.id} onClick={() => setGridKind(g.id)} data-testid={`stem-grid-${g.id}`}>{g.label}</ChoiceItem>)}
          </ChoiceGroup>
          <Field as="div" label="칸 크기" value={knobIcon('dotStep', dotStep, `${Math.round(dotStep)}u`)}>
            <LabRange onActive={setBusy} min={20} max={125} value={dotStep} labels={{ 50: '50u' }} detents={[50, 25, 100, 125]} onValue={(x) => { setDotStep(x); setDots(x) }} aria-label="칸 크기" data-testid="stem-dot-step" />
          </Field>
          <Field as="div" label="세기" value={knobIcon('snap', snap, `${Math.round(snap * 100)}%`)}>
            <LabRange onActive={setBusy} min={0} max={100} value={snap * 100} labels={{ 100: '100%' }} detents={[0, 50, 100]} onValue={(x) => setSnap(x / 100)} aria-label="그리드 세기" data-testid="stem-snap" />
          </Field>
        </div>
      </>
      case 'stem': return <>
        {openCho && <Field label="닿자 줄기 범위">
          <ChoiceGroup variant="segment" aria-label="닿자 줄기 범위" className={styles.scopes}>
            <ChoiceItem checked={scope === 'glyph'} onClick={() => setScope('glyph')} data-testid="stem-scope-glyph">「{opened?.char}」만</ChoiceItem>
            <ChoiceItem checked={scope === 'same'} onClick={() => setScope('same')} data-testid="stem-scope-same">{openCho} 모두</ChoiceItem>
            <ChoiceItem checked={scope === 'family'} onClick={() => setScope('family')} data-testid="stem-scope-family">{familyOf(openCho).join(' ')}</ChoiceItem>
          </ChoiceGroup>
        </Field>}
        {/* 풀이 글 없음(하니무스 12-15 「이런 텍스트들 빼」): 줄기를 고르면 두께 막대만 */}
        {cur && sel != null
          && <Field label={`줄기 두께 · ${selStem?.name ?? ''}`} value={`${Math.round(cur.k * 100)}%`}>
            <LabRange onActive={setBusy} min={50} max={200} value={cur.k * 100} detents={[100]} onValue={(x) => setCurEdit(sel, { ...cur, k: x / 100 })} aria-label="줄기 두께" data-testid="stem-edit-thick" />
          </Field>}
        <div className={styles.actions}>
          <Button onClick={closeGlyph} data-testid="stem-edit-close"><Check aria-hidden="true" />다 고쳤어요</Button>
        </div>
      </>
      default: return null
    }
  }

  const midId = mid?.id
  useEffect(() => {
    const rail = midRailRef.current, row = rail?.querySelector<HTMLElement>('[data-on]')
    if (!rail || !row || rail.scrollHeight <= rail.clientHeight + 1) return
    rail.scrollTo({ top: row.offsetTop - (rail.clientHeight - row.offsetHeight) / 2, behavior: 'smooth' })
  }, [midId, group])
  const caretEl = <span className={styles.lineCaret} style={{ height: LINE }} aria-hidden="true" />
  caretTo.current = (x, y) => {
    const el = lineInputRef.current, hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-i]')
    if (!el) return
    let i = el.value.length
    if (hit) { const r = hit.getBoundingClientRect(); i = Number(hit.dataset.i) + (x > r.left + r.width / 2 ? 1 : 0) }
    el.setSelectionRange(i, i); setCaret(i)
    if (document.activeElement !== el) el.focus({ preventScroll: true })
  }
  return <section className={styles.board} aria-label={GROUP_NAME[mid?.group ?? group]}>
    <div className={styles.previewWrap} data-cols={opened ? undefined : railCols}>
    {/* 보기 조작은 미리보기 모서리 작은 아이콘(하니무스 12-15 「한 줄을 늘 차지할 필요 없다」), 글자 넣기는 누를 때만 펼침 */}
    {/* 오른쪽 아이콘 줄 하나(하니무스 12-16 「아이콘들이 겹쳐서 안 보인다」): 위 = 예쁨 · 구림 · 전시, 아래 = 보기 · 내보내기. 키가 모자라면 왼쪽에 둘째 줄 */}
    {!opened && <div ref={railRef} className={styles.sideRail} data-cols={railCols} data-testid="stem-side-rail">
      <div className={styles.viewTools} data-testid="stem-view-tools">
        {/* 다른 문장 주사위 = 문장을 눌러 입력 중일 때만, 보기 단추 바로 위(하니무스 12-16). 눌러도 입력이 안 풀리게 포커스는 그대로 */}
        {view === 'line' && typing && <Button ref={diceRef} variant="outline" size="icon" onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={rollText} aria-label="다른 문장" data-testid="stem-text-dice"><Dices aria-hidden="true" /></Button>}
        {/* 문장 고치기(하니무스 12-16): 글자를 누르면 그 글자 고치기로 가니, 입력은 이 단추로만 켬. 다시 누르면 끝 */}
        {view === 'line' && <Button variant={typing ? 'default' : 'outline'} size="icon" aria-pressed={typing} onPointerDown={(event) => event.preventDefault()} onClick={() => { const el = lineInputRef.current; if (!el) return; if (typing) { wantClose.current = true; el.blur(); setTyping(false) } else el.focus({ preventScroll: true }) }} aria-label={typing ? '문장 다 고침' : '문장 고치기'} data-testid="stem-text-edit">{typing ? <Check aria-hidden="true" /> : <PenLine aria-hidden="true" />}</Button>}
      </div>
    </div>}
    {!opened && <>
      {/* 새로 만들기 묶음 = 미리보기 왼쪽 위 한 줄(하니무스 12-16): 다른 문장(문장 보기에서만) · 랜덤 고딕 · 랜덤 개성, 끝에 뒤로 */}
      {view === 'line' && <div className={styles.sizeBar} data-testid="stem-size">
        <SizeBar value={lineCols} onValue={setLineCols} />
      </div>}
      <div className={styles.newBar} data-testid="stem-new-bar">
        {/* 랜덤 단추 하나(하니무스 12-16): 톡 = 고딕 · 개성 중 아무거나, 길게 누르면 고딕이나 개성으로 고정 */}
        <Button variant="outline" size="sm" className={styles.randAll} aria-label={`랜덤 ${RAND_NAME[randKind]}`} aria-haspopup="menu" data-kind={randKind} data-testid="stem-random-all"
          onPointerDown={() => { randHold.current.long = false; window.clearTimeout(randHold.current.t); randHold.current.t = window.setTimeout(() => { randHold.current.long = true; setRandMenu(true) }, 450) }}
          onPointerUp={() => window.clearTimeout(randHold.current.t)} onPointerLeave={() => window.clearTimeout(randHold.current.t)} onPointerCancel={() => window.clearTimeout(randHold.current.t)}
          onContextMenu={(event) => event.preventDefault()}
          onClick={() => { if (randHold.current.long) { randHold.current.long = false; return } randomAll(randKind === 'mix' ? (Math.random() < 0.5 ? 'gothic' : 'char') : randKind) }}>
          <Shuffle aria-hidden="true" />{randKind !== 'mix' && RAND_NAME[randKind]}
        </Button>
        <Button variant="outline" size="icon" onClick={randomBack} disabled={!randHist.length} aria-label="랜덤 뒤로" data-testid="stem-random-back"><Undo2 aria-hidden="true" /></Button>
      </div>
      {randMenu && <>
        <div className={styles.randShade} onPointerDown={() => setRandMenu(false)} aria-hidden="true" />
        <div className={styles.randMenu} role="menu" aria-label="랜덤 종류" data-testid="stem-random-menu">
          {(['mix', 'gothic', 'char'] as const).map((k) => <Button key={k} role="menuitemradio" aria-checked={randKind === k} variant={randKind === k ? 'default' : 'ghost'} size="sm" onClick={() => { setRandKind(k); setRandMenu(false) }} data-testid={`stem-random-kind-${k}`}>{RAND_NAME[k]}</Button>)}
        </div>
      </>}
    </>}
    {!opened && <ScrollMark target={previewRef} />}
    <div ref={previewRef} className={styles.preview} data-view={opened ? undefined : view}>

      {opened?.base && opened.made
        ? <GlyphEditor key={opened.char} char={opened.char} base={opened.base} made={opened.made.stems} cuts={opened.made.cuts} gap={gapU / 1000} look={look}
          edits={curEdits} setEdit={setCurEdit} sel={sel} setSel={setSel}
          strip={stripChars.length > 1 ? <div className={styles.scopeStrip} data-testid="stem-scope-strip" aria-label="같이 바뀌는 글자">
            {stripChars.map((c) => <span key={c} className={styles.scopeGlyph} data-on={reaches(opened.char, c, scope) || undefined}><Glyph ink={inkOfGlyph.get(c)} box={gridBox} width={30} height={30} /></span>)}
          </div> : undefined} />
        : view === 'cells'
          ? <div className={styles.grid} data-testid="stem-board" aria-busy={!avg}>
            {cells.map((g, at) => <Pressable key={`${g.char}-${at}`} className={styles.cell} disabled={!g.made} onClick={() => openGlyph(g.char)} aria-label={`「${g.char}」 고치기`}>
              <Glyph ink={inkOfGlyph.get(g.char)} box={gridBox} width={96} height={96} testId={`stem-glyph-${at}`} dots={dots} grid={gridLook} char={g.char} />
              {avg && Object.keys(effOf(g.char)).length > 0 && <span className={styles.editedDot} aria-label="고침" />}
            </Pressable>)}
          </div>
          : <div ref={lineRef} className={styles.line} onPointerDown={(event) => { if (typing) event.preventDefault() }} onClick={(event) => { if (typing) caretTo.current(event.clientX, event.clientY) }} data-testid="stem-line" aria-busy={!avg} data-typing={typing || undefined} style={{ rowGap: lineGap, ['--space' as string]: `${Math.round(LINE * 0.36)}px` }}>
            {glyphs.map((g, at) => 'space' in g
              ? <Fragment key={`s-${at}`}>{typing && at === caret && caretEl}<span className={styles.lineSpace} data-i={at} /></Fragment>
              : <Fragment key={`${g.char}-${at}`}>{typing && at === caret && caretEl}<span className={styles.lineGlyph} data-i={at} data-missing={!g.made || undefined} role="button" aria-label={`「${g.char}」 고치기`} data-testid={`stem-line-glyph-${at}`}
                  onClick={() => { if (!g.made || typing) return; pickGroup('form'); openGlyph(g.char) }}>
                <Glyph ink={inkOfGlyph.get(g.char)} box={`${(500 - adv / 2).toFixed(1)} ${ext.y0.toFixed(1)} ${adv.toFixed(1)} ${lineH.toFixed(1)}`} width={Math.max(4, LINE * adv / lineH)} height={LINE} fixed dots={dots} grid={gridLook} char={g.char} />
              </span></Fragment>)}
            {typing && caret >= glyphs.length && caretEl}
            {/* 문장 보기 = 글을 눌러 그 자리에서 바로 입력(하니무스 12-16 「텍스트 인풋 따로 받지 말고 그 안에서」). 투명한 입력 칸이 글 위를 덮고, 보이는 건 엔진이 그린 글자 */}
            <textarea ref={lineInputRef} className={styles.lineInput} value={text} aria-label="글자 넣기" data-testid="stem-text" enterKeyHint="done" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              onFocus={(event) => { window.clearTimeout(typingOff.current); setTyping(true); const n = event.target.value.length; event.target.setSelectionRange(n, n); setCaret(n) }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)} onBlur={(event) => { const el = event.currentTarget, to = event.relatedTarget as HTMLElement | null
                // 다른 단추를 눌러 빠진 포커스는 되돌림(키패드 유지). 완료 · 다른 입력 칸으로 옮김 · 창이 가려짐만 닫음
                if (!wantClose.current && document.hasFocus() && !to?.closest('input, textarea, [role=dialog]')) { el.focus({ preventScroll: true }); if (document.activeElement === el) return }
                wantClose.current = false; typingOff.current = window.setTimeout(() => setTyping(false), 150) }}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); wantClose.current = true; event.currentTarget.blur() } }}
              onChange={(event) => { const t = event.target.value.replace(/\n/g, ' '); if (t.trimStart().startsWith('{') && loadSnapshot(t)) { event.target.blur(); return } setCaret(event.target.selectionStart); setText(t) }} />
          </div>}
      {!opened && missing > 0 && <span className={styles.previewNote}>흐린 {missing}자는 아직 못 그려요</span>}
    </div>
    </div>
    {/* 묶음 트리(하니무스 12-16 「추천으로 ㄱ」, board/lab/줄기시험판-묶음-트리.md): 늘 세 줄 — 큰 분류 줄 · 무리 휠 · 손잡이 판. 줄의 뜻이 안 바뀌고 한 무리가 한 화면 */}
    <div className={styles.dock} data-testid="stem-dock">
      <div className={styles.navCol}>
        {/* 둘째 줄 맨 위 = 큰 분류 이름(하니무스 12-16) */}
        <strong className={styles.navTitle} data-testid="stem-nav-title">{fontPane ? <Download aria-hidden="true" /> : GROUP_ICON[group]}{fontPane ? '받기' : GROUP_NAME[group]}</strong>
        {/* 둘째 줄은 늘 있음: 무리가 하나뿐이어도(조판 · 받기) 이름 한 줄로 같은 꼴(하니무스 12-16) */}
        {fontPane ? <div className={styles.midRail} data-testid="stem-mid-rail"><div className={styles.midRow} data-on><span className={styles.midLabel}>폰트 파일</span></div></div>
          : mids.length > 0
          ? <div ref={midRailRef} className={styles.midRail} role="listbox" aria-label={`${GROUP_NAME[group]} 무리`} data-testid="stem-mid-rail" onPointerMove={(event) => { const id = slideId(event), m = mids.find((x) => x.id === id); if (m && m.id !== mid.id && m.id !== 'stem') pickMid(m) }}>
            {/* 무리 줄은 제자리 고정(하니무스 12-16): 고른다고 줄이 움직이지 않고, 넘칠 때만 고른 줄을 가운데로 */}
            {mids.map((m) => <Pressable key={m.id} role="option" aria-selected={m.id === mid.id} className={styles.midRow} data-pick={m.id} data-on={m.id === mid.id || undefined} onClick={() => pickMid(m)} data-testid={`wheel-${m.id}`}>
              <span className={styles.midLabel}>{m.id === 'stem' && opened ? `「${opened.char}」 줄기` : m.label}{m.id !== 'stem' && changedMids.current[m.id] && <span className={styles.midDot} aria-label="바뀜" />}</span>
            </Pressable>)}
          </div>
          : <span />}
      </div>
      {/* 폰트 받기 = 누르자마자 만들지 않고 판에서 한 번 더 누름(하니무스 12-16 「중간 단계」). 만들기 · 파일 고르기 창은 그대로 */}
      {fontPane ? <div className={styles.pane} data-testid="stem-pane-font">
        <div className={styles.fontPane}>
          <Field label="파일 이름">
            <Input value={fontFile} placeholder="Julgi-자동" onChange={(event) => { fontNameTyped.current = !!event.target.value.trim(); setFontFile(event.target.value) }} aria-label="파일 이름" enterKeyHint="done" onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} className={styles.fontFileInput} data-testid="stem-font-pane-name" />
          </Field>
          <Field as="div" label="형식">
            <ChoiceGroup variant="segment" aria-label="형식" data-testid="stem-font-kind">
              {([['otf', 'OTF'], ['ttf', 'TTF'], ...(inArtifact ? [] : [['ios', '아이폰']])] as ['otf' | 'ttf' | 'ios', string][]).map(([k, name]) => <ChoiceItem key={k} checked={fontKind === k} onClick={() => setFontKind(k)} data-testid={`stem-font-kind-${k}`}>{name}</ChoiceItem>)}
            </ChoiceGroup>
          </Field>
          <Button onClick={() => { setFontNote(''); void makeFont() }} disabled={!avg} data-testid="stem-font-make"><Download aria-hidden="true" />받기</Button>
          <p>지금 보이는 모양 그대로 · 굵기 {weight}</p>
        </div>
      </div> :       <div className={styles.pane} data-testid={`stem-pane-${mid.id}`}>
        <div className={styles.paneHead}>
          <strong data-testid="stem-crumb">{mid.id === 'filter' ? '망점' : mid.id === 'stem' && opened ? `「${opened.char}」 줄기` : mid.label}</strong>
          {/* 켬 · 끔이 있는 판(필터 · 틈 · 그리드)은 처음으로 대신 토글을 제목 줄에(하니무스 12-16) */}
          {mid.id === 'filter' ? <Switch checked={!!st.ht} onCheckedChange={(on) => setSt({ ...st, ht: on ? 1 : 0 })} aria-label="망점 켜기" data-testid="stem-ht-toggle" />
            : mid.id === 'gap' ? <Switch checked={space !== 'off'} onCheckedChange={(on) => setSpace(on ? 'on' : 'off')} aria-label="틈 켜기" data-testid="stem-space-toggle" />
            : mid.id === 'grid' ? <Switch checked={!!dots} onCheckedChange={(on) => setDots(on ? dotStep : 0)} aria-label="그리드 켜기" data-testid="stem-grid-toggle" />
            : <Button variant="outline" size="icon" className={styles.reset} disabled={mid.items.every((x) => isDefault(x))} onClick={resetMid} aria-label="처음으로" data-testid="stem-cat-reset"><RotateCcw aria-hidden="true" /></Button>}
        </div>
        {/* 무리를 바꾸면 판 내용이 차분하게 나타남(하니무스 12-16 「조금 느리게 · 차분하게」) */}
        <div key={mid.id} className={styles.paneBody} data-testid="stem-pane-body">{panelOf(mid.id)}</div>
      </div>}
    </div>
    {/* 큰 분류 = 화면 아래 가로로 띄운 줄(하니무스 12-16 「진행하자」), 그 옆에 개발용 단추 넷 */}
    <div className={styles.gnbRow} data-testid="stem-gnb">
        <div className={styles.bigCol} role="tablist" aria-label="큰 분류" data-testid="stem-big"
          onPointerMove={(event) => { const id = slideId(event); if (!id) return; if (id === 'font') { if (avg && !fontPane) { if (opened) closeGlyph(); setFontPane(true) } } else if (fontPane || id !== group) pickGroup(id as Group) }}>
          {/* 큰 분류는 톡 · 끌기 둘 다로 고름(하니무스 12-16). 고른 표시(알약)가 새 칸으로 미끄러져 감 */}
          <span className={styles.gnbThumb} style={{ left: 3 + (fontPane ? GROUPS.length : GROUPS.indexOf(group)) * 58 }} aria-hidden="true" />
          {GROUPS.map((g) => <Button key={g} role="tab" aria-selected={!fontPane && group === g} variant="ghost" size="sm" className={styles.bigBtn} data-on={(!fontPane && group === g) || undefined} data-pick={g} aria-label={GROUP_NAME[g]} onClick={() => pickGroup(g)} data-testid={`stem-group-${g}`}>
            {GROUP_ICON[g]}
          </Button>)}
          <Button variant="ghost" size="sm" className={styles.bigBtn} data-font data-on={fontPane || undefined} data-pick="font" aria-pressed={fontPane} onClick={() => { if (opened) closeGlyph(); setFontPane(true) }} disabled={!avg} aria-label="폰트 파일 받기" data-testid="stem-font"><Download aria-hidden="true" /></Button>
        </div>
      {/* 개발용 단추 넷(좋아요 · 구려요 · 목록 · 값 복사) = 메뉴 줄 아래에 띄움(하니무스 12-16) */}
    <div className={styles.markBar} data-testid="stem-mark-tools">
        <Button variant={starred === 'pretty' ? 'default' : 'outline'} size="icon" onClick={() => saveNow('pretty')} aria-label="예쁨으로 저장" data-testid="stem-save">{starred === 'pretty' ? <Check aria-hidden="true" /> : <ThumbsUp aria-hidden="true" />}</Button>
        <Button variant={starred === 'ugly' ? 'default' : 'outline'} size="icon" onClick={() => saveNow('ugly')} aria-label="구림으로 저장" data-testid="stem-save-ugly">{starred === 'ugly' ? <Check aria-hidden="true" /> : <ThumbsDown aria-hidden="true" />}</Button>
        <Button variant="outline" size="icon" onClick={() => setShelf(true)} aria-label="전시 보기" data-testid="stem-shelf-open"><LayoutList aria-hidden="true" /></Button>
        <Button variant={copied ? 'default' : 'outline'} size="icon" onClick={copyAll} aria-label="값 복사" data-testid="stem-copy">{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}</Button>
    </div>
    </div>
    {/* 직접 긋기: 줄기 여섯 판을 한 창에(하니무스 12-15 「1단계 긋기를 빼고 도구 안에서 팝업」) */}
    <Dialog open={drawOpen} onOpenChange={setDrawOpen}>
      <DialogContent className={styles.drawDialog} data-testid="stem-draw">
        <DialogTitle>직접 긋기</DialogTitle>
        <DrawStep raws={raws} setRaws={setRaws} stems={stems} onDone={() => { setDrawOpen(false); setSource('mine') }}
          sample={<div className={styles.drawSample} data-testid="stem-draw-sample" aria-label="그은 획으로 쓴 글자">
            {drawSample.map((g) => <Glyph key={g.char} ink={g.ink} box={squareBox(extentOf(drawSample.map((x) => x.ink)))} width={64} height={64} />)}
          </div>} />
      </DialogContent>
    </Dialog>
    <Dialog open={!!font} onOpenChange={(o) => { if (o) return; if (font?.phase === 'make') setAskCancel(true); else closeFont() }}>
      <DialogContent className={styles.shelfDialog} data-testid="stem-font-dialog">
        <DialogTitle>폰트 파일 받기</DialogTitle>
        {font?.phase === 'make' && <>
          <DialogDescription>{font.total ? `만드는 중 ${font.done.toLocaleString()} / ${font.total.toLocaleString()}자` : '글자 자료 불러오는 중'}</DialogDescription>
          <div className={styles.fontBar} role="progressbar" aria-label="폰트 만드는 중" aria-valuemin={0} aria-valuemax={font.total} aria-valuenow={font.done} data-testid="stem-font-progress">
            <span style={{ width: `${font.total ? Math.round((font.done / font.total) * 100) : 0}%` }} />
          </div>
          {askCancel && <>
            <DialogDescription data-testid="stem-font-ask-cancel">폰트 파일 받기를 취소할까요?</DialogDescription>
            <div className={styles.actions}>
              <Button variant="outline" onClick={closeFont} data-testid="stem-font-cancel-yes">취소하고 나가기</Button>
              <Button onClick={() => setAskCancel(false)} data-testid="stem-font-cancel-no">계속 만들기</Button>
            </div>
          </>}
        </>}
        {font?.phase === 'error' && <DialogDescription>만들지 못했어요: {font.message}</DialogDescription>}
        {font?.phase === 'ready' && <>
          <DialogDescription>줄기체 {font.key} · {weight} · {font.made.toLocaleString()}자{font.failed ? ` (실패 ${font.failed}자)` : ''}. 지금 보이는 모양 그대로예요.{font.rough ? ` 아직 통과선(3u)을 못 넘은 ${font.rough.toLocaleString()}자는 뺐어요(그 글자는 기본 글꼴로 보여요).` : ''}</DialogDescription>
          <Field label="파일 이름">
            <Input value={fontFile} onChange={(event) => setFontFile(event.target.value)} aria-label="파일 이름" enterKeyHint="done" onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} className={styles.fontFileInput} data-testid="stem-font-name" />
          </Field>
          <div className={styles.actions}>
            <Button onClick={() => void saveFont('otf')} data-testid="stem-font-otf"><Download aria-hidden="true" />OTF</Button>
            <Button variant="outline" onClick={() => void saveFont('ttf')} disabled={!font.ttf} data-testid="stem-font-ttf"><Download aria-hidden="true" />TTF</Button>
          </div>
          {!inArtifact && <div className={styles.actions}>
            <Button variant="outline" onClick={() => void installOnIos()} data-testid="stem-font-ios"><Smartphone aria-hidden="true" />아이폰 · 아이패드에 설치</Button>
          </div>}
          {fontNote && <DialogDescription data-testid="stem-font-note">{fontNote}</DialogDescription>}
        </>}
      </DialogContent>
    </Dialog>
    <Dialog open={shelf} onOpenChange={setShelf}>
      <DialogContent className={styles.shelfDialog} data-testid="stem-shelf">
        <DialogTitle>전시</DialogTitle>
        <ChoiceGroup variant="segment" aria-label="예쁨 · 구림" data-testid="stem-shelf-mark">
          {(['pretty', 'ugly'] as const).map((m) => <ChoiceItem key={m} checked={shelfMark === m} onClick={() => setShelfMark(m)}>{m === 'pretty' ? '예쁨' : '구림'} {saved.filter((x) => x.mark === m).length}</ChoiceItem>)}
        </ChoiceGroup>
        {saved.every((x) => x.mark !== shelfMark) ? <DialogDescription>아직 없어요.</DialogDescription>
          : <div className={styles.shelfGrid}>{saved.filter((x) => x.mark === shelfMark).map((x) => <div key={x.id} className={styles.shelfCard} data-testid="stem-shelf-item">
            <Pressable className={styles.shelfInk} onClick={() => { loadSnapshot(x.snap); setShelf(false) }} aria-label={`${x.name} 불러오기`}>
              {x.d.map((d, i) => <svg key={i} viewBox={x.box} width={40} height={40} aria-hidden="true"><path d={d} fill={EDIT_COLOR.foreground} fillRule="evenodd" /></svg>)}
            </Pressable>
            <div className={styles.shelfRow}>
              <Input defaultValue={x.name} aria-label="이름" enterKeyHint="done" className={styles.shelfName} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== x.name) void gallery.rename(x.id, v) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
              <Button variant="ghost" size="icon" onClick={() => void gallery.remove(x.id)} aria-label={`${x.name} 지우기`}><Trash2 aria-hidden="true" /></Button>
            </div>
          </div>)}</div>}
      </DialogContent>
    </Dialog>
    <Dialog open={!!(infoKnob || infoNote || info === 'gap')} onOpenChange={(o) => { if (!o) setInfo(null) }}>
      {info === 'gap' && <DialogContent className={styles.infoDialog} data-testid="stem-info">
        <DialogTitle>틈</DialogTitle>
        <DialogDescription>붙은 자소 사이에 흰 틈을 내요. 굵은 글자가 뭉치지 않게 해 줘요. 틈 너비는 가장 가는 줄기 두께의 몇 %인지로 정해요.</DialogDescription>
        <div className={styles.infoShots}>
          {infoShots.map((x) => <figure key={x.v} className={styles.infoShot} data-on={x.def || undefined}>
            <Glyph ink={x.ink} box={squareBox(extentOf(infoShots.map((y) => y.ink)))} width={88} height={88} />
            <figcaption>{x.def ? '처음 ' : ''}{x.v}%</figcaption>
          </figure>)}
        </div>
      </DialogContent>}
      {infoNote && <DialogContent className={styles.infoDialog} data-testid="stem-info">
        <DialogTitle>{infoNote.label}</DialogTitle>
        <DialogDescription>{infoNote.info}</DialogDescription>
      </DialogContent>}
      {infoKnob && <DialogContent className={styles.infoDialog} data-testid="stem-info">
        <DialogTitle>{infoKnob.label}</DialogTitle>
        <DialogDescription>{infoKnob.info}{infoKnob.id === 'nibAngle' && !st.nib ? ' (그림은 납작함 60%로)' : ''}</DialogDescription>
        <div className={styles.infoShots}>
          {infoShots.map((x) => <figure key={x.v} className={styles.infoShot} data-on={x.def || undefined}>
            <Glyph ink={x.ink} box={squareBox(extentOf(infoShots.map((y) => y.ink)))} width={88} height={88} />
            <figcaption>{x.def ? '처음 ' : ''}{infoKnob.show(x.v)}</figcaption>
          </figure>)}
        </div>
      </DialogContent>}
    </Dialog>
  </section>
}

/** 미리보기 스크롤 표시(하니무스 12-16 「기본 스크롤바 말고 까만 막대, 스크롤될 땐 늘 보이게」): 넘칠 때만 그림, 그릴 때마다 다시 잼 */
function ScrollMark({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<{ top: number; size: number } | null>(null)
  useEffect(() => {
    const el = target.current
    if (!el) return
    const read = () => {
      // 끝에서 튕길 때(scrollTop이 범위를 벗어남)도 막대는 길 안에만
      const size = el.clientHeight / el.scrollHeight
      const next = el.scrollHeight > el.clientHeight + 1 ? { top: Math.min(1 - size, Math.max(0, el.scrollTop / el.scrollHeight)), size } : null
      setAt((old) => (old?.top === next?.top && old?.size === next?.size ? old : next))
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    for (const child of Array.from(el.children)) ro.observe(child)
    el.addEventListener('scroll', read, { passive: true })
    return () => { ro.disconnect(); el.removeEventListener('scroll', read) }
  })
  if (!at) return null
  return <span className={styles.scrollMark} aria-hidden="true"><span style={{ top: `${at.top * 100}%`, height: `${at.size * 100}%` }} /></span>
}

export function StemLabPage() {
  const [raws, setRawsState] = useState<Raws>(readRaws)
  const setRaws = (update: (all: Raws) => Raws) => setRawsState((all) => {
    const next = update(all)
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(next)) } catch { /* 저장 못 해도 화면은 그대로 */ }
    return next
  })
  const stems = useMemo(() => {
    const out: Partial<Record<StemKind, DrawnStem>> = {}
    for (const info of STEMS) { const raw = raws[info.kind]; if (raw) out[info.kind] = drawnStem(info.kind === 'circle' ? closeLoop(raw) : raw, info.kind) }
    return out
  }, [raws])
  const bends = useMemo(() => bendsOf(stems), [stems])

  return <main className={styles.page} data-fixed>
    {/* 맨 위 제목 글은 뺌(하니무스 12-15), 화면 이름은 탭 제목으로만 */}
    <Board bends={bends} raws={raws} setRaws={setRaws} stems={stems} />
  </main>
}
