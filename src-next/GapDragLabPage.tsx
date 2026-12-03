import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { SvgRenderer } from '../src/renderers/SvgRenderer'
import { useEffectiveGlobalStyle } from '../src/stores/globalStyleStore'
import { useJamoStore } from '../src/stores/jamoStore'
import { mergePadding, useLayoutStore } from '../src/stores/layoutStore'
import type { BoxConfig, LayoutType, Part } from '../src/types'
import { decomposeSyllable } from '../src/utils/hangulUtils'
import { useContextPlacement } from './notoModel'
import { EDIT_COLOR } from './editColors'
import { Button } from './components/ui/button'
import { Field, RangeBar } from './components/ui/range'
import { Switch } from './components/ui/switch'
import { Pressable } from './components/ui/pressable'
import { Input } from './components/ui/input'
import { BAR_KEY, BOGAP_KEY, GAP_FLOOR, KGAP_KEY, KKOKJI_KEY, SEAMS_OF, type LayoutSeams, clampMove, faceKey, movesHere, movesOf, offsetKey, shapedBoxes } from './gapDrag'
import type { Face, Grip, GlyphAtStart, Offsets, Shape } from './gapDrag'
import { applyClay } from './gapDragClay'
import { haloPlacementOf } from './haloPlacement'
import { PART_INK, pairGapsOf, innerGapsOf, kkokjiGapsOf, kkokjiOf, distToFace, distToFaceFull, distToGap, gapAreaD, glyphInkOf, partNear, polylineD } from './gapDragInk'
import type { GlyphInk } from './gapDragInk'

/**
 * 틈 · 면 끌기 실험실(프로토타입). 칸은 안 보이고 글자 위에서 한 손가락으로:
 * ① 틈 잡고 끌기 = 양쪽 면이 같이(틈 그대로) ② 면 하나 끌기 = 그 면만 ③ 면이 만나는 점 = 두 이음을 같이.
 * 끈 양은 같은 짜임 전체에 「차이로」 더한다. 틈 최소(엔진 틈 바닥)에 닿으면 멈추고 그 틈을 빨갛게 잠깐 보인다.
 * 화면 규칙: 프로젝트 파일 `study/screen-plan/three-cell-dot/프로토타입-화면규칙.md`(고양이, 하니무스 2026-12-03).
 * 자동 보정(흐림 선 · 틈 규칙)은 잇지 않는다 — 모델 칸 + 끈 양 그대로 렌더러에 넣는다. 저장 없음.
 */

const CHARS = ['가', '곡', '각', '곽', '사', '속', '삭', '솩'] as const
/**
 * 랜덤: 여섯 짜임(옆 · 아래 · 섞임 × 받침 없음 · 있음)이 하나씩 다 나오게 고르고, 두 자는 아무 짜임이나(하니무스 2026-12-03 20:11 「랜덤 버튼을 넣어줘. 레이아웃은 다 보이게」).
 * 홀자 번호(유니코드 중성 순서): 세로 ㅏ~ㅖ · ㅣ, 가로 ㅗ ㅛ ㅜ ㅠ ㅡ, 섞임 ㅘ ㅙ ㅚ ㅝ ㅞ ㅟ ㅢ.
 */
const VOWELS = { side: [0, 1, 2, 3, 4, 5, 6, 7, 20], under: [8, 12, 13, 17, 18], mixed: [9, 10, 11, 14, 15, 16, 19] } as const
const pickOf = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]
const syllableOf = (vowels: readonly number[], jong: boolean) => String.fromCharCode(0xac00 + (Math.floor(Math.random() * 19) * 21 + pickOf(vowels)) * 28 + (jong ? 1 + Math.floor(Math.random() * 27) : 0))
function randomChars(): string {
  const groups = [VOWELS.side, VOWELS.under, VOWELS.mixed]
  const out = new Set<string>()
  for (const jong of [false, true]) for (const vowels of groups) out.add(syllableOf(vowels, jong))
  while (out.size < 8) out.add(syllableOf(pickOf(groups), Math.random() < 0.5))
  return [...out].join('')
}

/** 직접 넣은 글(한글 음절만, 겹치지 않게, 여덟 자까지). 비면 기본 여덟 글자. */
const charsOf = (text: string): readonly string[] => {
  const got = [...new Set([...text].filter((c) => c >= '가' && c <= '힣'))].slice(0, 8)
  return got.length ? got : CHARS
}
const BIG = 260
const SMALL = 76
const BLUE = EDIT_COLOR.editSelect
const RED = EDIT_COLOR.destructive
const FLASH_MS = 700
const KNOT_HIT = 7 // 점 둘레
const SNAP = 16 // 아무것도 안 맞으면 이 안의 가장 가까운 것에 붙는다

const PRISTINE: Shape = { offsets: {}, jamo: 1, gapScale: 1 }

interface Measured { layout: LayoutType; ink: GlyphInk; boxes: Partial<Record<Part, BoxConfig>>; offsets: Offsets; pristine: boolean }
/** 잉크 쌍 거리는 필요할 때만(끌기 시작 · 끄는 동안 · 최소 틈 바꿀 때) 잰다. */
const pairCache = new WeakMap<Measured, Record<string, number>>()
const pairsOf = (m: Measured) => { let got = pairCache.get(m); if (!got) { got = { ...pairGapsOf(m.ink.masks), ...innerGapsOf(m.ink.masks) }; pairCache.set(m, got) } return got }
/** `pins` = 끌기 시작 때 큰 글자의 점 자리 + 그 뒤 면이 간 만큼(끄는 동안 점은 다시 재지 않는다). */
type Highlight = { grip: Grip | null; flash: string | null; layouts: readonly LayoutType[]; origin: LayoutType | null; pins?: Readonly<Record<string, [number, number]>> }

const partColorOf = (source: { part: Part }) => PART_INK[source.part]

