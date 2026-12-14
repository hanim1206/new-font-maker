import type { BoxConfig, LayoutType, Part } from '../src/types'
import { engineGapOf } from './moldGap'

/**
 * 틈 · 면 끌기 실험실(`GapDragLabPage`)의 셈. 칸은 화면에 안 보이고, 자소끼리 마주 보는 면(칸 변)과 그 사이 틈(이음)만 다룬다.
 * 고양이 화면 규칙 `study/screen-plan/three-cell-dot/프로토타입-화면규칙.md`(하니무스 2026-12-03 18:41 「프로토타입 만들자」).
 * 엔진 데이터 구조는 안 바꾼다 — 풀린 칸(`BoxConfig`)에 끈 양을 더해 그리기만 한다. 저장 없음.
 */

export type Edge = 'left' | 'right' | 'top' | 'bottom'
export interface Face { part: Part; edge: Edge }
/** 마주 보는 면 묶음 사이의 이음 하나. `a` = 왼쪽 · 위, `b` = 오른쪽 · 아래. */
export interface Seam { id: string; axis: 'x' | 'y'; a: readonly Face[]; b: readonly Face[] }
/** 이음 둘이 만나는 점. 잡으면 두 이음을 같이(틈 그대로) 옮긴다. */
export interface Knot { id: string; seams: readonly string[] }
export interface LayoutSeams { seams: readonly Seam[]; knots: readonly Knot[] }

export const faceKey = (face: Face) => `${face.part}.${face.edge}`

const f = (part: Part, edge: Edge): Face => ({ part, edge })

/** 이번 프로토타입의 네 짜임(가 · 각 · 곡 · 곽 / 사 · 삭 · 속 · 솩). */
export const SEAMS_OF: Partial<Record<LayoutType, LayoutSeams>> = {
  'choseong-jungseong-vertical': {
    seams: [{ id: 'v', axis: 'x', a: [f('CH', 'right')], b: [f('JU', 'left')] }],
    knots: [],
  },
  // 받침 없는 아래 짜임 · 섞임(고 · 과). 직접 입력한 글자용(하니무스 2026-12-03 20:07 「다른 글씨로도 보고 싶어」).
  'choseong-jungseong-horizontal': {
    seams: [{ id: 'h0', axis: 'y', a: [f('CH', 'bottom')], b: [f('JU', 'top')] }],
    knots: [],
  },
  'choseong-jungseong-mixed': {
    seams: [
      { id: 'v', axis: 'x', a: [f('CH', 'right')], b: [f('JU_V', 'left')] },
      { id: 'h0', axis: 'y', a: [f('CH', 'bottom')], b: [f('JU_H', 'top')] },
      { id: 'v1', axis: 'x', a: [f('JU_H', 'right')], b: [f('JU_V', 'left')] },
    ],
    knots: [{ id: 'k0', seams: ['v', 'h0'] }],
  },
  'choseong-jungseong-vertical-jongseong': {
    seams: [
      { id: 'v', axis: 'x', a: [f('CH', 'right')], b: [f('JU', 'left')] },
      { id: 'h', axis: 'y', a: [f('CH', 'bottom'), f('JU', 'bottom')], b: [f('JO', 'top')] },
    ],
    knots: [{ id: 'k', seams: ['v', 'h'] }],
  },
  'choseong-jungseong-horizontal-jongseong': {
    seams: [
      { id: 'h0', axis: 'y', a: [f('CH', 'bottom')], b: [f('JU', 'top')] },
      { id: 'h', axis: 'y', a: [f('JU', 'bottom')], b: [f('JO', 'top')] },
    ],
    knots: [],
  },
  'choseong-jungseong-mixed-jongseong': {
    // 섞인 홀자의 가로(ㅗ) · 세로(ㅏ)는 따로 간다(하니무스 2026-12-03 19:09). 세로 틈은 위(닿자|ㅏ) · 아래(ㅗ|ㅏ), 받침 위 틈은 ㅗ|받침 · ㅏ|받침.
    seams: [
      { id: 'v', axis: 'x', a: [f('CH', 'right')], b: [f('JU_V', 'left')] },
      { id: 'h0', axis: 'y', a: [f('CH', 'bottom')], b: [f('JU_H', 'top')] },
      { id: 'v1', axis: 'x', a: [f('JU_H', 'right')], b: [f('JU_V', 'left')] },
      { id: 'h', axis: 'y', a: [f('JU_H', 'bottom')], b: [f('JO', 'top')] },
      { id: 'hV', axis: 'y', a: [f('JU_V', 'bottom')], b: [f('JO', 'top')] },
    ],
    // 위 점(닿자 · ㅗ · ㅏ), 아래 점(ㅗ · ㅏ · 받침). 점마다 따로(하니무스 18:10).
    knots: [{ id: 'k0', seams: ['v', 'h0'] }, { id: 'k', seams: ['v1', 'h', 'hV'] }],
  },
}

