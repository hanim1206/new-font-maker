import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { SvgRenderer } from '../src/renderers/SvgRenderer'
import { flattenStrokeCenterline, flattenStrokeCenterlineWithAnchors } from '../src/services/brushGeometry'
import { resolveGlyphInkPrimitives } from '../src/services/glyphInkResolver'
import { useEffectiveGlobalStyle, weightToMultiplier } from '../src/stores/globalStyleStore'
import { useJamoStore } from '../src/stores/jamoStore'
import { mergePadding, useLayoutStore } from '../src/stores/layoutStore'
import type { BoxConfig, LayoutType, Part, StrokeDataV2 } from '../src/types'
import { decomposeSyllable } from '../src/utils/hangulUtils'
import { useContextPlacement, useNotoModel } from './notoModel'
import { avgFloorOf } from './moldFloor'
import { moldBaseStyle } from './moldLab'
import { roomBoxes, roomFit } from './moldRoom'
import type { HaloStroke } from './moldHalo'
import { EDIT_COLOR } from './editColors'
import { Button } from './components/ui/button'
import { Switch } from './components/ui/switch'
import { Pressable } from './components/ui/pressable'
import { Input } from './components/ui/input'
import { SEAMS_OF } from './gapDrag'
import { PART_INK, gapAreaD, glyphInkOf, inkMasksOf, innerGapsOf, knotAt, pairGapsOf } from './gapDragInk'
import type { GlyphInk } from './gapDragInk'
import { axesOf, clampShift, clearanceOf, deficitOf, shiftedBoxes, shiftKey, tightestOf, type Axis, type Clear, type InkStroke, type Shifts } from './seamShift'

/**
 * 이음 옮기기 실험실 — 「인상 잡기 + 부위 다듬기」 합친 화면의 G0(하니무스 2026-12-03 23:38 승인).
 * 큰 글자에서 틈(한 방향)이나 점(두 방향)을 잡고 끌면 홀자 · 받침선의 자리만 바뀐다. 틈 넓이는 보정 몫, 닿자 크기는 레일 몫이라 여기 없다.
 * 바탕은 사다리와 같은 평균 칸, 보정은 식 D(`moldRoom.ts`의 보이는 가운데)다 — 옛 흐림 선은 안 쓴다(하니무스 2026-12-04 00:42).
 * 식 D는 첫닿자 · 받침만 옮기므로 홀자는 늘 사용자가 놓은 자리에 있다. 멈춤은 그리기 전에 획 사이 거리로 센다 — 그려 보고 되돌리지 않는다.
 * 저장 없음. 틈 · 면 끌기 프로토타입(`GapDragLabPage`)은 그대로 둔다.
 */

const CHARS = ['가', '곡', '각', '곽', '줙', '솩', '짧', '를'] as const
const charsOf = (text: string): readonly string[] => {
  const got = [...new Set([...text].filter((c) => c >= '가' && c <= '힣'))].slice(0, 8)
  return got.length ? got : CHARS
}
const BIG = 260
const SMALL = 76
const BLUE = EDIT_COLOR.editSelect
const RED = EDIT_COLOR.destructive
const KNOT_HIT = 7
const SNAP = 16
/** 칸이 이보다 얇아지면 못 간다(뒤집힘 막기). 멈춤은 거의 늘 획 거리가 먼저 건다. */
const MIN_SIDE = 0.02
const NONE: Shifts = {}

const partColorOf = (source: { part: Part }) => PART_INK[source.part]