/** 엔진 칸(자동 보정 없음) + 끈 양으로 그린 글자 하나. 그린 뒤 잉크를 재서 올려 준다. */
const InkGlyph = memo(function InkGlyph({ char, size, shape, baseGap, showBoxes, onMeasure, overlay, svgRef, clay, active, halo }: {
  char: string
  size: number
  shape: Shape
  baseGap?: Readonly<Record<string, number>>
  showBoxes?: boolean
  onMeasure?: (char: string, measured: Measured) => void
  overlay?: (ink: GlyphInk | null, layout: LayoutType, boxes: Partial<Record<Part, BoxConfig>> | undefined) => ReactNode
  svgRef?: React.RefObject<SVGSVGElement | null>
  /** 찰흙 밀기: 켬 · 최소 틈 · 그 글자 처음(아무것도 안 끈) 잉크 쌍 거리. 처음 거리가 없으면 안 누른다. */
  clay?: { on: boolean; minGap: number; rest?: Readonly<Record<string, number>> }
  /** 끄는 중 같이 바뀌는 짜임. 여기 든 글자는 시도마다 꼭 다시 잰다(칸이 앞 시도와 같아도 — 안 재면 되돌릴 시도가 통과로 남는다). */
  active?: readonly LayoutType[]
  /** 끈 칸 위에 흐림 선(제품 자동 보정, `haloPlacementOf`)을 다시 입힌다 — 보정이 끈 양을 얼마나 지우나 재는 실험(부엉이 12-03 23:20 주문). */
  halo?: boolean
}) {
  const choseong = useJamoStore((state) => state.choseong)
  const jungseong = useJamoStore((state) => state.jungseong)
  const jongseong = useJamoStore((state) => state.jongseong)
  const schemas = useLayoutStore((state) => state.layoutSchemas)
  const globalPadding = useLayoutStore((state) => state.globalPadding)
  const paddingOverrides = useLayoutStore((state) => state.paddingOverrides)
  const syllable = useMemo(() => decomposeSyllable(char, choseong, jungseong, jongseong), [char, choseong, jungseong, jongseong])
  const layout = syllable.layoutType
  const style = useEffectiveGlobalStyle(layout)
  const schema = useMemo(() => {
    const padding = mergePadding(globalPadding, paddingOverrides[layout])
    return { ...schemas[layout], padding, designBodyPadding: padding }
  }, [schemas, globalPadding, paddingOverrides, layout])
  const { placement } = useContextPlacement(syllable, schema, style)
  // 칸이 안 바뀐 글자(다른 짜임)는 같은 객체를 그대로 — 끌 때마다 모든 글자를 다시 재고 누르던 것이 버벅임의 큰 몫(하니무스 12-03 21:40 「버벅거리고 셈이 오래 걸려」).
  const lastBoxes = useRef<{ key: string; boxes: Partial<Record<Part, BoxConfig>> } | null>(null)
  const boxes = useMemo(() => {
    if (placement.kind !== 'boxes') return undefined
    const shaped = shapedBoxes(placement.boxes, layout, shape, baseGap)
    const corrected = halo ? haloPlacementOf(syllable, { kind: 'boxes', boxes: shaped as Record<Part, BoxConfig> }, style, 1 - (schema.padding?.right ?? 0)) : null
    const next = corrected?.kind === 'boxes' ? corrected.boxes : shaped
    const key = JSON.stringify(next)
    if (lastBoxes.current?.key === key) return lastBoxes.current.boxes
    lastBoxes.current = { key, boxes: next }
    return next
  }, [placement, layout, shape, baseGap, halo, syllable, style, schema])
  const shapeNow = useRef(shape)
  const track = active?.includes(layout) ? shape : null
  shapeNow.current = shape
  const ownRef = useRef<SVGSVGElement | null>(null)
  const ref = svgRef ?? ownRef
  const [ink, setInk] = useState<GlyphInk | null>(null)
  useLayoutEffect(() => {
    const def = SEAMS_OF[layout]
    if (!ref.current || !boxes || !def) return
    const rest = clay?.rest
    const floorOf = (a: Part, b: Part) => Math.min(clay?.minGap ?? 0, rest?.[`${a}|${b}`] ?? rest?.[`${b}|${a}`] ?? Infinity)
    const masks = applyClay(ref.current, layout, def, boxes, floorOf, !!clay?.on && !!rest)
    const measured = glyphInkOf(masks, def)
    setInk(measured)
    onMeasure?.(char, { layout, ink: measured, boxes, offsets: shapeNow.current.offsets, pristine: shapeNow.current === PRISTINE })
  }, [boxes, layout, char, onMeasure, ref, clay, track])
  if (placement.kind !== 'boxes') return <div style={{ width: size, height: size }} />
  return (
    <SvgRenderer
      svgRef={ref}
      syllable={syllable}
      boxes={boxes}
      size={size}
      globalStyle={style}
      overflow="visible"
      clipGlyphs={false}
      strokeColorOf={partColorOf}
    >
      {overlay && <g pointerEvents="none">{showBoxes && boxes && boxOutlines(boxes)}{overlay(ink, layout, boxes)}</g>}
    </SvgRenderer>
  )
})

/** 「칸 보기」: 칸 테두리만 옅은 점선(배우는 사람용). */
function boxOutlines(boxes: Partial<Record<Part, BoxConfig>>): ReactNode {
  return Object.entries(boxes).map(([part, b]) => b && <rect key={`box-${part}`} x={b.x * 100} y={b.y * 100} width={b.width * 100} height={b.height * 100} fill="none" stroke={EDIT_COLOR.text5} strokeWidth={0.6} strokeDasharray="2 1.5" />)
}