/**
 * 끈 양을 담는 자리. 같은 짜임 전체가 한 값을 쓴다(「차이로 더하기」 — 글자마다 제 칸에 같은 양을 더한다).
 * 가 · 각의 닿자|홀자 세로 경계는 묶는다(거북이 400 여덟 뿌리 상관 0.80). 닿자 아래 가로 경계는 따로(−0.26, 가설).
 */
const TIED_SIDE = new Set<LayoutType>(['choseong-jungseong-vertical', 'choseong-jungseong-vertical-jongseong'])
export const scopeOf = (layout: LayoutType, face: Face): string =>
  TIED_SIDE.has(layout) && ((face.part === 'CH' && face.edge === 'right') || (face.part === 'JU' && face.edge === 'left')) ? 'side' : layout
export const offsetKey = (layout: LayoutType, face: Face) => `${scopeOf(layout, face)}|${faceKey(face)}`
/** 면 옮긴 양(em, +는 오른쪽 · 아래). 키 = `offsetKey`. */
export type Offsets = Readonly<Record<string, number>>

/** 칸이 이보다 작아지지는 않게(가설, 손 맞춤). */
export const MIN_BOX = 0.05
/** 바탕 잼에 같이 넣는 ㅗ 꼭지 길이(em) 열쇠. */
export const KKOKJI_KEY = 'kkokji'
/** ㅗ 꼭지 최소 길이(em). 가설 — 손 맞춤(400 본문 고딕 꼭지 길이의 대략 절반 아래). */
export const KKOKJI_MIN = 0.03
/** 바탕 잼에 같이 넣는 위 틈 둘(꼭지 틈 · 보 틈, em)과 꼭지 위 닿자 잉크 밑의 높이 비. `kkokjiGapsOf`가 잰다. */
export const KGAP_KEY = 'hK'
export const BOGAP_KEY = 'hB'
export const BAR_KEY = 'bar'
/** 이음이 아닌 바탕 열쇠(틈 최소 깜빡임에서 뺀다 · 위 틈 둘은 h0으로 깜빡인다). */
export const NOT_SEAM = new Set([KKOKJI_KEY, BAR_KEY])
/** 틈 최소 = 지금 엔진 틈 바닥. 400에서는 0.2 × 획이 0.025em보다 작아 0.025em(`engineGapOf`). */
export const GAP_FLOOR = engineGapOf(0)

function moveEdge(box: BoxConfig, edge: Edge, d: number): BoxConfig {
  if (edge === 'left') return { ...box, x: box.x + d, width: box.width - d }
  if (edge === 'right') return { ...box, width: box.width + d }
  if (edge === 'top') return { ...box, y: box.y + d, height: box.height - d }
  return { ...box, height: box.height + d }
}

/** 닿자 크기(칸 안 잉크): 첫닿자 · 받침 칸을 제 가운데를 붙든 채 가로세로 같이(빚기 판 `jamo`와 같은 뜻). */
function scaleBox(box: BoxConfig, k: number): BoxConfig {
  const w = box.width * k, h = box.height * k
  return { ...box, x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h }
}

