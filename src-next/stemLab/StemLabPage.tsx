import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { AlignLeft, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Check, Dices, Info, LayoutGrid, PenLine, RotateCcw, Type } from 'lucide-react'
import type { PenPoint } from '../../src/services/penStrokeFit'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { pointsToSvgD } from '../../src/utils/pathUtils'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog'
import { ChoiceGroup, ChoiceItem } from '../components/ui/choice-group'
import { Input } from '../components/ui/input'
import { Pressable } from '../components/ui/pressable'
import { WheelPicker } from '../components/ui/wheel-picker'
import { Field } from '../components/ui/range'
import { LabRange } from './LabRange'
import { BalancePad, OffsetPad, VowelPad } from './BalancePad'
import { EDIT_COLOR } from '../editColors'
import { drawnStem, STEMS, type DrawnStem, type StemKind } from '../strokeLab'
import { bendStems, densify, type DrawnBends } from '../stemEngine/bend'
import { keepApart } from '../stemEngine/rules'
import { minGapCuts, originalTouches, resolveTouches, type Cut, type Front, type TouchMode } from '../stemEngine/touch'
import { drawStems } from '../stemEngine/draw'
import type { Stem } from '../stemEngine/types'
import { loadAvg, WEIGHTS, type Weight } from './data'
import { closeLoop } from './closeLoop'
import { applyEdits, type StemEdit, type StemEdits } from './editStems'
import { choOf, familyOf, reaches, spreadEdits, type Scope } from './family'
import { nibStems, PLAIN_STYLE, roundCorners, serifs, sharpenEnds, styleBase, textureInk, type EndShape, type GlyphStyle, type SerifKind } from './style'
import { union } from '../../src/services/polygonBoolean'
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