/** 지금 잡은 것 · 멈춘 틈을 그 글자 위에 그린다. `rest`는 평소 모습(옅은 면 선 · 점)까지 그릴지. */
function marks(ink: GlyphInk | null, layout: LayoutType, hl: Highlight, rest: boolean, unit: number, mode: Mode): ReactNode {
  if (!ink) return null
  const def = SEAMS_OF[layout]
  if (!def) return null
  const out: ReactNode[] = []
  const tied = hl.layouts.includes(layout)
  const grip = tied ? hl.grip : null
  const sameKey = (face: Face) => !hl.origin || offsetKey(hl.origin, face) === offsetKey(layout, face)
  const gapsOn = new Set<string>()
  if (grip?.kind === 'seam' && sameKey(grip.seam.a[0])) gapsOn.add(grip.seam.id)
  if (grip?.kind === 'knot') for (const seam of grip.seams) gapsOn.add(seam.id)
  const onD = [...gapsOn].map((id) => ink.seams[id]).filter(Boolean).map(gapAreaD).join('')
  if (onD) out.push(<path key="g" d={onD} fill={BLUE} opacity={0.45} />)
  if (tied && hl.flash && ink.seams[hl.flash]) out.push(<path key="flash" d={gapAreaD(ink.seams[hl.flash])} fill={RED} opacity={0.85} />)
  // 평소 틈은 한 path로 — 두 틈이 겹치는 자리(각의 ㄱ 아래)가 두 번 칠해져 진해지지 않게.
  if (rest && !grip && mode === 'gap') out.push(<path key="rg" d={Object.values(ink.seams).map(gapAreaD).join('')} fill={BLUE} opacity={0.14} />)
  if (rest && !grip && mode === 'face') {
    for (const face of Object.values(ink.faces)) for (const [i, piece] of face.near.entries()) {
      out.push(<path key={`r-${faceKey(face.face)}-${i}`} d={polylineD(piece)} fill="none" stroke={BLUE} strokeOpacity={0.6} strokeWidth={1.3 * unit} strokeLinecap="round" strokeLinejoin="round" />)
    }
  }
  if (grip?.kind === 'face' && sameKey(grip.face)) {
    const face = ink.faces[faceKey(grip.face)]
    if (face) for (const [i, piece] of face.full.entries()) out.push(<path key={`f-${i}`} d={polylineD(piece)} fill="none" stroke={BLUE} strokeWidth={2.4 * unit} strokeLinecap="round" strokeLinejoin="round" />)
  }
  if (rest && mode === 'gap') for (const knot of def.knots) {
    // 끄는 동안 점은 잉크를 다시 재지 않고 시작 자리 + 면이 간 만큼만 간다. 잉크로 다시 재면 대각선으로 끌 때 다른 점이 틈 모양 따라 튀었다
    // (하니무스 2026-12-03 19:50 「파란 점 잡고 끌면 하얀 점이 달달 떨려」 · 19:52 「대각선으로 끌 때」).
    const pos = hl.pins?.[knot.id] ?? knotAt(ink, knot.seams)
    if (!pos) continue
    const on = grip?.kind === 'knot' && grip.knot.id === knot.id
    out.push(<circle key={`k-${knot.id}`} cx={pos[0]} cy={pos[1]} r={on ? 3.2 : 2.4} fill={on ? BLUE : EDIT_COLOR.surface} stroke={on ? BLUE : EDIT_COLOR.text5} strokeWidth={0.8} />)
  }
  return out
}

function knotAt(ink: GlyphInk, seams: readonly string[]): [number, number] | null {
  const found = seams.map((id) => ink.seams[id]).filter(Boolean)
  const v = found.find((s) => s.seam.axis === 'x'), h = found.find((s) => s.seam.axis === 'y')
  if (!v || !h) return null
  // 두 틈이 만나는 자리 둘레만 본다. 전에는 세로 틈 전체 줄의 평균 x를 써서, 다른 점을 끌어 세로 틈 아래 끝(ㅏ 밑)이 늘고 줄 때마다
  // 이 점도 왔다 갔다 했다(하니무스 2026-12-03 19:50 「파란 점 잡고 끌면 하얀 점이 달달 떨려」).
  const nearest = <T extends { at: number }>(rows: readonly T[], at: number) => rows.reduce((best, row) => (Math.abs(row.at - at) < Math.abs(best.at - at) ? row : best), rows[0])
  const mid = (row: { from: number; to: number }) => (row.from + row.to) / 2
  const y0 = mid(nearest(h.rows, v.center))
  const local = v.rows.filter((row) => Math.abs(row.at - y0) <= 3).map(mid).sort((a, b) => a - b)
  const x = local.length ? local[local.length >> 1] : v.center
  return [x, mid(nearest(h.rows, x))]
}

/** 잡기 방식(하단 고정 단추). 틈 = 틈 · 점(선 둘), 면 = 면 하나. 하니무스 2026-12-03 「틈을 잡으려다 면이, 면을 잡으려다 틈이 잡힌다」. */
type Mode = 'gap' | 'face'

/** 누른 자리 → 잡을 것. 고른 방식 것만 잡는다. 틈: 점 → 틈(가까운 것에 붙기). 면: 잉크 위면 그 자소의 면 → 가까운 면. */
/** ㅗ 통째로 옮길 때 같이 가는 가로 틈. */
const OBLOCK: Partial<Record<LayoutType, readonly string[]>> = {
  'choseong-jungseong-horizontal-jongseong': ['h0', 'h'],
  'choseong-jungseong-mixed-jongseong': ['h0', 'h', 'hV'],
}

/**
 * 섞임(곽 · 솩): ㅏ 왼쪽 세로 틈 둘(닿자|ㅏ · ㅗ|ㅏ)은 같이 간다. ㅏ를 옆으로 끌면 닿자 · ㅗ 오른변이 같이 밀려 너비가 줄고 는다(바깥 벽 그대로) — 가 · 각과 같다.
 * 하니무스 2026-12-03 19:47 「곽에서 ㅘ를 움직이면 닿자 너비도 줄어야 하는 거 아님? 밀려서?」. 전에는 ㅗ|ㅏ 틈이나 아래 점을 잡으면 닿자는 제자리라 닿자|ㅏ 틈만 좁아졌다.
 */