export interface Shape {
  offsets: Offsets
  /** 닿자 크기 배율. */
  jamo: number
  /** 틈 배수(짜임 전체). 이음마다 잰 처음 틈 × (배수 − 1)만큼 양쪽 면을 반씩 벌린다. */
  gapScale: number
}

/**
 * 풀린 칸 → 끈 칸. 순서: 닿자 크기 → 끈 면 → 틈 배수.
 * `baseGap`(이음 id → 처음 잉크 틈, em)은 틈 배수에만 쓴다. 없으면 틈 배수를 안 입힌다.
 */
export function shapedBoxes(boxes: Partial<Record<Part, BoxConfig>>, layout: LayoutType, shape: Shape, baseGap?: Readonly<Record<string, number>>): Partial<Record<Part, BoxConfig>> {
  const out: Partial<Record<Part, BoxConfig>> = { ...boxes }
  if (shape.jamo !== 1) for (const part of ['CH', 'JO'] as const) { const box = out[part]; if (box) out[part] = scaleBox(box, shape.jamo) }
  const def = SEAMS_OF[layout]
  if (!def) return out
  const done = new Set<string>()
  for (const seam of def.seams) for (const face of [...seam.a, ...seam.b]) {
    const key = faceKey(face)
    if (done.has(key)) continue
    done.add(key)
    const d = shape.offsets[offsetKey(layout, face)] ?? 0
    const box = out[face.part]
    if (box && d) out[face.part] = moveEdge(box, face.edge, d)
  }
  // 위끝은 내려가기만(처음 자리보다 위로는 안 뚫는다, 하니무스 12-03 22:28 솩 「ㅏ가 너무 위로 뚫고 올라갔니」). 위로 끌면 예전처럼 위끝을 붙든 채 늘어난다.
  { const d = Math.max(0, shape.offsets[offsetKey(layout, VOWEL_TOP)] ?? 0); const box = out.JU_V; if (box && d) out.JU_V = moveEdge(box, 'top', d) }
  if (shape.gapScale !== 1 && baseGap) {
    // 이음마다 늘(줄)일 양. 틈 최소 밑으로는 안 간다.
    const extra: Record<string, number> = {}
    for (const seam of def.seams) {
      const g = baseGap[seam.id]
      if (g === undefined) continue
      extra[seam.id] = Math.max(g * shape.gapScale, Math.min(g, GAP_FLOOR)) - g
    }
    const kkokji = baseGap[KKOKJI_KEY], kGap = baseGap[KGAP_KEY], boGap = baseGap[BOGAP_KEY], bar = baseGap[BAR_KEY]
    const lower = layout === 'choseong-jungseong-horizontal-jongseong', mixed = layout === 'choseong-jungseong-mixed-jongseong'
    if ((lower || mixed) && kkokji !== undefined && kGap !== undefined && boGap !== undefined && bar !== undefined) {
      // ㅗ가 든 짜임(곡 · 속 · 곽 · 솩): 보는 제자리 · 굵기 · 길이 그대로. 바깥 벽(닿자 꼭대기 · 받침 바닥)도 그대로.
      // 위 틈은 둘이다 — 닿자 ↔ 보, 닿자 ↔ 꼭지(하니무스 2026-12-03 「곡에서 꼭지랑 닿자 사이도 틈 아니니?」). 둘 다 같은 배수로.
      // 보 틈: 닿자 밑변이 물러나 맞춘다. 꼭지 틈: 닿자가 물러난 만큼 꼭지 위 잉크도 조금 오르고(어림 `bar`), 모자란 만큼 꼭지가 먼저 짧아진다(최소 길이까지).
      // 꼭지가 다 줄었는데도 모자라면 닿자가 더 낮아진다. 아래 틈은 받침 윗변이 물러나 맞춘다. 19:27 「ㅇㅇ」 순서(꼭지 먼저 → 닿자 · 받침).
      const target = (g: number) => Math.max(g * shape.gapScale, Math.min(g, GAP_FLOOR))
      const U: Part = mixed ? 'JU_H' : 'JU'
      const move = (part: Part, edge: Edge, d: number) => { const box = out[part]; if (box && d) out[part] = moveEdge(box, edge, d) }
      const eB = target(boGap) - boGap
      const dK = target(kGap) - kGap - eB * bar
      const cut = Math.min(dK, Math.max(0, kkokji - KKOKJI_MIN))
      const rest = dK - cut
      // 닿자 칸은 처음 높이의 65% 아래로는 안 줄인다(가설, 손 맞춤 — 더 줄이면 엔진이 닿자를 위로 밀어 바깥 벽이 움직였다).
      const chH = out.CH?.height ?? 0
      move('CH', 'bottom', -Math.min(eB + (rest > 0 ? rest / Math.max(bar, 0.3) : 0), chH * 0.35))
      move(U, 'top', cut)
      const eH = extra.h ?? 0
      move('JO', 'top', eH)
      if (mixed) {
        // ㅏ: 받침 위 틈은 ㅏ 밑변이 나머지를, 세로 틈은 ㅗ 오른끝(보 길이 그대로) 대신 ㅏ 왼변이, 닿자 옆은 닿자 오른변이 나머지를.
        move('JU_V', 'bottom', -((extra.hV ?? 0) - eH))
        const eV1 = extra.v1 ?? 0
        move('JU_V', 'left', eV1)
        move('CH', 'right', -((extra.v ?? 0) - eV1))
      }
    } else {
      for (const seam of def.seams) {
        const half = (extra[seam.id] ?? 0) / 2
        if (!half) continue
        for (const face of seam.a) { const box = out[face.part]; if (box) out[face.part] = moveEdge(box, face.edge, -half) }
        for (const face of seam.b) { const box = out[face.part]; if (box) out[face.part] = moveEdge(box, face.edge, half) }
      }
    }
  }
  return out
}