/** 글자 하나를 그리는 데 드는 것(저장소 · 모델). */
function useGlyphGeo(char: string) {
  const choseong = useJamoStore((state) => state.choseong)
  const jungseong = useJamoStore((state) => state.jungseong)
  const jongseong = useJamoStore((state) => state.jongseong)
  const schemas = useLayoutStore((state) => state.layoutSchemas)
  const globalPadding = useLayoutStore((state) => state.globalPadding)
  const paddingOverrides = useLayoutStore((state) => state.paddingOverrides)
  const syllable = useMemo(() => decomposeSyllable(char, choseong, jungseong, jongseong), [char, choseong, jungseong, jongseong])
  const layout = syllable.layoutType
  const live = useEffectiveGlobalStyle(layout)
  const style = useMemo(() => moldBaseStyle(live), [live])
  const { bundle } = useNotoModel()
  const floor = useMemo(() => (bundle ? avgFloorOf(bundle).bundle : undefined), [bundle])
  const schema = useMemo(() => {
    const padding = mergePadding(globalPadding, paddingOverrides[layout])
    return { ...schemas[layout], padding, designBodyPadding: padding }
  }, [schemas, globalPadding, paddingOverrides, layout])
  const { placement } = useContextPlacement(syllable, schema, style, undefined, floor)
  return useMemo(() => ({ syllable, layout, style, placement, bodyRight: 1 - (schema.padding?.right ?? 0) }), [syllable, layout, style, placement, schema])
}
type Geo = ReturnType<typeof useGlyphGeo>
type Boxes = Partial<Record<Part, BoxConfig>>

/** 식 D가 재는 잉크(사다리 `haloStrokesOf`와 같은 풀이): 중심선 + 두께. */
function roomStrokesOf(geo: Geo, boxes: Boxes): HaloStroke[] {
  const m = weightToMultiplier(geo.style.weight)
  return resolveGlyphInkPrimitives({ syllable: geo.syllable, placement: { kind: 'boxes', boxes }, weightMultiplier: 1, globalLinecap: geo.style.linecap, globalLinejoin: geo.style.linejoin, horizontalInkBounds: { min: 0, max: 1 } })
    .primitives.map((primitive) => ({ part: primitive.source.part, points: flattenStrokeCenterline(primitive.stroke as StrokeDataV2, primitive.box), thickness: primitive.stroke.thickness * m, closed: primitive.stroke.closed, cap: (primitive.stroke as StrokeDataV2).linecap ?? geo.style.linecap }))
}

/** 평균 칸 → 이음 옮김 → (켰으면) 식 D. 식 D는 첫닿자 · 받침 칸만 통째로 옮긴다 — 홀자는 옮긴 자리 그대로다. */
function boxesAt(geo: Geo, shifts: Shifts, correction: boolean): Boxes | undefined {
  if (geo.placement.kind !== 'boxes') return undefined
  const shifted = shiftedBoxes(geo.placement.boxes, geo.layout, shifts)
  if (!correction) return shifted
  return roomBoxes(shifted, roomFit(geo.syllable, roomStrokesOf(geo, shifted), 0))
}

/** 그 칸에 그려질 획(렌더러와 같은 풀이). */
function strokesAt(geo: Geo, boxes: Boxes): InkStroke[] {
  const m = weightToMultiplier(geo.style.weight)
  return resolveGlyphInkPrimitives({ syllable: geo.syllable, placement: { kind: 'boxes', boxes }, weightMultiplier: m, globalLinecap: geo.style.linecap, globalLinejoin: geo.style.linejoin, horizontalInkBounds: { min: 0, max: 1 }, strokeStyle: geo.style.strokeStyle, openEndAlign: true })
    .primitives.map((primitive) => {
      const flat = flattenStrokeCenterlineWithAnchors(primitive.stroke as StrokeDataV2, primitive.box as BoxConfig)
      return { part: primitive.source.part, points: flat.points, anchors: flat.anchorIndices, thickness: primitive.stroke.thickness * m, closed: primitive.stroke.closed, butt: primitive.effectiveLinecap === 'butt' }
    })
}