type Look = Pick<GlyphStyle, 'end' | 'rough' | 'bleed' | 'serif' | 'corner'>
const inkOf = (stems: Stem[], cuts: Cut[] | undefined, gap: number | undefined, look?: Look) => {
  let ink = drawStems(stems, { joins: true, cuts, gap, round: look?.end === 'round' }).ink
  const sf = look ? serifs(stems, look.serif) : []
  if (sf.length && ink.length) ink = union(ink, sf)
  if (look?.corner) ink = roundCorners(ink, stems, look.corner)
  return look && (look.rough || look.bleed) ? textureInk(ink, look.rough, look.bleed) : ink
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

function Glyph({ ink, box, width, height, testId, dots, char, grid }: { ink: MultiPolygon | undefined; box: string; width: number; height: number; testId?: string; dots?: number; char?: string; grid?: { kind: GridKind; k: number } }) {
  const d = useMemo(() => ink ? inkD(ink) : '', [ink])
  const cells = useMemo(() => ink && dots && grid && grid.k > 0 ? gridCells(ink, dots) : [], [ink, dots, grid])
  const pid = useId()
  const [bx, by, bw, bh] = box.split(' ').map(Number)
  return <svg viewBox={box} width={width} height={height} className={styles.glyph} data-testid={testId} data-empty={!ink || undefined} overflow="visible">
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
}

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

/** 뼈대 → 굵기 → 휨 → 기본 규칙(닿자 · 홀자 안 넘기, 안 이어진 줄기 안 넘기) → 만날 때 풀기 */
function makeGlyph(avg: Stem[], bends: DrawnBends, thick: number, gap: number, mode: TouchMode, st: GlyphStyle = PLAIN_STYLE, minGap = 0, front: Front = 'vowel'): { stems: Stem[]; cuts: Cut[] } {
  const base = thicken(densify(styleBase(avg, st)), thick)
  // 원래 디자인 = 이 굵기 평균 뼈대 그대로(꾸밈 · 휨 없음): 흰 선은 여기서 붙은 짝만, 최소 틈은 여기서 떨어진 짝만
  const ref = densify(avg)
  const t = resolveTouches(bendStems(base, bends, (own) => keepApart(base, own, gap).stems), gap, mode, front)
  const out = { stems: t.stems, cuts: [...originalTouches(t.cuts, ref), ...minGapCuts(t.stems, ref, minGap)] }
  const nibbed = st.nib ? { ...out, stems: nibStems(out.stems, st.nib, st.nibAngle) } : out
  return st.end === 'sharp' ? { ...nibbed, stems: sharpenEnds(nibbed.stems, st.sharp) } : nibbed
}

/** 맺음 그림(가로 획 오른 끝) */
const END_PATH: Record<EndShape, string> = {
  flat: 'M0 14H62V34H0Z',
  round: 'M0 14H52A10 10 0 0 1 52 34H0Z',
  sharp: 'M0 14H34C50 14 62 21 76 24C62 27 50 34 34 34H0Z',
}
/** 펜(하니무스 12-15 「맺음을 따로 빼지 말고 붓을 고르는 걸로, 그 안에서 뾰족함 정도」): 펜 = 맺음 + 촉. 고른 펜 안에서만 그 막대 */
type Pen = 'square' | 'round' | 'pointed' | 'nib'
const PENS: { id: Pen; label: string; path: string }[] = [
  { id: 'square', label: '네모 펜', path: END_PATH.flat },
  { id: 'round', label: '둥근 펜', path: END_PATH.round },
  { id: 'pointed', label: '뾰족 펜', path: END_PATH.sharp },
  { id: 'nib', label: '납작 촉', path: 'M0 14H46L62 34H0Z' },
]
const penOf = (st: GlyphStyle): Pen => st.nib ? 'nib' : st.end === 'round' ? 'round' : st.end === 'sharp' ? 'pointed' : 'square'
const withPen = (st: GlyphStyle, pen: Pen, lastNib: number): GlyphStyle => ({
  ...st,
  end: pen === 'round' ? 'round' : pen === 'pointed' ? 'sharp' : 'flat',
  nib: pen === 'nib' ? lastNib : 0,
  // 둥근 펜은 꺾이는 모서리도 둥글게(하니무스 12-15), 다른 펜은 모서리 막대로 따로
  corner: pen === 'round' ? 1 : pen === penOf(st) ? st.corner : 0,
})
/** 꼴 바꾸기 단추 여섯: 고른 하나의 막대만 아래 한 줄에(높이가 안 바뀌게) */
const KNOBS: { id: keyof GlyphStyle; stage: 'tool' | 'form'; label: string; hint: string; tid: string; min: number; max: number; step: number; scale: number; show: (v: number) => string; marks?: number[]; info?: string; sample?: string }[] = [
  { id: 'end', stage: 'tool', label: '맺음', hint: '맺음 · 획 끝', tid: 'end', min: 0, max: 0, step: 1, scale: 1, show: String },
  { id: 'slant', stage: 'form', label: '기울기', hint: '글자를 눕힘', tid: 'slant', min: -15, max: 15, step: 1, scale: 1, show: (v) => `${Math.round(v)}°`, info: '붓을 눕혀 쓰듯 글자 전체를 오른쪽(+) · 왼쪽(−)으로 기울여요. 줄기 두께는 그대로예요.', sample: '한' },
  { id: 'width', stage: 'form', label: '너비', hint: '너비(장평)', tid: 'width', min: 75, max: 125, step: 1, scale: 100, marks: [85, 115], show: (v) => `${Math.round(v * 100)}%`, info: '글자를 옆으로 늘이거나 줄여요(장평). 문장 보기에선 글자 폭도 같이 바뀌어요.', sample: '한' },
  { id: 'waist', stage: 'form', label: '무게 중심', hint: '무게 중심(− 위 · + 아래)', tid: 'waist', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: '글자 키는 그대로 두고 허리선만 위(−) · 아래(+)로 옮겨요. 곁줄기 · 보와 닿자 밑이 같이 움직여요.', sample: '한' },
  { id: 'contrast', stage: 'tool', label: '획 대비', hint: '획 대비 · 가로 가늘게 세로 굵게', tid: 'contrast', min: 0, max: 100, step: 5, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '가로 줄기는 가늘게, 세로 줄기는 굵게 해요. 붓을 쓰는 방향과 상관없는 대비예요.', sample: '한' },
  { id: 'sharp', stage: 'tool', label: '뾰족함', hint: '뾰족함', tid: 'sharp', min: 0, max: 100, step: 5, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '열린 끝이 얼마나 길게, 얼마나 가늘게 빠지는지예요. 닿은 끝은 그대로예요.', sample: '한' },
  { id: 'nib', stage: 'tool', label: '촉 납작함', hint: '촉 납작함', tid: 'nib', min: 10, max: 80, step: 5, scale: 100, marks: [60], show: (v) => `${Math.round(v * 100)}%`, info: '촉이 납작할수록, 줄기가 가는 방향에 따라 두께 차이가 커져요.', sample: '한' },
  { id: 'nibAngle', stage: 'tool', label: '촉 각도', hint: '촉 각도(이 방향 줄기가 가늚)', tid: 'nib-angle', min: -45, max: 90, step: 5, scale: 1, marks: [0, 45, 90], show: (v) => `${Math.round(v)}°`, info: '납작한 촉을 쥔 각도예요. 이 각도로 가는 줄기는 가늘고, 직각으로 가는 줄기는 굵어요. 굽은 줄기는 굽이마다 두께가 바뀌어요.', sample: '한' },
  { id: 'corner', stage: 'tool', label: '모서리', hint: '모서리 굴림', tid: 'corner', min: 0, max: 100, step: 5, scale: 100, marks: [100], show: (v) => `${Math.round(v * 100)}%`, info: '줄기가 꺾이고 만나는 바깥 모서리를 둥글게 굴려요. 둥근 펜은 100%로 시작해요.', sample: '글' },
  { id: 'rough', stage: 'tool', label: '거칠기', hint: '거칠기', tid: 'rough', min: 0, max: 12, step: 1, scale: 1, show: (v) => `${Math.round(v)}u`, info: '테두리를 잘게 흔들어 마른 붓으로 쓴 느낌을 내요.', sample: '한' },
  { id: 'bleed', stage: 'tool', label: '번짐', hint: '잉크 번짐', tid: 'bleed', min: 0, max: 30, step: 1, scale: 1, show: (v) => `${Math.round(v)}u`, info: '잉크가 종이에 번진 듯 모서리가 뭉근해지고 조금 두꺼워져요.', sample: '한' },
  { id: 'serif', stage: 'form', label: '부리', hint: '부리', tid: 'serif', min: 0, max: 0, step: 1, scale: 1, show: String },
  { id: 'cho', stage: 'form', label: '닿자 크기', hint: '닿자 크기', tid: 'cho', min: 80, max: 120, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '닿자를 제 가운데 기준으로 키우거나 줄여요. 자리는 그대로이고, 옮기는 건 아래 가로 · 세로 막대로 해요.', sample: '가' },
  { id: 'ju', stage: 'form', label: '홀자 크기', hint: '홀자 크기', tid: 'ju', min: 80, max: 120, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '홀자를 제 가운데 기준으로 키우거나 줄여요. 닿자 · 받침은 그대로예요.', sample: '한' },
  { id: 'jong', stage: 'form', label: '받침 크기', hint: '받침 크기', tid: 'jong', min: 80, max: 120, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: '받침을 제 가운데 기준으로 키우거나 줄여요. 받침 없는 글자는 그대로예요.', sample: '한' },
  { id: 'choX', stage: 'form', label: '닿자 가로', hint: '닿자 가로 자리', tid: 'cho-x', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: '닿자를 왼쪽(−) · 오른쪽(+)으로 옮겨요.', sample: '가' },
  { id: 'choY', stage: 'form', label: '닿자 세로', hint: '닿자 세로 자리', tid: 'cho-y', min: -60, max: 60, step: 1, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: '닿자를 위(−) · 아래(+)로 옮겨요.', sample: '가' },
  { id: 'beam', stage: 'form', label: '보 높이', hint: '보 높이 · ㅏ ㅐ 가운데 가로(− 위 · + 아래)', tid: 'beam', min: -80, max: 80, step: 5, scale: 1, show: (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}u`, info: 'ㅏ ㅐ ㅓ처럼 기둥에 붙은 곁줄기 높이를 위(−) · 아래(+)로 옮겨요.', sample: '개' },
  { id: 'pillar', stage: 'form', label: '두 기둥 대비', hint: '두 기둥 높이 대비', tid: 'pillar', min: 0, max: 35, step: 1, scale: 100, show: (v) => `${Math.round(v * 100)}%`, info: 'ㅐ ㅔ처럼 기둥이 둘인 홀자에서 두 기둥의 높이 차이를 키워요(왼 기둥이 짧아져요). 어디에 맞출지는 「기둥 맞춤」에서요.', sample: '개' },
  { id: 'pillarAlign', stage: 'form', label: '기둥 맞춤', hint: '짧은 기둥 맞춤', tid: 'pillar-align', min: -100, max: 100, step: 5, scale: 100, marks: [-100, 100], show: (v) => v <= -0.96 ? '위' : v >= 0.96 ? '아래' : Math.abs(v) < 0.04 ? '가운데' : `${Math.round(v * 100)}`, info: '짧아진 왼 기둥을 위(−100) · 가운데(0) · 아래(100) 중 어디에 맞출지예요. 두 기둥 대비가 0이면 바뀌지 않아요.', sample: '개' },
  { id: 'double', stage: 'form', label: '쌍닿자', hint: '쌍닿자 크기 · ㄲ ㄸ ㅃ ㅆ ㅉ(+ 앞이 큼 · − 뒤가 큼)', tid: 'double', min: -30, max: 30, step: 1, scale: 100, show: (v) => `${Math.round(v * 100) > 0 ? '+' : ''}${Math.round(v * 100)}%`, info: 'ㄲ ㄸ ㅃ ㅆ ㅉ에서 앞(+) · 뒤(−) 닿자 크기 몫을 바꿔요. 묶음 전체 자리는 그대로예요.', sample: '깨' },
]
type Cat = 'pen' | 'ends' | 'brush' | 'split' | 'jong' | 'whole' | 'vowel' | 'cut' | 'set' | 'stem'
/** 아래 판 왼쪽 세로 분류(하니무스 18:56 「세로로 분류 뎁스, 안으로 그 분류 막대」). 도구 = 붓에 딸린 것, 형태 = 글자 모양 */
const CATS: { id: Cat; stage: 'tool' | 'form'; label: string; keys?: (keyof GlyphStyle)[] }[] = [
  // 도구는 쓰는 순서대로(하니무스 12-15 「의미 있는 순서로」): 펜을 고르고 → 손이 어떻게 움직이나 → 얼마나 눕혀 쓰나 → 굵기 대비 → 종이 · 잉크
  { id: 'pen', stage: 'tool', label: '펜', keys: ['end', 'nib', 'nibAngle', 'sharp', 'corner', 'contrast', 'rough', 'bleed'] },
  { id: 'ends', stage: 'tool', label: '부리', keys: ['serif'] },
  { id: 'brush', stage: 'tool', label: '휨' },
  // 흰 선으로 깎기 = 지우개처럼 쓰는 도구(하니무스 12-15 「형태가 아니라 도구」)
  { id: 'cut', stage: 'tool', label: '틈' },
  // 형태는 자리별로 묶음(하니무스 12-15 「묶을 수 있는 애들은 더 묶어서」): 글자 전체 · 홀자 · 닿자 · 줄기 끝 · 조판
  // 글자 전체 → 닿자 → 홀자 → 받침 → 부리 → 글줄(글자를 읽는 차례, 12-15 안)
  { id: 'whole', stage: 'form', label: '전체', keys: ['width', 'slant'] },
  // 자소 나눔 네모 패드(하니무스 12-15 「엮인 네모 하나」): 가로 닿자↔홀자 · 세로 위↔받침
  { id: 'split', stage: 'form', label: '자소', keys: ['splitX', 'splitY', 'cho', 'ju', 'jong', 'choX', 'choY', 'waist', 'double'] },
  // 막대 넷은 한 판에 안 들어가 쌍닿자는 따로(판 높이 고정)
  { id: 'vowel', stage: 'form', label: '홀자', keys: ['beam', 'beam2', 'beamGap', 'pillar', 'pillarAlign'] },
  { id: 'set', stage: 'form', label: '그리드' },
  // 바탕 점 격자(하니무스 12-15 「배경 도트부터」). 나중에 동그라미 · 사선 바탕 + 붙기 세기 막대
  // 글자를 눌렀을 때만 맨 끝에(앞 분류 자리가 밀리지 않게)
  { id: 'stem', stage: 'form', label: '줄기' },
]
/** 부리 그림 고르기(하니무스 12-15 「부리도 탭으로 안 해도」): 가로줄기 + 세로줄기 그림, 부리 붙는 자리에 쐐기 */
const SERIF_BARS = 'M6 10H44V18H6Z M58 6H66V42H58Z'
const SERIF_V = 'M58 6L49 6L58 17Z', SERIF_H = 'M6 18L6 27L17 18Z'
const SERIFS: { id: SerifKind; label: string; path: string }[] = [
  { id: 'none', label: '없음', path: SERIF_BARS },
  { id: 'v', label: '세로만', path: `${SERIF_BARS} ${SERIF_V}` },
  { id: 'h', label: '가로만', path: `${SERIF_BARS} ${SERIF_H}` },
  { id: 'both', label: '둘 다', path: `${SERIF_BARS} ${SERIF_V} ${SERIF_H}` },
]
/** 막대가 아닌 칸 설명(글자 그림 없이 한 줄) */
const NOTE_INFO: Record<string, { label: string; info: string }> = {
  track: { label: '자간', info: '글자 사이를 넓히거나(+) 좁혀요(−). 너비를 바꾸면 글자 폭은 저절로 따라가요.' },
  lead: { label: '줄 높이', info: '줄과 줄 사이 높이예요. 글자 크기의 몇 배인지로 보여요.' },
}

const TOUCH: { mode: TouchMode; label: string }[] = [
  { mode: 'keep', label: '끔' },
  { mode: 'cut', label: '켬' },
]

/** 판에서 글자 하나 고치기: 줄기를 눌러 고르고 끌어 옮긴다, 두께는 막대. 휨 · 규칙은 고친 뼈대 위에 다시 건다 */
function GlyphEditor({ char, base, made, cuts, gap, look, edits, setEdit, sel, setSel, strip }: {
  char: string; base: Stem[]; made: Stem[]; cuts?: Cut[]; gap: number; look: Look
  edits: StemEdits; setEdit: (n: number, edit: StemEdit) => void; sel: number | null; setSel: (n: number | null) => void; strip?: ReactNode
}) {
  const drag = useRef<{ n: number; x: number; y: number; dx: number; dy: number; k: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const ink = useMemo(() => inkOf(made, cuts, gap, look), [made, cuts, gap, look])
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
    <div className={styles.editorHead}><strong>「{char}」</strong><span>줄기를 눌러 끌면 옮겨요</span></div>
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
  // 바탕 점 격자: 0 = 없음, 아니면 점 사이 u
  const [dots, setDots] = useState(0)
  const [dotStep, setDotStep] = useState(50)
  // 그리드 입히기(하니무스 12-15): 그려진 글자를 뒤 격자 칸에 입혀 네모(픽셀) · 동그라미 꼴로. 세기 0 원래 ~ 1 격자 꼴
  const [gridKind, setGridKind] = useState<GridKind>('square')
  const [snap, setSnap] = useState(1)
  const gridLook = useMemo(() => ({ kind: gridKind, k: snap }), [gridKind, snap])
  const [splitLock, setSplitLock] = useState(true)
  const [vowelTwo, setVowelTwo] = useState(false)
  const [text, setText] = useState(SAMPLE)
  // 글에 쌍닿자(ㄲ ㄸ ㅃ ㅆ ㅉ) 글자가 있을 때만 쌍닿자 막대
  const hasTwin = useMemo(() => [...text].some((c) => { const k = c.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 && [1, 4, 8, 10, 13].includes(Math.floor(k / 588)) }), [text])
  const [weight, setWeight] = useState<Weight>(400)
  const mine = Object.keys(bends).length > 0
  // 처음은 곧은 기본 붓(하니무스 12-15 「기본은 내 획 말고 곧은 획」)
  const [source, setSource] = useState<Source>('preset')
  const thick = 100
  const [gapU, setGapU] = useState(20)
  const [mode, setMode] = useState<TouchMode>('keep')
  /** 최소 틈(u, 0 = 끔): 원래 떨어진 획이 가까워질 때만 [임시] 처음 20u */
  const [minGapU, setMinGapU] = useState(20)
  /** 흰 선에서 앞에 오는(안 깎이는) 쪽 */
  const [front, setFront] = useState<Front>('vowel')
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
  const [lastNib, setLastNib] = useState(0.6)
  // 막대를 끄는 동안엔 꼴만 바꾸고 칸 테두리 · 글자 폭 · 줄바꿈은 손을 뗀 뒤에(하니무스 12-15 「줄바꿈 바뀌니 정신없다」)
  const [busy, setBusy] = useState(false)
  // 「내 획」 세기: 0 곧게 ~ 1 그은 그대로
  const [mineK, setMineK] = useState(1)
  const used = useMemo(() => source === 'mine' ? strengthBends(bends, mineK) : spectrumBends(spec, seed), [source, spec, seed, bends, mineK])
  const [st, setSt] = useState<GlyphStyle>(PLAIN_STYLE)
  const look = useMemo<Look>(() => ({ end: st.end, rough: st.rough, bleed: st.bleed, serif: st.serif, corner: st.corner }), [st.end, st.rough, st.bleed, st.serif, st.corner])
  const [view, setView] = useState<'cells' | 'line'>('cells')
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
  const glyphs = useMemo(() => [...text].map((char) => {
    if (!char.trim()) return { char, space: true as const }
    const raw = avg?.get(char)
    const base = raw && applyEdits(raw, effOf(char))
    return { char, base, made: base && makeGlyph(base, used, thick / 100, gapU / 1000, mode, st, minGapU / 1000, front) }
  }), [avg, text, used, thick, gapU, mode, effOf, st, minGapU, front])
  const cells = glyphs.filter((g) => !('space' in g)) as { char: string; base?: Stem[]; made?: { stems: Stem[]; cuts: Cut[] } }[]
  const opened = open ? cells.find((g) => g.char === open) : undefined
  const missing = avg ? cells.filter((g) => !g.made).length : 0
  const gap = gapU / 1000
  const inkOfGlyph = useMemo(() => {
    const m = new Map<string, MultiPolygon>()
    if (avg) for (const g of glyphs) if (!('space' in g) && g.made && !m.has(g.char)) m.set(g.char, inkOf(g.made.stems, g.made.cuts, gap, look))
    return m
  }, [avg, glyphs, gap, look])
  // 판 전체가 한 테두리(한 글자만 넘쳐도 그 글자만 작아 보이지 않게)
  // 판 테두리는 잉크로 재지 않고 너비 · 기울기로만 정함(하니무스 12-15 「닿자 자리 옮기면 글자 크기 바뀜」 — 나눔 · 자리 · 크기 · 무게 중심 · 굵기 어느 막대로도 판 크기가 출렁이지 않게).
  // 조금 넘치는 잉크는 칸 밖으로 보이게 둠(overflow visible)
  const extNow = useMemo(() => boardExt(st.width, st.slant), [st.width, st.slant])
  const held = useRef({ ext: extNow, adv: 1000 * st.width + track, w: st.width })
  if (!busy) held.current = { ext: extNow, adv: 1000 * st.width + track, w: st.width }
  const ext = held.current.ext
  // 너비를 바꿔도 글자 크기는 그대로(하니무스 12-15): 칸 크기는 높이로만 정하고 옆으로 넘친 잉크는 칸 밖으로
  // 칸 보기: 너비 · 기울기로 넓어진 잉크도 칸 안에 다 들게(하니무스 12-15 「카드 밖으로 삐쳐 나옴」). 넘칠 때만 작아지고, 끄는 동안에도 바로 맞춤
  const gridBox = squareBox(busy ? ext : extNow)
  const LINE = 44
  const lineH = ext.y1 - ext.y0
  const adv = held.current.adv
  const lineGap = Math.max(0, LINE * (1000 * lead / lineH) - LINE)

  const [sel, setSel] = useState<number | null>(null)
  // 한 휠에 형태 무리 → 도구 무리를 잇는다(하니무스 12-15 「형태 · 도구를 탭 말고 내리는 다이얼에」), 줄기는 글자를 눌렀을 때만 맨 끝
  const [catNow, setCat] = useState<Cat>('whole')
  const cats = [...CATS.filter((c) => c.stage === 'form' && c.id !== 'stem'), ...CATS.filter((c) => c.stage === 'tool'), ...(opened ? CATS.filter((c) => c.id === 'stem') : [])]
  const cat = cats.some((c) => c.id === catNow) ? catNow : 'whole'
  const stage = CATS.find((c) => c.id === cat)?.stage ?? 'form'
  const openGlyph = (char: string) => { setOpen(char); setSel(null); setCat('stem') }
  const closeGlyph = () => { setOpen(null); setSel(null); if (cat === 'stem') setCat('whole') }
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
      const m = makeGlyph(raw, bends, thick / 100, gap, mode, st, minGapU / 1000, front)
      return [{ char, ink: inkOf(m.stems, m.cuts, gap, look) }]
    })
  }, [drawOpen, avg, bends, gap, mode, st, look, minGapU, front])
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
  const infoShots = useMemo(() => {
    if (!infoKnob || !avg || !infoKnob.sample) return []
    const raw = avg.get(infoKnob.sample)
    if (!raw) return []
    const base = applyEdits(raw, effOf(infoKnob.sample))
    const def = PLAIN_STYLE[infoKnob.id] as number
    const vals = [infoKnob.min / infoKnob.scale, def, infoKnob.max / infoKnob.scale].filter((v, i, all) => all.indexOf(v) === i)
    return vals.map((v) => {
      const s2: GlyphStyle = { ...st, [infoKnob.id]: v, ...(infoKnob.id === 'nibAngle' && !st.nib ? { nib: 0.6 } : {}) }
      const m = makeGlyph(base, used, thick / 100, gap, mode, s2, minGapU / 1000, front)
      return { v, def: v === def, ink: inkOf(m.stems, m.cuts, gap, { end: s2.end, rough: s2.rough, bleed: s2.bleed, serif: s2.serif, corner: s2.corner }) }
    })
  }, [infoKnob, avg, effOf, st, used, gap, mode, minGapU, front])
  const knobRange = (id: keyof GlyphStyle) => {
    const k = KNOBS.find((x) => x.id === id)!
    const v = st[id] as number
    return <Field key={id} as="div" label={<span className={styles.knobLabel}>{k.label}{k.info && <Button variant="ghost" size="icon-md" className={styles.infoBtn} aria-label={`${k.label} 설명`} onClick={() => setInfo(id)} data-testid={`stem-info-${k.tid}`}><Info aria-hidden="true" /></Button>}</span>} value={k.show(v)}>
      <LabRange onActive={setBusy} min={k.min} max={k.max} value={v * k.scale} detents={[(PLAIN_STYLE[id] as number) * k.scale, ...(k.marks ?? [])]} onValue={(x) => setSt({ ...st, [id]: x / k.scale })} aria-label={k.label} data-testid={`stem-${k.tid}`} />
    </Field>
  }
  /** 휠 줄 밑 작은 값: 지금 고른 것 */
  const catDetail = (id: Cat): string => {
    const knob = (k: keyof GlyphStyle) => KNOBS.find((x) => x.id === k)!.show(st[k] as number)
    switch (id) {
      case 'brush': return source === 'mine' ? '직접 그은 획' : spectrumLabel(spec)
      case 'pen': return PENS.find((x) => x.id === penOf(st))?.label ?? ''
      case 'whole': return st.slant ? '바뀜' : knob('width')
      case 'vowel': return st.beam || st.beam2 || st.beamGap || st.pillar ? '바뀜' : '그대로'
      case 'jong': return knob('jong')
      case 'split': return st.splitX || st.splitY || st.cho !== 1 || st.ju !== 1 || st.jong !== 1 || st.choX || st.choY || st.waist || st.double ? '바뀜' : '그대로'
      case 'ends': return SERIFS.find((e) => e.id === st.serif)?.label ?? ''
      case 'cut': return [mode === 'cut' && '흰 선', minGapU > 0 && `최소 ${Math.round(minGapU)}u`].filter(Boolean).join(' · ') || '안 함'
      case 'set': return dots ? `${GRIDS.find((g) => g.id === gridKind)?.label} ${Math.round(dots)}u` : track || lead !== 1.3 ? '바뀜' : '그대로'
      case 'stem': return opened ? `「${opened.char}」` : ''
      default: return knob(id as keyof GlyphStyle)
    }
  }
  /** 이 분류만 처음 값으로(하니무스 12-15 「섹션 안 설정 초기화 단추」) */
  const catInfo = CATS.find((c) => c.id === cat)
  const isDefault = (): boolean => {
    if (cat === 'brush') return source === 'preset' && spec === 0 && seed === 0 && mineK === 1
    if (cat === 'cut') return mode === 'keep' && gapU === 20 && minGapU === 20 && front === 'vowel'
    if (cat === 'set') return track === 0 && lead === 1.3 && dots === 0 && dotStep === 50
    if (cat === 'stem') return Object.keys(ownEdits).length === 0
    return (catInfo?.keys ?? []).every((k) => st[k] === PLAIN_STYLE[k])
  }
  const resetCat = () => {
    if (cat === 'brush') { setSource('preset'); setSpec(0); setSeed(0); setMineK(1); return }
    if (cat === 'set') { setTrack(0); setLead(1.3); setDots(0); setDotStep(50); setGridKind('square'); setSnap(1); return }
    if (cat === 'stem') { clearCurEdits(); setSel(null); return }
    const next = { ...st }
    for (const k of catInfo?.keys ?? []) (next as Record<string, unknown>)[k] = PLAIN_STYLE[k]
    if (cat === 'cut') { setMode('keep'); setGapU(20); setMinGapU(20); setFront('vowel'); return }
    setSt(next)
  }
  const pane = (): ReactNode => {
    switch (cat) {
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
          <Field as="div" label="세기" value={`${Math.round(mineK * 100)}%`}>
            <LabRange onActive={setBusy} min={0} max={100} value={mineK * 100} detents={[100, 50]} onValue={(x) => setMineK(x / 100)} aria-label="내 획 세기" data-testid="stem-mine-k" />
          </Field>
        </div>}
      </>
      case 'pen': {
        // 획 대비 · 질감은 펜 안(하니무스 12-15): 납작 촉은 촉이 곧 대비라 따로 막대 없음. 판 안 여러 쪽, 한 쪽씩 딱 걸림
        const pen = penOf(st)
        return <>
          <div className={styles.snapPage} data-testid="stem-pen-page-1">
            <div className={styles.penTiles} role="radiogroup" aria-label="펜">
              {PENS.map((x) => <Pressable key={x.id} role="radio" aria-checked={pen === x.id} className={styles.endTile} data-on={pen === x.id || undefined}
                onClick={() => { if (st.nib) setLastNib(st.nib); const next = withPen(st, x.id, st.nib || lastNib); setSt(x.id === 'nib' ? { ...next, contrast: 0 } : next) }} data-testid={`stem-pen-${x.id}`}>
                <svg viewBox="0 0 80 48" aria-hidden="true"><path d={x.path} fill="currentColor" /></svg>
                <span>{x.label}</span>
              </Pressable>)}
            </div>
            {pen === 'pointed' && knobRange('sharp')}
            {pen === 'nib' && <>{knobRange('nib')}{knobRange('nibAngle')}</>}
            {pen !== 'nib' && pen !== 'pointed' && knobRange('contrast')}
          </div>
          {pen !== 'nib' && <div className={styles.snapPage} data-testid="stem-pen-page-2">
            {pen === 'pointed' && knobRange('contrast')}
            {knobRange('corner')}
          </div>}
          <div className={styles.snapPage} data-testid="stem-pen-page-texture">{knobRange('rough')}{knobRange('bleed')}</div>
        </>
      }
      case 'ends': return <>
        <div className={styles.penTiles} role="radiogroup" aria-label="부리">
          {SERIFS.map((e) => <Pressable key={e.id} role="radio" aria-checked={st.serif === e.id} className={styles.endTile} data-on={st.serif === e.id || undefined}
            onClick={() => setSt({ ...st, serif: e.id })} data-testid={`stem-serif-${e.id}`}>
            <svg viewBox="0 0 72 48" aria-hidden="true"><path d={e.path} fill="currentColor" /></svg>
            <span>{e.label}</span>
          </Pressable>)}
        </div>
      </>
      case 'whole': return <>{knobRange('width')}{knobRange('slant')}</>
      case 'jong': return knobRange('jong')
      case 'split': return <>
        {/* 자소 한 칸(하니무스 12-15 「쌍닿자 · 닿자 자리를 휠에 따로 둘 필요 없음」): 나눔 | 닿자 자리, 쌍닿자 글자가 있을 때만 쌍닿자 막대 */}
        {/* 세 쪽: 나눔 패드 · 닿자 자리 패드 · 막대, 판 안에서 위아래로 넘기면 한 쪽씩 딱 걸림(하니무스 12-15 「네모 너무 작다 · 스냅되는 스크롤」) */}
        <div className={styles.snapPage} data-testid="stem-split-page-pads">
          {/* 함께 · 따로(옛 「엮어서 나눔 · 따로 크기」) = 위 탭(하니무스 12-15) */}
          <ChoiceGroup variant="segment" aria-label="나눔 방식">
            <ChoiceItem checked={splitLock} onClick={() => setSplitLock(true)} data-testid="stem-split-lock">함께</ChoiceItem>
            <ChoiceItem checked={!splitLock} onClick={() => setSplitLock(false)} data-testid="stem-split-free">따로</ChoiceItem>
          </ChoiceGroup>
          {splitLock
            ? <BalancePad x={st.splitX} y={st.splitY} onActive={setBusy} onChange={(x, y) => setSt({ ...st, splitX: x, splitY: y })} />
            : <>{knobRange('cho')}{knobRange('ju')}{knobRange('jong')}</>}
          <span className={styles.padCap}>나눔</span>
        </div>
        <div className={styles.snapPage} data-testid="stem-split-page-offset">
          <OffsetPad x={st.choX} y={st.choY} max={60} onActive={setBusy} onChange={(x, y) => setSt({ ...st, choX: x, choY: y })} />
          <span className={styles.padCap}>닿자 자리</span>
        </div>
        <div className={styles.snapPage} data-testid="stem-split-page-bars">{knobRange('waist')}{hasTwin && knobRange('double')}</div>
      </>
      case 'vowel': return <>
        {/* 보 하나(ㅐ) · 보 둘(ㅒ) 따로(하니무스 12-15) — 기둥 대비 · 맞춤은 함께 */}
        <ChoiceGroup variant="segment" aria-label="홀자 꼴">
          <ChoiceItem checked={!vowelTwo} onClick={() => setVowelTwo(false)} data-testid="stem-vowel-one">ㅐ 보 하나</ChoiceItem>
          <ChoiceItem checked={vowelTwo} onClick={() => setVowelTwo(true)} data-testid="stem-vowel-two">ㅒ 보 둘</ChoiceItem>
        </ChoiceGroup>
        <div className={styles.vowelRow}>
        {/* 짧은 기둥 한 번에 맞추기: 위 · 가운데 · 아래(길이는 그대로) */}
        <div className={styles.alignCol} role="group" aria-label="짧은 기둥 맞춤">
          {([[-1, '위 맞춤', AlignVerticalJustifyStart], [0, '가운데 맞춤', AlignVerticalJustifyCenter], [1, '아래 맞춤', AlignVerticalJustifyEnd]] as const).map(([a, label, Icon]) =>
            <Button key={a} variant={st.pillar && Math.abs(st.pillarAlign - a) < 0.05 ? 'secondary' : 'ghost'} size="icon" aria-label={label} aria-pressed={!!st.pillar && Math.abs(st.pillarAlign - a) < 0.05}
              onClick={() => setSt({ ...st, pillar: st.pillar || 0.15, pillarAlign: a })} data-testid={`stem-pillar-align-${a}`}><Icon aria-hidden="true" /></Button>)}
        </div>
        <VowelPad two={vowelTwo} beam={vowelTwo ? st.beam2 : st.beam} gap={st.beamGap} pillar={st.pillar} align={st.pillarAlign} pMax={0.35} onActive={setBusy}
          onChange={(v) => setSt(vowelTwo ? { ...st, beam2: v.beam, beamGap: v.gap, pillar: v.pillar, pillarAlign: v.align } : { ...st, beam: v.beam, pillar: v.pillar, pillarAlign: v.align })} />
        </div>
      </>
      case 'cut': return <>
        {/* 두 경우를 나란히: ① 원래 붙은 자소 = 흰 선 ② 굵기 · 레이아웃으로 가까워진 획 = 최소 틈(하니무스 12-15, 안쪽 모서리 파기는 뺌) */}
        <Field label="붙은 자소 · 흰 선">
          <ChoiceGroup variant="segment" aria-label="붙은 자소 흰 선">
            {TOUCH.map((t) => <ChoiceItem key={t.mode} checked={mode === t.mode} onClick={() => setMode(t.mode)} data-testid={`stem-touch-${t.mode}`}>{t.label}</ChoiceItem>)}
          </ChoiceGroup>
        </Field>
        {mode === 'cut' && <ChoiceGroup variant="segment" aria-label="앞에 오는 쪽">
          <ChoiceItem checked={front === 'vowel'} onClick={() => setFront('vowel')} data-testid="stem-front-vowel">홀자가 앞</ChoiceItem>
          <ChoiceItem checked={front === 'cons'} onClick={() => setFront('cons')} data-testid="stem-front-cons">닿자가 앞</ChoiceItem>
        </ChoiceGroup>}
        {mode === 'cut' && <Field label="흰 선 굵기" value={`${Math.round(gapU)}u`}>
          <LabRange onActive={setBusy} min={0} max={60} value={gapU} detents={[20]} onValue={setGapU} aria-label="흰 선 굵기" data-testid="stem-gap" />
        </Field>}
        <Field label="가까워진 획 · 최소 틈" value={minGapU > 0 ? `${Math.round(minGapU)}u` : '끔'}>
          <LabRange onActive={setBusy} min={0} max={60} value={minGapU} detents={[0, 20]} onValue={setMinGapU} aria-label="최소 틈" data-testid="stem-min-gap" />
        </Field>
      </>
      case 'set': return <>
        {/* 자간 · 줄 높이는 문장 보기에서만 먹으니 그때만(칸 보기에선 그리드만) */}
        {view === 'line' && <><Field as="div" label={noteLabel('track')} value={`${Math.round(track) > 0 ? '+' : ''}${Math.round(track)}u`}>
          <LabRange onActive={setBusy} min={-100} max={200} value={track} detents={[0]} onValue={setTrack} aria-label="자간" data-testid="stem-track" />
        </Field>
        <Field as="div" label={noteLabel('lead')} value={`${Math.round(lead * 100)}%`}>
          <LabRange onActive={setBusy} min={100} max={200} value={lead * 100} detents={[130, 100, 150, 200]} onValue={(x) => setLead(x / 100)} aria-label="줄 높이" data-testid="stem-lead" />
        </Field></>}
        <Field label="그리드">
          <ChoiceGroup variant="segment" aria-label="그리드">
            <ChoiceItem checked={!dots} onClick={() => setDots(0)} data-testid="stem-bg-none">없음</ChoiceItem>
            {GRIDS.map((g) => <ChoiceItem key={g.id} checked={!!dots && gridKind === g.id} onClick={() => { setGridKind(g.id); setDots(dotStep) }} data-testid={`stem-grid-${g.id}`}>{g.label}</ChoiceItem>)}
          </ChoiceGroup>
        </Field>
        {!!dots && <>
          <Field as="div" label="칸 크기" value={`${Math.round(dotStep)}u`}>
            <LabRange onActive={setBusy} min={20} max={125} value={dotStep} detents={[50, 25, 100, 125]} onValue={(x) => { setDotStep(x); setDots(x) }} aria-label="칸 크기" data-testid="stem-dot-step" />
          </Field>
          <Field as="div" label="세기" value={`${Math.round(snap * 100)}%`}>
            <LabRange onActive={setBusy} min={0} max={100} value={snap * 100} detents={[0, 50, 100]} onValue={(x) => setSnap(x / 100)} aria-label="그리드 세기" data-testid="stem-snap" />
          </Field>
        </>}
      </>
      case 'stem': return <>
        {openCho && <Field label="닿자 줄기 범위">
          <ChoiceGroup variant="segment" aria-label="닿자 줄기 범위" className={styles.scopes}>
            <ChoiceItem checked={scope === 'glyph'} onClick={() => setScope('glyph')} data-testid="stem-scope-glyph">「{opened?.char}」만</ChoiceItem>
            <ChoiceItem checked={scope === 'same'} onClick={() => setScope('same')} data-testid="stem-scope-same">{openCho} 모두</ChoiceItem>
            <ChoiceItem checked={scope === 'family'} onClick={() => setScope('family')} data-testid="stem-scope-family">{familyOf(openCho).join(' ')}</ChoiceItem>
          </ChoiceGroup>
        </Field>}
        {cur && sel != null
          ? <Field label={`줄기 두께 · ${selStem?.name ?? ''}`} value={`${Math.round(cur.k * 100)}%`}>
            <LabRange onActive={setBusy} min={50} max={200} value={cur.k * 100} detents={[100]} onValue={(x) => setCurEdit(sel, { ...cur, k: x / 100 })} aria-label="줄기 두께" data-testid="stem-edit-thick" />
          </Field>
          : <p className={styles.paneNote}>글자에서 줄기를 누르세요</p>}
        <div className={styles.actions}>
          <Button onClick={closeGlyph} data-testid="stem-edit-close"><Check aria-hidden="true" />다 고쳤어요</Button>
        </div>
      </>
    }
  }

  return <section className={styles.board} aria-label={stage === 'tool' ? '도구' : '형태'}>
    <div className={styles.previewWrap}>
    {/* 보기 조작은 미리보기 모서리 작은 아이콘(하니무스 12-15 「한 줄을 늘 차지할 필요 없다」), 글자 넣기는 누를 때만 펼침 */}
    {!opened && <div className={styles.viewTools} data-testid="stem-view-tools">
      {typing && <Input autoFocus value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') setTyping(false) }} aria-label="글자 넣기" className={styles.textInput} data-testid="stem-text" />}
      <Button variant={typing ? 'default' : 'outline'} size="icon" onClick={() => setTyping((t) => !t)} aria-label={typing ? '글자 넣기 닫기' : '글자 넣기'} aria-pressed={typing} data-testid="stem-text-open">{typing ? <Check aria-hidden="true" /> : <Type aria-hidden="true" />}</Button>
      <Button variant="outline" size="icon" onClick={() => setText(rollSentence(avg ? (c) => avg.has(c) : undefined))} aria-label="다른 문장" data-testid="stem-text-dice"><Dices aria-hidden="true" /></Button>
      <Button variant="outline" size="icon" onClick={() => setView(view === 'cells' ? 'line' : 'cells')} aria-label={view === 'cells' ? '문장으로 보기' : '칸으로 보기'} data-testid={view === 'cells' ? 'stem-view-line' : 'stem-view-cells'}>{view === 'cells' ? <AlignLeft aria-hidden="true" /> : <LayoutGrid aria-hidden="true" />}</Button>
    </div>}
    <div className={styles.preview}>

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
          : <div className={styles.line} data-testid="stem-line" aria-busy={!avg} style={{ rowGap: lineGap }}>
            {glyphs.map((g, at) => 'space' in g
              ? <span key={`s-${at}`} className={styles.lineSpace} />
              : <Pressable key={`${g.char}-${at}`} className={styles.lineGlyph} disabled={!g.made} onClick={() => openGlyph(g.char)} aria-label={g.char}>
                <Glyph ink={inkOfGlyph.get(g.char)} box={`${(500 - adv / 2).toFixed(1)} ${ext.y0.toFixed(1)} ${adv.toFixed(1)} ${lineH.toFixed(1)}`} width={Math.max(4, LINE * adv / lineH)} height={LINE} dots={dots} grid={gridLook} char={g.char} />
              </Pressable>)}
          </div>}
      {!opened && missing > 0 && <span className={styles.previewNote}>흐린 {missing}자는 아직 못 그려요</span>}
    </div>
    </div>
    {/* 굵기는 미리보기와 아래 조작 판 사이에 따로, 낮게(하니무스 12-15) */}
    <ChoiceGroup variant="segment" aria-label="평균 글자 굵기" className={styles.weights} data-testid="stem-viewbar">
      {WEIGHTS.map((w) => <ChoiceItem key={w} checked={weight === w} onClick={() => setWeight(w)} data-testid={`stem-weight-${w}`}>{w}</ChoiceItem>)}
    </ChoiceGroup>
    <div className={styles.dock}>
      <div className={styles.railCol}>
        <span className={styles.stageName} data-testid="stem-stage">{stage === 'tool' ? '도구' : '형태'}</span>
        <WheelPicker className={styles.rail} aria-label="분류" data-testid="stem-rail"
          items={cats.map((c, i) => ({ id: c.id, label: i > 0 && c.stage !== cats[i - 1].stage ? `${c.stage === 'tool' ? '도구' : '형태'} · ${c.label}` : c.label, detail: catDetail(c.id) }))}
          value={Math.max(0, cats.findIndex((c) => c.id === cat))} onValueChange={(i) => setCat(cats[i].id)} />
      </div>
      <div className={styles.pane} data-testid={`stem-pane-${cat}`}>
        <div className={styles.paneBody} data-top={cat === 'pen' || cat === 'ends' || cat === 'brush' || cat === 'cut' || cat === 'split' || cat === 'vowel' || undefined} data-tight={cat === 'split' || cat === 'pen' || undefined}>{pane()}</div>
        <div className={styles.paneFoot}>
          <Button variant="ghost" size="sm" className={styles.reset} disabled={isDefault()} onClick={resetCat} data-testid="stem-cat-reset"><RotateCcw aria-hidden="true" />{catInfo?.label ?? ''} 처음으로</Button>
        </div>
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
    <Dialog open={!!(infoKnob || infoNote)} onOpenChange={(o) => { if (!o) setInfo(null) }}>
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