const COLUMN: Partial<Record<LayoutType, readonly string[]>> = { 'choseong-jungseong-mixed-jongseong': ['v', 'v1'], 'choseong-jungseong-mixed': ['v', 'v1'] }
function withColumn(grip: Grip | null, def: LayoutSeams, layout: LayoutType): Grip | null {
  const ids = COLUMN[layout]
  if (!grip || !ids || grip.kind === 'face') return grip
  const has = grip.kind === 'seam' ? [grip.seam.id] : grip.seams.map((seam) => seam.id)
  if (!has.some((id) => ids.includes(id))) return grip
  const all = [...new Set([...has, ...ids])]
  const seams = all.map((id) => def.seams.find((seam) => seam.id === id)!).filter(Boolean)
  if (grip.kind === 'knot') return { ...grip, seams }
  return { kind: 'knot', knot: { id: 'a', seams: all }, seams }
}

/**
 * 섞임(곽 · 솩 · 과): 틈이든 점이든 잡으면 ㅘ가 통째로 간다 — 위아래로 끌면 ㅗ 위 · 아래 틈과 ㅏ 밑 틈이 같이, 옆으로 끌면 ㅏ 왼쪽 두 틈이 같이.
 * 닿자 · 받침은 밀려 커지고 작아지고, 바깥 벽(닿자 꼭대기 · 받침 바닥 · ㅏ 꼭대기)은 그대로. 곡의 「ㅗ 통째로」와 같은 생각(하니무스 2026-12-03 19:39 · 20:38
 * 「국에서 홀자 무게중심 옮기라 했잖아. 혼합에선 왜 그렇게 안 돼 있어?」). 전에는 위 점(닿자 · ㅗ · ㅏ)을 잡으면 ㅗ 위 틈만, 아래 점을 잡으면 ㅗ 아래 틈만 따라가 ㅗ가 늘고 줄었다.
 */
function wholeVowel(grip: Grip | null, def: LayoutSeams, layout: LayoutType): Grip | null {
  if (!grip || grip.kind === 'face' || (layout !== 'choseong-jungseong-mixed-jongseong' && layout !== 'choseong-jungseong-mixed')) return grip
  const ids = def.seams.map((seam) => seam.id)
  return { kind: 'knot', knot: { id: 'w', seams: ids }, seams: [...def.seams] }
}

function gripAt(x: number, y: number, ink: GlyphInk, layout: LayoutType, mode: Mode, pins?: Readonly<Record<string, [number, number]>>): Grip | null {
  const def = SEAMS_OF[layout]
  if (!def) return null
  let best: { grip: Grip; dist: number } | null = null
  const offer = (grip: Grip, dist: number, within: number) => { if (dist <= within && (!best || dist < best.dist)) best = { grip, dist } }
  const pick = () => (best ? (best as { grip: Grip }).grip : null)
  if (mode === 'gap') {
    for (const knot of def.knots) {
      const pos = pins?.[knot.id] ?? knotAt(ink, knot.seams)
      const seams = knot.seams.map((id) => def.seams.find((seam) => seam.id === id)!)
      if (pos) offer({ kind: 'knot', knot, seams }, Math.hypot(x - pos[0], y - pos[1]), KNOT_HIT)
    }
    if (best) return wholeVowel(withColumn(pick(), def, layout), def, layout)
    for (const seam of def.seams) { const s = ink.seams[seam.id]; if (s) offer({ kind: 'seam', seam }, distToGap(x, y, s), SNAP) }
    const got = wholeVowel(withColumn(pick(), def, layout), def, layout)
    // ㅗ가 든 짜임: ㅗ 위 · 아래 가로 틈 어느 쪽을 잡든 ㅗ가 통째로(보 · 꼭지 같이, 두 틈 그대로) 위아래로 간다 — 가 · 각의 세로 틈처럼 홀자를 중심으로 무게가 옮겨 간다(하니무스 2026-12-03 19:39).
    // 섞임(곽 · 솩)은 ㅏ 밑 틈도 같이 둬 받침 위 틈이 다 그대로다.
    if (got?.kind === 'seam' && (got.seam.id === 'h0' || got.seam.id === 'h') && OBLOCK[layout]) {
      const ids = OBLOCK[layout]!
      return { kind: 'knot', knot: { id: 'o', seams: ids }, seams: ids.map((id) => def.seams.find((seam) => seam.id === id)!).filter(Boolean) }
    }
    return got
  }
  const faceGrips = def.seams.flatMap((seam) => ([['a', seam.a], ['b', seam.b]] as const).flatMap(([side, faces]) => faces.map((face): Grip => ({ kind: 'face', seam, face, side }))))
  const onInk = partNear(ink.masks, x, y, 1.5)
  if (onInk) {
    for (const grip of faceGrips) {
      if (grip.kind !== 'face' || grip.face.part !== onInk) continue
      const f = ink.faces[faceKey(grip.face)]
      if (f) offer(grip, distToFaceFull(x, y, f), SNAP)
    }
    if (best) return pick()
  }
  for (const grip of faceGrips) { if (grip.kind !== 'face') continue; const f = ink.faces[faceKey(grip.face)]; if (f) offer(grip, distToFace(x, y, f), SNAP) }
  return pick()
}