/** 처음보다 얇아져 바닥 밑으로 간 칸이 있나(ㅡ처럼 처음부터 얇은 칸은 그대로 둔다). */
function tooThin(geo: Geo, boxes: Boxes): boolean {
  const first: Boxes = geo.placement.kind === 'boxes' ? geo.placement.boxes : {}
  return (Object.entries(boxes) as [Part, BoxConfig][]).some(([part, box]) => {
    const was = first[part]
    return (box.width < MIN_SIDE && box.width < (was?.width ?? 1) - 1e-9) || (box.height < MIN_SIDE && box.height < (was?.height ?? 1) - 1e-9)
  })
}
function clearAt(geo: Geo, shifts: Shifts, correction: boolean): Map<string, Clear> | null {
  const boxes = boxesAt(geo, shifts, correction)
  return boxes && !tooThin(geo, boxes) ? clearanceOf(strokesAt(geo, boxes)) : null
}

/** 멈춤은 그려질 모양(식 D까지 입힌 뒤) 하나로 잰다. 바닥 = 엔진 틈 바닥, 처음부터 더 좁은 쌍은 처음 틈을 지킨다. */
type Clears = Map<string, Clear>
const clearsAt = clearAt
const deficitAt = (now: Clears, rest: Clears) => deficitOf(now, rest).deficit
const tightestAt = (now: Clears, rest: Clears) => tightestOf(now, rest)

const ShiftGlyph = memo(function ShiftGlyph({ char, size, shifts, correction, overlay, onInk, onTight, svgRef }: {
  char: string
  size: number
  shifts: Shifts
  correction: boolean
  overlay?: (ink: GlyphInk | null) => ReactNode
  onInk?: (ink: GlyphInk, layout: LayoutType) => void
  onTight?: (char: string, tight: boolean) => void
  svgRef?: React.MutableRefObject<SVGSVGElement | null>
}) {
  const geo = useGlyphGeo(char)
  const own = useRef<SVGSVGElement | null>(null)
  const ref = svgRef ?? own
  // 이 글자에 닿는 값만 본다 — 다른 짜임을 끄는 동안 다시 안 그린다.
  const dx = shifts[shiftKey(geo.layout, 'x')] ?? 0, dy = shifts[shiftKey(geo.layout, 'y')] ?? 0
  const mine = useMemo<Shifts>(() => ({ [shiftKey(geo.layout, 'x')]: dx, [shiftKey(geo.layout, 'y')]: dy }), [geo.layout, dx, dy])
  const boxes = useMemo(() => boxesAt(geo, mine, correction), [geo, mine, correction])
  const rest = useMemo(() => clearsAt(geo, NONE, correction), [geo, correction])
  const tight = useMemo(() => {
    if (!onTight || !rest) return false
    const now = clearsAt(geo, mine, correction)
    return !now || deficitAt(now, rest) > 1e-4
  }, [onTight, rest, geo, mine, correction])
  useEffect(() => { onTight?.(char, tight) }, [onTight, char, tight])
  const [ink, setInk] = useState<GlyphInk | null>(null)
  const wantInk = !!overlay
  useLayoutEffect(() => {
    const def = SEAMS_OF[geo.layout]
    if (!wantInk || !ref.current || !boxes || !def) return
    const measured = glyphInkOf(inkMasksOf(ref.current), def)
    setInk(measured)
    onInk?.(measured, geo.layout)
  }, [wantInk, boxes, geo.layout, onInk, ref])
  if (geo.placement.kind !== 'boxes') return <div style={{ width: size, height: size }} />
  return (
    <SvgRenderer svgRef={ref} syllable={geo.syllable} boxes={boxes} size={size} globalStyle={geo.style} overflow="visible" clipGlyphs={false} strokeColorOf={partColorOf}>
      {overlay && <g pointerEvents="none">{overlay(ink)}</g>}
    </SvgRenderer>
  )
})

interface Highlight { axes: readonly Axis[] | null; stop: readonly [number, number] | null }