/** 끌기 하나: 무엇을 잡았나. */
export type Grip =
  | { kind: 'seam'; seam: Seam }
  | { kind: 'face'; seam: Seam; face: Face; side: 'a' | 'b' }
  | { kind: 'knot'; knot: Knot; seams: readonly Seam[] }

/** 잡은 것을 (dx, dy)em 끌면 바뀌는 면과 양. 이음 · 점은 양쪽 면이 같이(틈 그대로), 면은 그것만. */
/** 이음에 안 드는 면 중 끌기로 옮기는 것: 세로 홀자 위끝(섞임 + 받침에서 홀자 통째로). */
const VOWEL_TOP: Face = { part: 'JU_V', edge: 'top' }

export function movesOf(grip: Grip, dx: number, dy: number): { face: Face; d: number }[] {
  const along = (seam: Seam) => (seam.axis === 'x' ? dx : dy)
  const whole = (seam: Seam) => [...seam.a, ...seam.b].map((face) => ({ face, d: along(seam) }))
  if (grip.kind === 'seam') return whole(grip.seam)
  if (grip.kind === 'face') return [{ face: grip.face, d: along(grip.seam) }]
  const out = new Map<string, { face: Face; d: number }>()
  for (const seam of grip.seams) for (const move of whole(seam)) out.set(faceKey(move.face), move)
  // 섞임 + 받침에서 홀자 통째로(w): 세로 홀자 위끝도 같이 — 위끝을 붙들면 ㅓ가 늘어나기만 해 곁줄기가 덜 내려가고 ㅜ가 거기 닿아 멈췄다(줙, 하니무스 12-03 22:19).
  if (grip.knot.id === 'w' && grip.seams.some((seam) => seam.id === 'hV')) out.set(faceKey(VOWEL_TOP), { face: VOWEL_TOP, d: dy })
  return [...out.values()]
}