const gripName = (grip: Grip | null): string => {
  if (!grip) return ''
  const name: Record<Part, string> = { CH: '첫닿자', JU: '홀자', JU_H: '가로 홀자', JU_V: '세로 홀자', JO: '받침' }
  if (grip.kind === 'knot') return grip.knot.id === 'o' ? 'ㅗ 통째로 — 위 · 아래 틈 그대로' : grip.knot.id === 'w' ? 'ㅘ 통째로 — 틈 그대로, 닿자 · 받침이 밀림' : grip.knot.id === 'a' ? 'ㅏ 옆으로 — 닿자 · ㅗ 너비가 따라 바뀜' : '점 — 두 틈을 같이'
  if (grip.kind === 'seam') return `틈 — ${grip.seam.a.map((f) => name[f.part]).join('·')} | ${grip.seam.b.map((f) => name[f.part]).join('·')}`
  return `면 — ${name[grip.face.part]} ${({ left: '왼쪽', right: '오른쪽', top: '위', bottom: '아래' } as const)[grip.face.edge]}`
}

export function GapDragLabPage() {
  const [shape, setShape] = useState<Shape>(PRISTINE)
  const [minGap, setMinGap] = useState(GAP_FLOOR)
  const [clayOn, setClayOn] = useState(true)
  // 글자마다 처음(아무것도 안 끈) 잉크 쌍 거리 — 찰흙 밀기가 「처음부터 가까운 쌍」은 더 벌리지 않게.
  const [restPairs, setRestPairs] = useState<Record<string, Record<string, number>>>({})
  const clayOf = useMemo(() => {
    const out: Record<string, { on: boolean; minGap: number; rest?: Readonly<Record<string, number>> }> = {}
    for (const char of new Set([...CHARS, ...Object.keys(restPairs)])) out[char] = { on: clayOn, minGap, rest: restPairs[char] }
    return out
  }, [clayOn, minGap, restPairs])
  const noteRest = useCallback((char: string, measured: Measured) => {
    if (!measured.pristine) return
    setRestPairs((all) => (all[char] ? all : { ...all, [char]: pairsOf(measured) }))
  }, [])
  const [focus, setFocus] = useState<string>('각')
  const [typed, setTyped] = useState('')
  const chars = useMemo(() => charsOf(typed), [typed])
  const typeChars = (next: string) => { setTyped(next); const list = charsOf(next); if (!list.includes(focus)) setFocus(list[0]) }
  const [showBoxes, setShowBoxes] = useState(false)
  const [mode, setMode] = useState<Mode>('gap')
  const [hl, setHl] = useState<Highlight>({ grip: null, flash: null, layouts: [], origin: null })
  const measures = useRef<Record<string, Measured>>({})
  const [bigInk, setBigInk] = useState<Measured | null>(null)
  const [baseGaps, setBaseGaps] = useState<Record<string, Record<string, number>>>({})
  const bigRef = useRef<SVGSVGElement | null>(null)
  const drag = useRef<{ id: number; grip: Grip; x0: number; y0: number; start: Offsets; origin: LayoutType; glyphs: GlyphAtStart[]; pins0: Record<string, [number, number]>
    /** 시작 때 글자마다 잉크 쌍 거리. 이보다 더 가까워지는 쪽만 최소 틈으로 막는다(처음부터 붙은 쌍은 멀어지는 건 된다). */
    startPairs: Record<string, Record<string, number>>
    /** 그려 보고 잉크로 잰 뒤 통과한 마지막 양 · 지금 시험 중인 양 · 다음 후보(가로만 · 세로만). */
    good: { dx: number; dy: number }
    trying: { dx: number; dy: number; offsets: Offsets } | null
    queue: { dx: number; dy: number }[]
    live: readonly string[] } | null>(null)
  const flashTimer = useRef<number>(0)
  /** 끌다가 최소 틈보다 가까워진 다른 글자(빨간 테두리). */
  const [tight, setTight] = useState<Record<string, true>>({})
  // 자동 보정 스위치 자리(이번엔 잇지 않음 · 숨김).
  const [correction, setCorrection] = useState(false)

  const onMeasure = useCallback((char: string, measured: Measured) => {
    measures.current[char] = measured
    ;Object.assign(window, { __gapDragAll: measures.current, __pairsOf: pairsOf }) // 확인 스크립트용
    noteRest(char, measured)
    onDragMeasureRef.current?.(char, measured)
  }, [noteRest])
  const onBigMeasure = useCallback((char: string, measured: Measured) => {
    measures.current[char] = measured
    ;(window as unknown as { __gapDrag?: Measured }).__gapDrag = measured // 확인 스크립트용
    setBigInk(measured)
    noteRest(char, measured)
    onDragMeasureRef.current?.(char, measured)
  }, [noteRest])
  // 틈 배수의 바탕: 틈 배수만 1로 둔 같은 글자를 따로 그려 잰 틈.
  const onBaseMeasure = useCallback((char: string, measured: Measured) => {
    const gaps: Record<string, number> = Object.fromEntries(Object.entries(measured.ink.seams).map(([id, s]) => [id, s.gap]))
    if (measured.layout === 'choseong-jungseong-horizontal-jongseong' || measured.layout === 'choseong-jungseong-mixed-jongseong') {
      const ju = measured.ink.masks.JU_H ?? measured.ink.masks.JU
      const k = kkokjiOf(ju), two = kkokjiGapsOf(measured.ink.masks.CH, ju)
      const chBox = measured.boxes.CH
      if (k !== undefined && two && chBox) Object.assign(gaps, { [KKOKJI_KEY]: k, [KGAP_KEY]: two.kkokjiGap, [BOGAP_KEY]: two.boGap, [BAR_KEY]: Math.min(1, Math.max(0, (two.barY / 100 - chBox.y) / chBox.height)) })
    }
    setBaseGaps((all) => {
      const old = all[char]
      if (old && Object.keys(gaps).every((id) => Math.abs((old[id] ?? -1) - gaps[id]) < 1e-4)) return all
      return { ...all, [char]: gaps }
    })
  }, [])
  // 끈 면 · 틈 배수를 뺀 모양에서 잰다 — 끄는 동안 바탕 틈이 바뀌면 벌림 양도 바뀌어 맞은편 자소가 따라 움직였다(하니무스 2026-12-03 「ㄱ의 면 잡고 늘리는데 왜 ㅏ도 같이 움직여」).
  useEffect(() => { setHl((now) => (now.pins ? { ...now, pins: undefined } : now)) }, [focus, shape.jamo, shape.gapScale])
  const baseShape = useMemo(() => ({ offsets: {}, jamo: shape.jamo, gapScale: 1 }), [shape.jamo])

  const flash = (seam: string, layouts: readonly LayoutType[], origin: LayoutType | null) => {
    window.clearTimeout(flashTimer.current)
    setHl((now) => ({ ...now, flash: seam, layouts: now.grip ? now.layouts : layouts, origin: now.origin ?? origin }))
    flashTimer.current = window.setTimeout(() => setHl((now) => ({ ...now, flash: null, layouts: now.grip ? now.layouts : [] })), FLASH_MS)
  }
  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  const toUnits = (event: ReactPointerEvent) => {
    const svg = bigRef.current
    const ctm = svg?.getScreenCTM()
    if (!svg || !ctm) return null
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }

  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = toUnits(event)
    const big = measures.current[focus]
    if (!at || !big) return
    const grip = gripAt(at.x, at.y, big.ink, big.layout, mode, hl.pins)
    if (!grip) return
    event.currentTarget.setPointerCapture(event.pointerId)
    // 지금 화면에 있는 글자만 본다. 랜덤 · 직접 넣기로 바뀐 옛 글자의 잰 값(그때 틈)이 남아 있으면, 그 글자가 「틈 최소」에 걸린 것으로 쳐서 줄이기가 막혔다
    // (하니무스 2026-12-03 20:24 「주사위 누르고 같은 레이아웃의 홀자 줄이려니까 늘리는 것만 되고 줄여지지가 않아」).
    const live = [...new Set([...chars, focus])].map((char) => measures.current[char]).filter((m): m is Measured => !!m)
    const glyphs: GlyphAtStart[] = live.map((m) => ({ layout: m.layout, boxes: m.boxes, gap: Object.fromEntries(Object.entries(m.ink.seams).map(([id, s]) => [id, s.gap])) }))
    // 같이 바뀌는 짜임: 이 글자 짜임 + 묶인 경계를 쓰는 짜임.
    const moves = movesOf(grip, 1, 1)
    const layouts = [...new Set(live.map((m) => m.layout).filter((layout) => movesHere(moves, big.layout, layout).size > 0))]
    const def = SEAMS_OF[big.layout]
    const pins0: Record<string, [number, number]> = {}
    for (const knot of def?.knots ?? []) { const pos = hl.pins?.[knot.id] ?? knotAt(big.ink, knot.seams); if (pos) pins0[knot.id] = pos }
    const liveChars = [...new Set([...chars, focus])].filter((char) => measures.current[char])
    const startPairs = Object.fromEntries(liveChars.map((char) => [char, pairsOf(measures.current[char])]))
    drag.current = { id: event.pointerId, grip, x0: at.x, y0: at.y, start: shape.offsets, origin: big.layout, glyphs, pins0, startPairs, good: { dx: 0, dy: 0 }, trying: null, queue: [], live: liveChars }
    setHl({ grip, flash: null, layouts, origin: big.layout, pins: pins0 })
  }
  /** 끈 양(dx, dy)을 그리게 한다: 면 옮김 + 점 자리. 그린 뒤 잉크로 재서 `onDragMeasure`가 통과 · 되돌림을 정한다. */
  const tryMove = (d: NonNullable<typeof drag.current>, dx: number, dy: number) => {
    const offsets: Record<string, number> = { ...d.start }
    for (const move of movesOf(d.grip, dx, dy)) {
      const key = offsetKey(d.origin, move.face)
      offsets[key] = (d.start[key] ?? 0) + move.d
    }
    d.trying = { dx, dy, offsets }
    setShape((now) => ({ ...now, offsets }))
    // 점 자리: 그 점의 틈마다 양쪽 면이 간 양의 평균(둘 다 가면 그만큼, 하나만 가면 반).
    const big = measures.current[focus]
    const def = big ? SEAMS_OF[big.layout] : undefined
    if (big && def) {
      const here = movesHere(movesOf(d.grip, dx, dy), d.origin, big.layout)
      const shiftOf = (axis: 'x' | 'y', ids: readonly string[]) => {
        const seams = ids.map((id) => def.seams.find((seam) => seam.id === id)).filter((seam): seam is NonNullable<typeof seam> => !!seam && seam.axis === axis)
        if (!seams.length) return 0
        return seams.reduce((sum, seam) => { const faces = [...seam.a, ...seam.b]; return sum + faces.reduce((t, face) => t + (here.get(faceKey(face)) ?? 0), 0) / faces.length }, 0) / seams.length * 100
      }
      const pins: Record<string, [number, number]> = {}
      for (const knot of def.knots) { const p0 = d.pins0[knot.id]; if (p0) pins[knot.id] = [p0[0] + shiftOf('x', knot.seams), p0[1] + shiftOf('y', knot.seams)] }
      setHl((now) => ({ ...now, pins }))
    }
  }
  // 손가락 움직임은 한 화면 그림(프레임)에 한 번만 셈한다 — 폰은 한 프레임에 move가 여러 번 와서 셈이 밀렸다.
  const pending = useRef<{ x: number; y: number; frame: number } | null>(null)
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    const at = toUnits(event)
    if (!at) return
    if (pending.current) { pending.current.x = at.x; pending.current.y = at.y; return }
    pending.current = { x: at.x, y: at.y, frame: requestAnimationFrame(() => { const p = pending.current; pending.current = null; if (p) moveTo(p.x, p.y) }) }
  }
  const moveTo = (x: number, y: number) => {
    const d = drag.current
    if (!d) return
    const at = { x, y }
    // 앞 시도가 되돌려지지 않고 그려졌으면 통과한 것.
    if (d.trying) d.good = { dx: d.trying.dx, dy: d.trying.dy }
    const want = { dx: (at.x - d.x0) / 100, dy: (at.y - d.y0) / 100 }
    // 칸 최소만 미리 막고(틈은 안 봄), 틈은 그려 본 실제 잉크로 잰다.
    const got = clampMove(d.grip, want.dx, want.dy, d.origin, d.glyphs, -Infinity)
    // 한 축이 막히면 다른 축은 가게 — 후보: 둘 다 → 가로만 → 세로만(원점으로 튕기지 않게, 하니무스 2026-12-03 「원점으로 튕김」).
    d.queue = [{ dx: got.dx, dy: d.good.dy }, { dx: d.good.dx, dy: got.dy }]
    tryMove(d, got.dx, got.dy)
  }
  /** 그린 글자를 잰 뒤: 지금 시험 중인 양에서 어떤 잉크 쌍이 최소 틈보다 (시작보다 더) 가까워졌으면 다음 후보 · 마지막 통과 양으로 되돌린다. */
  const onDragMeasure = (char: string, measured: Measured) => {
    const d = drag.current
    if (!d || !d.trying || measured.offsets !== d.trying.offsets || !d.live.includes(char)) return
    const start = d.startPairs[char] ?? {}
    const bad = Object.entries(pairsOf(measured)).find(([pair, gap]) => gap < minGap - 1e-4 && gap < (start[pair] ?? Infinity) - 0.003)
    // 보는 글자만 끌기를 막는다. 같은 짜임의 다른 글자는 막지 않고 빨간 테두리로 알리기만(하니무스 12-03 22:29 몕 「왜 아래로 더 안 내려가니」 — 화면의 빛이 막고 있었다).
    if (char !== focus) {
      setTight((now) => (!!bad === !!now[char] ? now : bad ? { ...now, [char]: true } : Object.fromEntries(Object.entries(now).filter(([c]) => c !== char))))
      return
    }
    if (!bad) return
    const next = d.queue.shift()
    if (next) { tryMove(d, next.dx, next.dy); return }
    tryMove(d, d.good.dx, d.good.dy)
    d.trying = null // 통과한 양으로 돌아왔으니 다시 재지 않는다.
    const [p1, p2] = bad[0].split('|') as [Part, Part]
    const def = SEAMS_OF[measured.layout]
    const seam = def?.seams.find((sm) => (sm.a.some((f) => f.part === p1) && sm.b.some((f) => f.part === p2)) || (sm.a.some((f) => f.part === p2) && sm.b.some((f) => f.part === p1)))
      ?? def?.seams.find((sm) => [...sm.a, ...sm.b].some((f) => f.part === p1 || f.part === p2))
    if (seam) flash(seam.id, hl.layouts.length ? hl.layouts : [measured.layout], d.origin)
  }
  const onDragMeasureRef = useRef(onDragMeasure)
  onDragMeasureRef.current = onDragMeasure
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return
    // 놓기 직전 남은 움직임은 버린다(놓은 뒤엔 잉크 검사가 안 돌아 겹친 채 남을 수 있다).
    if (pending.current) { cancelAnimationFrame(pending.current.frame); pending.current = null }
    drag.current = null
    // 점 자리는 놓은 뒤에도 그대로 둔다(놓자마자 잉크로 다시 재면 점이 튄다). 글자 · 크기 · 처음으로가 바뀌면 다시 잰다.
    setHl((now) => ({ ...now, grip: null, layouts: now.flash ? now.layouts : [], origin: now.flash ? now.origin : null }))
  }

  // 최소 틈 슬라이더: 획과 획이 닿으려 할 때 남길 틈(보정이 지키는 값)을 사용자가 정한다. 평소 틈은 안 바꾸고, 끌다가 멈추는 자리 · 빨강만 따른다.
  // 하니무스 2026-12-03 20:05 「틈 슬라이더를 말했던 거는 최소 틈 … 유저가 바꿀 수 있게」. 전에 있던 「틈 크기(모든 틈 배수)」는 뺐다(셈은 gapDrag.ts에 남김).
  const changeMinGap = (value: number) => {
    setMinGap(value)
    const big = measures.current[focus]
    if (!big) return
    const under = Object.entries(pairsOf(big)).find(([, gap]) => gap < value - 1e-9)
    if (!under) return
    const [p1, p2] = under[0].split('|')
    const seam = SEAMS_OF[big.layout]?.seams.find((sm) => [...sm.a, ...sm.b].some((f) => f.part === p1) && [...sm.a, ...sm.b].some((f) => f.part === p2))
    if (seam) flash(seam.id, [big.layout], null)
  }

  const bigOverlay = useCallback((ink: GlyphInk | null, layout: LayoutType) => marks(ink, layout, hl, true, 1, mode), [hl, mode])
  const smallOverlay = useCallback((ink: GlyphInk | null, layout: LayoutType) => marks(ink, layout, hl, false, 2.4, mode), [hl, mode])
  const status = hl.flash ? `최소 틈 ${(minGap * 100).toFixed(1)}% — 더는 안 좁아짐` : hl.grip ? gripName(hl.grip) : bigInk ? (mode === 'gap' ? '틈이나 점을 잡고 끌어 보세요' : '면(잉크 가장자리)을 잡고 끌어 보세요') : '글자 그리는 중…'
  const touched = Object.values(shape.offsets).some((v) => Math.abs(v) > 1e-6) || shape.jamo !== 1 || shape.gapScale !== 1 || minGap !== GAP_FLOOR

  return (
    <div className="mx-auto flex min-h-dvh max-w-[440px] flex-col gap-3 bg-background px-4 pb-28 pt-4 text-foreground" data-pinch-lock>
      <header className="flex items-baseline justify-between">
        <h1 className="text-18 font-extrabold">틈 · 면 끌기</h1>
        <span className="text-12 text-text-dim-3">프로토타입 · 저장 안 함</span>
      </header>
      <div className="flex flex-col items-center rounded-lg bg-surface py-3 shadow-sm">
        <div
          className="touch-none select-none"
          style={{ width: BIG, height: BIG, margin: 18 }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onLostPointerCapture={onUp}
          data-testid="gap-drag-big"
        >
          <InkGlyph char={focus} size={BIG} shape={shape} baseGap={baseGaps[focus]} showBoxes={showBoxes} onMeasure={onBigMeasure} overlay={bigOverlay} svgRef={bigRef} clay={clayOf[focus]} active={hl.layouts} halo={correction} />
        </div>
        <p className={`min-h-5 text-14 font-semibold ${hl.flash ? 'text-destructive' : 'text-text-dim-3'}`} data-testid="gap-drag-status">{status}</p>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {chars.map((char) => (
          <Pressable key={char} onClick={() => setFocus(char)} aria-pressed={focus === char} className={`flex items-center justify-center rounded-md bg-surface py-1 ${focus === char ? 'ring-2 ring-primary' : tight[char] ? 'ring-2 ring-destructive' : ''}`} data-testid={`gap-drag-glyph-${char}`}>
            <InkGlyph char={char} size={SMALL} shape={shape} baseGap={baseGaps[char]} showBoxes={showBoxes} onMeasure={onMeasure} overlay={smallOverlay} clay={clayOf[char]} active={hl.layouts} halo={correction} />
          </Pressable>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          value={typed}
          onChange={(event) => typeChars(event.target.value)}
          placeholder="글자 직접 넣기 (예: 한글날뷁) — 비우면 기본 여덟 자"
          aria-label="글자 직접 넣기"
          data-testid="gap-drag-input"
        />
        <Button variant="secondary" className="shrink-0" onClick={() => typeChars(randomChars())} data-testid="gap-drag-random">랜덤</Button>
      </div>
      <p className="text-12 text-text-dim-3">끌면 같은 짜임 글자가 다 같이 바뀝니다(차이로 더하기). 가 · 각의 닿자|홀자 세로 틈은 묶여 있어요.</p>
      <div className="rounded-lg bg-surface px-4 pb-4 shadow-sm">
        <Field label="닿자 크기" value={`${Math.round(shape.jamo * 100)}%`}>
          <RangeBar min={70} max={115} step={1} value={Math.round(shape.jamo * 100)} onChange={(event) => setShape((now) => ({ ...now, jamo: Number(event.target.value) / 100 }))} data-testid="gap-drag-jamo" />
        </Field>
        <Field label="최소 틈 (글자 폭의 %)" value={`${(minGap * 100).toFixed(1)}%`}>
          <RangeBar min={5} max={80} step={5} value={Math.round(minGap * 1000)} onChange={(event) => changeMinGap(Number(event.target.value) / 1000)} data-testid="gap-drag-min-gap" />
        </Field>
        <p className="mt-1 text-12 text-text-dim-3">끌어서 획끼리 가까워질 때 이만큼은 남기고 멈춰요. 지금 틈은 그대로예요. 처음 값 {(GAP_FLOOR * 100).toFixed(1)}% = 지금 엔진 최소.</p>
        <label className="mt-5 flex items-center justify-between text-14 font-semibold text-text-dim-3">
          찰흙 밀기 (막힌 곳만 멈추고 나머지는 늘어남)
          <Switch checked={clayOn} onCheckedChange={setClayOn} data-testid="gap-drag-clay" />
        </label>
        <label className="mt-5 flex items-center justify-between text-14 font-semibold text-text-dim-3">
          칸 보기 (배우는 사람용)
          <Switch checked={showBoxes} onCheckedChange={setShowBoxes} data-testid="gap-drag-boxes" />
        </label>
        <label className="mt-5 flex items-center justify-between text-14 font-semibold text-text-dim-3">
          자동 보정 켜기 (흐림 선, 실험 — 끈 칸 위에 엔진 보정을 다시 입힘)
          <Switch checked={correction} onCheckedChange={setCorrection} data-testid="gap-drag-correction" />
        </label>
        <Button variant="secondary" className="mt-5 w-full" disabled={!touched} onClick={() => { setShape(PRISTINE); setMinGap(GAP_FLOOR); setTight({}); setHl((now) => ({ ...now, pins: undefined })) }} data-testid="gap-drag-reset">처음으로</Button>
      </div>
      {/* 틈 배수 바탕을 재는 숨은 글자(틈 배수만 1). */}
      {shape.gapScale !== 1 && (
        <div aria-hidden className="pointer-events-none fixed -left-[9999px] top-0 opacity-0">
          {chars.map((char) => <InkGlyph key={char} char={char} size={SMALL} shape={baseShape} onMeasure={onBaseMeasure} />)}
        </div>
      )}
      {/* 무엇을 잡을지 — 화면 아래 고정(하니무스 2026-12-03 「고정해두면 괜춘할듯 버튼을 하단에」). */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto grid max-w-[440px] grid-cols-2 gap-2" role="radiogroup" aria-label="잡을 것">
          <Button variant={mode === 'gap' ? 'default' : 'secondary'} className="h-12 text-16" role="radio" aria-checked={mode === 'gap'} onClick={() => setMode('gap')} data-testid="gap-drag-mode-gap">틈 · 점</Button>
          <Button variant={mode === 'face' ? 'default' : 'secondary'} className="h-12 text-16" role="radio" aria-checked={mode === 'face'} onClick={() => setMode('face')} data-testid="gap-drag-mode-face">면</Button>
        </div>
      </div>
    </div>
  )
}