export function SeamShiftLabPage() {
  const [shifts, setShifts] = useState<Shifts>(NONE)
  const [correction, setCorrection] = useState(true)
  const [focus, setFocus] = useState<string>('각')
  const [typed, setTyped] = useState('')
  const chars = useMemo(() => charsOf(typed), [typed])
  const typeChars = (next: string) => { setTyped(next); const list = charsOf(next); if (!list.includes(focus)) setFocus(list[0]) }
  const [hl, setHl] = useState<Highlight>({ axes: null, stop: null })
  const [tight, setTight] = useState<Record<string, boolean>>({})
  const onTight = useCallback((char: string, on: boolean) => setTight((now) => (!!now[char] === on ? now : { ...now, [char]: on })), [])
  const bigRef = useRef<SVGSVGElement | null>(null)
  const bigInk = useRef<{ ink: GlyphInk; layout: LayoutType } | null>(null)
  const [ready, setReady] = useState(false)
  const onInk = useCallback((ink: GlyphInk, layout: LayoutType) => { bigInk.current = { ink, layout }; setReady(true) }, [])

  const geo = useGlyphGeo(focus)
  const rest = useMemo(() => clearsAt(geo, NONE, correction), [geo, correction])
  const deficit = useCallback((next: Shifts) => {
    const now = clearsAt(geo, next, correction)
    return now && rest ? deficitAt(now, rest) : 1
  }, [geo, rest, correction])

  const drag = useRef<{ id: number; x0: number; y0: number; start: Shifts; axes: readonly Axis[] } | null>(null)
  const toUnits = (event: ReactPointerEvent) => {
    const ctm = bigRef.current?.getScreenCTM()
    if (!ctm) return null
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }
  /** 누른 자리 → 끌 방향. 점 = 두 방향, 틈 = 그 틈의 방향. */
  const axesAt = (x: number, y: number): readonly Axis[] | null => {
    const big = bigInk.current
    const def = big && SEAMS_OF[big.layout]
    if (!big || !def) return null
    for (const knot of def.knots) { const pos = knotAt(big.ink, knot.seams); if (pos && Math.hypot(x - pos[0], y - pos[1]) <= KNOT_HIT) return axesOf(big.layout) }
    // 두 틈 자리가 겹치는 곳(각의 ㄱ 아래)에서는 그 자리에서 더 좁은 틈을 잡는다 — 넓게 트인 쪽은 지나가는 자리다.
    let best: { axis: Axis; dist: number; width: number } | null = null
    for (const seam of def.seams) {
      const s = big.ink.seams[seam.id]
      if (!s) continue
      const [u, v] = seam.axis === 'x' ? [y, x] : [x, y]
      let dist = Infinity, width = Infinity
      for (const row of s.rows) {
        const d = Math.hypot(Math.abs(u - row.at), v < row.from ? row.from - v : v > row.to ? v - row.to : 0)
        if (d < dist - 1e-9) { dist = d; width = row.to - row.from }
      }
      if (dist > SNAP) continue
      const tie = best && Math.abs(dist - best.dist) <= 1
      if (!best || (tie ? width < best.width : dist < best.dist)) best = { axis: seam.axis, dist, width }
    }
    return best ? [(best as { axis: Axis }).axis] : null
  }
  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = toUnits(event)
    const axes = at && axesAt(at.x, at.y)
    if (!at || !axes) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, x0: at.x, y0: at.y, start: shifts, axes }
    setHl({ axes, stop: null })
  }
  const pending = useRef<{ x: number; y: number; frame: number } | null>(null)
  const moveTo = (x: number, y: number) => {
    const d = drag.current
    if (!d) return
    const want = { x: d.axes.includes('x') ? (x - d.x0) / 100 : 0, y: d.axes.includes('y') ? (y - d.y0) / 100 : 0 }
    const got = clampShift(d.start, geo.layout, want, deficit)
    setShifts(got.shifts)
    let stop: readonly [number, number] | null = null
    if (got.stopped && rest) { const now = clearsAt(geo, got.shifts, correction); const where = now && tightestAt(now, rest); if (where) stop = where.at }
    setHl({ axes: d.axes, stop })
  }
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const at = d && d.id === event.pointerId ? toUnits(event) : null
    if (!at) return
    if (pending.current) { pending.current.x = at.x; pending.current.y = at.y; return }
    pending.current = { x: at.x, y: at.y, frame: requestAnimationFrame(() => { const p = pending.current; pending.current = null; if (p) moveTo(p.x, p.y) }) }
  }
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return
    if (pending.current) { cancelAnimationFrame(pending.current.frame); const p = pending.current; pending.current = null; moveTo(p.x, p.y) }
    drag.current = null
    setHl({ axes: null, stop: null })
  }

  const bigOverlay = useCallback((ink: GlyphInk | null): ReactNode => {
    const def = SEAMS_OF[geo.layout]
    if (!ink || !def) return null
    const out: ReactNode[] = []
    const seams = def.seams.filter((seam) => ink.seams[seam.id])
    if (hl.axes) {
      const on = seams.filter((seam) => hl.axes!.includes(seam.axis)).map((seam) => gapAreaD(ink.seams[seam.id])).join('')
      if (on) out.push(<path key="on" d={on} fill={BLUE} opacity={0.45} />)
    } else {
      out.push(<path key="rest" d={seams.map((seam) => gapAreaD(ink.seams[seam.id])).join('')} fill={BLUE} opacity={0.14} />)
      for (const knot of def.knots) { const pos = knotAt(ink, knot.seams); if (pos) out.push(<circle key={knot.id} cx={pos[0]} cy={pos[1]} r={2.4} fill={EDIT_COLOR.surface} stroke={EDIT_COLOR.text5} strokeWidth={0.8} />) }
    }
    if (hl.stop) out.push(<circle key="stop" cx={hl.stop[0] * 100} cy={hl.stop[1] * 100} r={3.4} fill="none" stroke={RED} strokeWidth={1.4} data-testid="seam-shift-stop" />)
    return out
  }, [geo.layout, hl])

  // 확인 스크립트용: 값 넣기 · 지금 칸 · 획 거리 · 잡을 자리(화면 좌표) · 그린 잉크로 잰 쌍 거리.
  useEffect(() => {
    const grips = () => {
      const big = bigInk.current, svg = bigRef.current, ctm = svg?.getScreenCTM()
      const def = big && SEAMS_OF[big.layout]
      if (!big || !def || !ctm) return []
      const screen = (x: number, y: number) => { const p = new DOMPoint(x, y).matrixTransform(ctm); return { x: p.x, y: p.y } }
      const out: { id: string; axes: string; x: number; y: number }[] = []
      for (const knot of def.knots) { const pos = knotAt(big.ink, knot.seams); if (pos) out.push({ id: knot.id, axes: 'xy', ...screen(pos[0], pos[1]) }) }
      for (const seam of def.seams) {
        const ink = big.ink.seams[seam.id], row = ink?.rows[ink.rows.length >> 1]
        if (!row) continue
        const mid = (row.from + row.to) / 2
        out.push({ id: seam.id, axes: seam.axis, ...(seam.axis === 'x' ? screen(mid, row.at) : screen(row.at, mid)) })
      }
      return out
    }
    const pixelPairs = () => { const big = bigInk.current; return big ? { ...pairGapsOf(big.ink.masks), ...innerGapsOf(big.ink.masks) } : {} }
    // 자소마다 그린 잉크의 위아래 · 좌우 끝(글자 칸 100). 지도는 248 × 248(viewBox 1 = 2px, 둘레 12).
    const inkBoxes = () => {
      const big = bigInk.current, out: Record<string, number[]> = {}
      for (const [part, mask] of Object.entries(big?.ink.masks ?? {})) {
        const n = Math.round(Math.sqrt(mask.length)); let x0 = n, x1 = -1, y0 = n, y1 = -1
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (mask[y * n + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
        out[part] = [x0, y0, x1 + 1, y1 + 1].map((v) => v / 2 - 12)
      }
      return out
    }
    Object.assign(window, { __seamShift: { set: setShifts, setCorrection, grips, pixelPairs, inkBoxes, pairs: (next: Shifts, on: boolean) => [...(clearAt(geo, next, on) ?? new Map<string, Clear>())].map(([key, clear]) => ({ key, ...clear })), boxes: (next: Shifts, on: boolean) => boxesAt(geo, next, on), tightest: (next: Shifts, on: boolean) => { const now = clearAt(geo, next, on), first = clearAt(geo, NONE, on); return now && first ? tightestOf(now, first) : null }, deficit, key: (axis: Axis) => shiftKey(geo.layout, axis) } })
  }, [geo, deficit])

  const dx = shifts[shiftKey(geo.layout, 'x')] ?? 0, dy = shifts[shiftKey(geo.layout, 'y')] ?? 0
  const status = hl.stop ? '획이 닿으려 해요 — 여기서 멈춤' : hl.axes ? (hl.axes.length > 1 ? '점 — 옆 · 위아래 같이' : hl.axes[0] === 'x' ? '틈 — 옆으로' : '틈 — 위아래로') : ready ? '틈이나 점을 잡고 끌어 보세요' : '글자 그리는 중…'
  const touched = Object.values(shifts).some((v) => Math.abs(v) > 1e-6)

  return (
    <div className="mx-auto flex min-h-dvh max-w-[440px] flex-col gap-3 bg-background px-4 pb-10 pt-4 text-foreground" data-pinch-lock>
      <header className="flex items-baseline justify-between">
        <h1 className="text-18 font-extrabold">이음 옮기기</h1>
        <span className="text-12 text-text-dim-3">합친 화면 G0 · 저장 안 함</span>
      </header>
      <div className="flex flex-col items-center rounded-lg bg-surface py-3 shadow-sm">
        <div className="touch-none select-none" style={{ width: BIG, height: BIG, margin: 18 }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onLostPointerCapture={onUp} data-testid="seam-shift-big">
          <ShiftGlyph char={focus} size={BIG} shifts={shifts} correction={correction} overlay={bigOverlay} onInk={onInk} svgRef={bigRef} />
        </div>
        <p className={`min-h-5 text-14 font-semibold ${hl.stop ? 'text-destructive' : 'text-text-dim-3'}`} data-testid="seam-shift-status">{status}</p>
        <p className="text-12 text-text-dim-3" data-testid="seam-shift-values">옆 {(dx * 100).toFixed(1)} · 위아래 {(dy * 100).toFixed(1)}</p>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {chars.map((char) => (
          <Pressable key={char} onClick={() => setFocus(char)} aria-pressed={focus === char} className={`flex items-center justify-center rounded-md bg-surface py-1 ${focus === char ? 'ring-2 ring-primary' : tight[char] ? 'ring-2 ring-destructive' : ''}`} data-testid={`seam-shift-glyph-${char}`}>
            <ShiftGlyph char={char} size={SMALL} shifts={shifts} correction={correction} onTight={onTight} />
          </Pressable>
        ))}
      </div>
      <Input value={typed} onChange={(event) => typeChars(event.target.value)} placeholder="글자 직접 넣기 — 비우면 기본 여덟 자" aria-label="글자 직접 넣기" data-testid="seam-shift-input" />
      <p className="text-12 text-text-dim-3">끌면 같은 짜임 글자가 다 같이 바뀌어요(차이로 더하기). 빨간 테두리 = 그 글자에서는 획이 닿으려 해요.</p>
      <div className="rounded-lg bg-surface px-4 py-4 shadow-sm">
        <label className="flex items-center justify-between text-14 font-semibold text-text-dim-3">
          자동 보정 (식 D)
          <Switch checked={correction} onCheckedChange={setCorrection} data-testid="seam-shift-correction" />
        </label>
        <Button variant="secondary" className="mt-4 w-full" disabled={!touched} onClick={() => { setShifts(NONE); setTight({}) }} data-testid="seam-shift-reset">처음으로</Button>
      </div>
    </div>
  )
}