/** 끌기 시작 때 글자 하나에서 잰 것. */
export interface GlyphAtStart {
  layout: LayoutType
  /** 이음 id → 지금 잉크 틈(em, 가장 좁은 곳). */
  gap: Readonly<Record<string, number>>
  boxes: Partial<Record<Part, BoxConfig>>
}

/**
 * 끈 양을 틈 최소 · 칸 최소 안으로 줄인다. 같이 바뀌는 글자(같은 짜임 · 묶인 경계) 모두에서 지켜야 한다.
 * 틈은 「면이 간 만큼 잉크도 간다」로 미리 센다(가설 — 획 두께는 그대로라 잉크 끝이 칸 변을 따라간다). 그린 뒤 실제로 다시 잰다.
 * 돌려주는 `stopped`는 끝에 걸린 이음 id(빨강으로 잠깐 보일 것), 칸 최소에 걸렸으면 'box'.
 */
export function clampMove(grip: Grip, dx: number, dy: number, origin: LayoutType, glyphs: readonly GlyphAtStart[], floor = GAP_FLOOR): { dx: number; dy: number; stopped: string | null } {
  if (blocked(grip, dx, dy, origin, glyphs, floor) === null) return { dx, dy, stopped: null }
  // 가로 · 세로를 따로 줄인다. 한 축이 막혔다고 다른 축까지 같은 비율로 줄이면, 손을 멀리 끌수록 글자가 처음 자리로 되돌아갔다(하니무스 2026-12-03 「원점으로 튕김」).
  const along = (fixedX: number, wantY: number, axis: 'x' | 'y') => {
    const at = (t: number) => (axis === 'x' ? blocked(grip, dx * t, 0, origin, glyphs, floor) : blocked(grip, fixedX, wantY * t, origin, glyphs, floor))
    if (at(1) === null) return { t: 1, stopped: null as string | null }
    let lo = 0, hi = 1
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (at(mid) === null) lo = mid; else hi = mid }
    return { t: lo, stopped: at(hi) }
  }
  const x = along(0, 0, 'x')
  const y = along(dx * x.t, dy, 'y')
  return { dx: dx * x.t, dy: dy * y.t, stopped: y.stopped ?? x.stopped }
}

/** 이 글자에 실제로 닿는 면 옮김(같은 열쇠 = 같은 자리를 쓰는 면만). */
export function movesHere(moves: readonly { face: Face; d: number }[], origin: LayoutType, layout: LayoutType): Map<string, number> {
  const out = new Map<string, number>()
  for (const move of moves) if (offsetKey(origin, move.face) === offsetKey(layout, move.face)) out.set(faceKey(move.face), move.d)
  return out
}

function blocked(grip: Grip, dx: number, dy: number, origin: LayoutType, glyphs: readonly GlyphAtStart[], floor: number): string | null {
  const moves = movesOf(grip, dx, dy)
  for (const glyph of glyphs) {
    const def = SEAMS_OF[glyph.layout]
    if (!def) continue
    const moved = movesHere(moves, origin, glyph.layout)
    if (moved.size === 0) continue
    for (const seam of def.seams) {
      const g = glyph.gap[seam.id]
      if (g === undefined) continue
      const aMax = Math.max(...seam.a.map((face) => moved.get(faceKey(face)) ?? 0))
      const bMin = Math.min(...seam.b.map((face) => moved.get(faceKey(face)) ?? 0))
      const shrink = aMax - bMin
      if (shrink > 1e-9 && g - shrink < floor) return seam.id
    }
    for (const [part, box] of Object.entries(glyph.boxes) as [Part, BoxConfig][]) {
      let b = box
      for (const move of moves) if (move.face.part === part && moved.has(faceKey(move.face))) b = moveEdge(b, move.face.edge, move.d)
      if ((b.width < MIN_BOX && b.width < box.width - 1e-9) || (b.height < MIN_BOX && b.height < box.height - 1e-9)) return 'box'
    }
  }
  return null
}
