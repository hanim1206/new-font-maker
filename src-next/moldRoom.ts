import { off } from './moldOff'
import type { HaloStroke } from './moldHalo'
import type { BoxConfig, DecomposedSyllable, Part } from '../src/types'
import visCenter from './moldVisCenter.json'

/**
 * 틈 규칙 = 식 D 「보이는 가운데」(하니무스 2026-12-03 14:48 「1번 사다리로 옮겨 보자」, 카드 1번 「첫닿자 · 받침 다 D로」).
 * 사다리의 흐림 선 세 칸(옆 · 위 · 받침)의 「무엇을 보정하나」만 빌리고, 자리는 거북이 식 D로 정한다(board/map/2026-12-03-0040 · 0840).
 * 옛 「남은 자리 비례」의 닿자 · 받침 이름 표(4,476칸)는 뺐다. 이름 표 0, 상수는 묶음마다 시작 s · 몫 r 둘.
 *
 * 보이는 가운데 = 0.5 × 잉크 무게중심 + 0.5 × 잉크 상자 가운데(반반은 임시 고정, 0.4~0.6에서 거의 같음).
 * 1. 첫닿자: 보이는 가운데를 「시작 s ~ 홀자 벽」의 r 자리에 둔다. 옆 짜임은 x, 아래 · 섞임은 y.
 *    벽 = 옆: 높이가 닿자의 반 넘는 첫 기둥 왼면 / 아래 · 섞임: 닿자 폭 안에서 폭이 닿자의 0.6 넘는 첫 가로줄기 윗면(문턱 임시).
 *    곁줄기 · 꼭지가 있으면 벽을 곁줄기 끝 쪽으로 20%(`ROOM_ARM`, 고양이 11-29).
 * 2. 섞임 좌우: 보이는 가운데 x를 「글자 원점 ~ 가장 긴 기둥 왼면」의 r 자리에.
 * 3. 받침 위아래: 받침 보이는 가운데 y를 「받침 아래 시작 s ~ 위 자소 아래 벽」의 r 자리에(아래에서 위로 잼, 식 D ④).
 *    위 자소 아래 벽 = 받침 폭 안 위 자소 잉크 맨 아래. 아래 · 섞임 짜임은 폭이 받침의 0.6 넘는 가로줄기 아래면에서 맨 아래 쪽 20%.
 *    받침 좌우: 보이는 가운데 x = 「첫닿자 왼끝 ~ 기둥 오른끝」 가운데 + 한 값(짜임마다). 좌우 식은 아직 없어 임시(이름 표 대신 한 값).
 * 4. 틈 최소값: 첫닿자와 기둥(가로줄기)의 축 방향 틈이 최소보다 작으면 바깥으로 민다. 400 11px, 900 닫힘 6 · 반트임 4 · 트임 3.4px.
 *    닫힘은 닿자 잉크에서 잰다(홀자 쪽 끝 10% 띠에 잉크가 있는 줄의 몫, 고양이 openness.py와 같은 셈).
 * 400 → 900 사이 굵기는 s · r을 곧게 잇는다(가설). 넘칠 때 굵기 → 칸 줄이기는 아직 없다.
 * 상수: `moldVisCenter.json`(`scripts/reference-lab/gap-room/make_vis_center.py`, 본문 고딕 8 뿌리 가운데 글자 · 900은 뿌리 넷).
 *
 * 숫자는 모두 고양이 캔버스 px(338칸, 1px = 글자 칸의 1/260 = 글자 높이 0.43%) 그대로 쓰고, 칸 좌표로는 `PX`로 옮긴다.
 * 캔버스 원점: x = 31(글자 원점), y = 31.2(노토 틀 1000u 칸 윗변 — 평균 칸 윗면 · 왼면과 맞춰 잼, 2026-11-30 비버, 흩어짐 1px 안팎).
 */

/** 칸 좌표 1 = 260px. */
export const PX = 260
const ORIGIN = { x: 31, y: 31.2 }
/** 글자 원점 x(고양이 `LEFT` 31px). */
const LEFT_PX = 31
/** 곁줄기 · 꼭지가 벽을 옮기는 몫(고양이 2026-11-29 22:35 「ㅇㅇ완전괜춘」). */
export const ROOM_ARM = 0.2
/** 보이는 가운데의 무게중심 몫(식 D 반반, 임시). */
export const VIS_LAMBDA = 0.5
/** 틈 최소값(px). 400은 트임과 상관없이 11, 900은 닿자 홀자 쪽 면이 닫힌 정도로 셋(고양이 open4.py, 뿌리 넷). */
export const GAP_MIN = { 400: 11, 900: { closed: 6, half: 4, open: 3.4 } } as const
/** 임시: 굵을 때 받침이 식 D로 올라가며 위 잉크와 남기는 틈(px). 새 값을 짓지 않고 900 닫힘 틈 최소값을 빌렸다(기둥 밑과 받침 가로줄기는 면끼리 마주 본다). */
const FINAL_TOUCH = GAP_MIN[900].closed
/** 닫힘 문턱(고양이 openness.py, 임시): 0.6 넘으면 닫힘, 0.25 넘으면 반트임. */
const CLOSED_AT = 0.6, HALF_AT = 0.25

export type RoomFamily = 'side' | 'below' | 'mixed'
const SIDE = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅣ', BELOW = 'ㅗㅛㅜㅠㅡ', MIXED = 'ㅘㅙㅚㅝㅞㅟㅢ'
export function roomFamilyOf(medial: string | undefined): RoomFamily | null {
  if (!medial) return null
  return SIDE.includes(medial) ? 'side' : BELOW.includes(medial) ? 'below' : MIXED.includes(medial) ? 'mixed' : null
}

interface Fit { s: number; r: number }
interface FamFit { main: Fit; x?: Fit; fy?: Fit; fx?: { bo: number } }
type Table = Record<RoomFamily, FamFit>
const VC = visCenter as unknown as { '400': Table; '900': Table; '400F': Table; '900F': Table }
export type VisKey = 'main' | 'x' | 'fy'

/** 식 D 상수(시작 s · 몫 r). 받침 유무로 묶음을 고르고, 굵기 사이(t = 0 → 400, 1 → 900)는 잇는다(가설). */
export function visFitOf(fam: RoomFamily, withFinal: boolean, key: VisKey, t: number): Fit | undefined {
  const a = VC[withFinal ? '400F' : '400'][fam]?.[key], b = VC[withFinal ? '900F' : '900'][fam]?.[key]
  if (!a) return undefined
  if (!b || t <= 0) return a
  const k = Math.min(1, t)
  return { s: a.s + (b.s - a.s) * k, r: a.r + (b.r - a.r) * k }
}
/** 받침 좌우 한 값(px). */
export function finalOffsetOf(fam: RoomFamily, t: number): number | undefined {
  const a = VC['400F'][fam]?.fx?.bo, b = VC['900F'][fam]?.fx?.bo
  if (a === undefined) return undefined
  return b === undefined ? a : a + (b - a) * Math.max(0, Math.min(1, t))
}
export type Openness = 'closed' | 'half' | 'open'
export const opennessOfClosed = (closed: number): Openness => closed >= CLOSED_AT ? 'closed' : closed >= HALF_AT ? 'half' : 'open'
/** 틈 최소값(px). */
export function gapMinOf(openness: Openness, t: number): number {
  const end = GAP_MIN[900][openness]
  return GAP_MIN[400] + (end - GAP_MIN[400]) * Math.max(0, Math.min(1, t))
}

/* ── 잉크를 고양이 캔버스 px 격자에 칠한다(획 중심선 + 두께, 둥근 · 각진 끝) ── */
const PAD = 80, GRID = 338 + 2 * PAD
interface Mask { on: Uint8Array; x0: number; x1: number; y0: number; y1: number }
const pxX = (x: number) => ORIGIN.x + x * PX + PAD, pxY = (y: number) => ORIGIN.y + y * PX + PAD
function segThick(stroke: HaloStroke, a: { x: number; y: number }, b: { x: number; y: number }) {
  if (!stroke.thick) return stroke.thickness
  const l = Math.hypot(b.x - a.x, b.y - a.y), u = l < 1e-9 ? 0.5 : ((b.y - a.y) / l) ** 2
  return stroke.thickness * (stroke.thick.v * u + stroke.thick.h * (1 - u))
}
function maskOf(strokes: readonly HaloStroke[]): Mask | null {
  const on = new Uint8Array(GRID * GRID)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const stroke of strokes) {
    const pts = stroke.closed && stroke.points.length > 2 ? [...stroke.points, stroke.points[0]] : stroke.points
    const segs = pts.length === 1 ? [[pts[0], pts[0]] as const] : pts.slice(1).map((b, i) => [pts[i], b] as const)
    const open = !stroke.closed && stroke.cap && stroke.cap !== 'round'
    segs.forEach(([a, b], at) => {
      const h = segThick(stroke, a, b) / 2 * PX
      const ax = pxX(a.x), ay = pxY(a.y), bx = pxX(b.x), by = pxY(b.y), dx = bx - ax, dy = by - ay, ll = dx * dx + dy * dy, len = Math.sqrt(ll)
      const reachStart = open && at === 0 ? (stroke.cap === 'square' ? h : 0) : Infinity
      const reachEnd = open && at === segs.length - 1 ? (stroke.cap === 'square' ? h : 0) : Infinity
      const ix0 = Math.max(0, Math.floor(Math.min(ax, bx) - h - 1)), ix1 = Math.min(GRID - 1, Math.ceil(Math.max(ax, bx) + h + 1))
      const iy0 = Math.max(0, Math.floor(Math.min(ay, by) - h - 1)), iy1 = Math.min(GRID - 1, Math.ceil(Math.max(ay, by) + h + 1))
      for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
        const px = ix + 0.5, py = iy + 0.5
        const raw = ll < 1e-12 ? 0 : ((px - ax) * dx + (py - ay) * dy) / ll
        const t = Math.max(0, Math.min(1, raw))
        let inside: boolean
        const beyond = raw < 0 ? -raw * len - reachStart : raw > 1 ? (raw - 1) * len - reachEnd : -Infinity
        if (beyond > -Infinity && len > 1e-9 && (raw < 0 ? reachStart : reachEnd) !== Infinity) {
          // 각진 끝: 끝 너머는 끝 모양이 허락한 만큼만, 옆으로는 반 두께.
          inside = beyond <= 0 && Math.abs((px - ax) * dy - (py - ay) * dx) / len <= h
        } else inside = Math.hypot(px - ax - t * dx, py - ay - t * dy) <= h
        if (!inside) continue
        on[iy * GRID + ix] = 1
        if (ix < x0) x0 = ix; if (ix > x1) x1 = ix; if (iy < y0) y0 = iy; if (iy > y1) y1 = iy
      }
    })
  }
  return x0 <= x1 ? { on, x0, x1, y0, y1 } : null
}


/** 보이는 가운데(px, 격자 좌표): 0.5 × 잉크 무게중심 + 0.5 × 상자 가운데. */
function visOf(m: Mask, axis: 'x' | 'y'): number {
  let sum = 0, n = 0
  for (let y = m.y0; y <= m.y1; y++) for (let x = m.x0; x <= m.x1; x++) if (m.on[y * GRID + x]) { sum += axis === 'x' ? x : y; n++ }
  const box = axis === 'x' ? (m.x0 + m.x1) / 2 : (m.y0 + m.y1) / 2
  return n ? VIS_LAMBDA * (sum / n) + (1 - VIS_LAMBDA) * box : box
}
/** 닿자 홀자 쪽 면의 닫힘(0~1): 옆이면 오른끝 10% 띠, 아래 · 섞임이면 아래끝 10% 띠에 잉크가 있는 줄(열)의 몫. */
function closedOf(m: Mask, family: RoomFamily): number {
  let hit = 0, all = 0
  if (family === 'side') {
    const from = m.x1 - Math.floor(0.1 * (m.x1 - m.x0))
    for (let y = m.y0; y <= m.y1; y++) { all++; for (let x = from; x <= m.x1; x++) if (m.on[y * GRID + x]) { hit++; break } }
  } else {
    const from = m.y1 - Math.floor(0.1 * (m.y1 - m.y0))
    for (let x = m.x0; x <= m.x1; x++) { all++; for (let y = from; y <= m.y1; y++) if (m.on[y * GRID + x]) { hit++; break } }
  }
  return all ? hit / all : 0
}
/** 줄기 하나로 치는 폭(두께의 배수, 임시): 아래 끝 띠의 잉크 폭이 이 안이면 「줄기 끝」이다. ㅅ · ㅈ처럼 다리 둘이 내려오면 넘는다. */
export const STEM_TIP_WIDTH = 1.5
/** 첫닿자 아래 끝(높이의 10% 띠)이 줄기 하나의 끝인가 — ㄱ · ㅋ의 내림. 띠에 잉크가 있는 열 수 ≤ 두께 × `STEM_TIP_WIDTH`. */
function stemTipOf(m: Mask, strokes: readonly HaloStroke[]): boolean {
  const thick = Math.max(0, ...strokes.filter((s) => s.part === 'CH').map((s) => s.thickness * (s.thick?.v ?? 1))) * PX
  if (!thick) return false
  const from = m.y1 - Math.floor(0.1 * (m.y1 - m.y0))
  let cols = 0
  for (let x = m.x0; x <= m.x1; x++) for (let y = from; y <= m.y1; y++) if (m.on[y * GRID + x]) { cols++; break }
  return cols <= STEM_TIP_WIDTH * thick
}
function stemColumns(V: Uint8Array, m: Mask) {
  let maxCol = 0
  const col = new Int32Array(GRID)
  for (let x = m.x0; x <= m.x1; x++) { let n = 0; for (let y = m.y0; y <= m.y1; y++) n += V[y * GRID + x]; col[x] = n; if (n > maxCol) maxCol = n }
  return { col, maxCol }
}

export interface RoomFit {
  family: RoomFamily
  /** 첫닿자를 옮긴 양(칸 좌표). */
  dx: number
  dy: number
  /** 받침을 옮긴 양(칸 좌표). */
  finalDx: number
  finalDy: number
  /** 재기용(px): 시작 · 벽 · 기둥(가로줄기) 면 · 보이는 가운데(고치기 전) · 몫 r · 틈(고친 뒤) · 틈 최소. */
  start: number
  wall: number
  pillar: number
  center: number
  ratio: number
  gap: number
  gapMin: number
  /** 틈 최소값이 민 양(px, 0이면 안 밂). */
  pushed: number
  /** 첫닿자 홀자 쪽 끝이 줄기 하나의 끝(ㄱ 내림) — 틈 최소값을 안 걸고 닿는 것까지 둔다. */
  tip: boolean
}

/**
 * 한 글자에 식 D를 입힌다. `strokes`는 지금 칸에 그려질 잉크(중심선 + 두께), `t`는 400 → 900 사이 몫.
 * 사다리 스위치: `haloSide`(옆 짜임 첫닿자 + 섞임 좌우) · `haloTop`(아래 · 섞임 위아래) · `haloFinal`(받침) · `gapFloor`(틈 최소값).
 */
export function roomFit(syllable: Pick<DecomposedSyllable, 'choseong' | 'jungseong' | 'jongseong'>, strokes: readonly HaloStroke[], t: number): RoomFit | null {
  const initial = syllable.choseong?.char, family = roomFamilyOf(syllable.jungseong?.char), final = syllable.jongseong?.char ?? ''
  if (!initial || !family) return null
  const ch = maskOf(strokes.filter((s) => s.part === 'CH')), vowel = maskOf(strokes.filter((s) => s.part !== 'CH' && s.part !== 'JO'))
  if (!ch || !vowel) return null
  const withFinal = !!final
  const fit = visFitOf(family, withFinal, 'main', t)
  if (!fit) return null
  const V = vowel.on
  const main = family === 'side' ? !off('haloSide') : !off('haloTop')
  const gapOn = !off('gapFloor')
  let dx = 0, dy = 0
  // 2. 섞임 좌우 먼저(위아래 벽은 닿자 폭 안에서 재므로 좌우가 정해진 뒤에).
  if (family === 'mixed' && !off('haloSide')) {
    const fx = visFitOf(family, withFinal, 'x', t)
    const { col, maxCol } = stemColumns(V, vowel)
    let stem = -1
    for (let x = vowel.x0; x <= vowel.x1; x++) if (col[x] >= 0.8 * maxCol) { stem = x; break }
    if (fx && stem > 0) {
      const a = LEFT_PX + PAD
      dx = a + fx.r * (stem - a) - visOf(ch, 'x')
    }
  }
  const sx = Math.round(dx)
  const cx0 = ch.x0 + sx, cx1 = ch.x1 + sx
  let A = -1, B = -1, hi: number
  if (family === 'side') {
    const H = ch.y1 - ch.y0
    for (let x = vowel.x0; x <= vowel.x1 && A < 0; x++) { let n = 0; for (let y = vowel.y0; y <= vowel.y1; y++) n += V[y * GRID + x]; if (n >= 0.5 * H) A = x }
    for (let x = vowel.x0; x <= vowel.x1 && B < 0; x++) for (let y = ch.y0; y <= ch.y1; y++) if (V[y * GRID + x]) { B = x; break }
    hi = ch.x1
  } else {
    const W = cx1 - cx0
    for (let y = vowel.y0; y <= vowel.y1 && A < 0; y++) { let n = 0; for (let x = Math.max(cx0, 0); x <= Math.min(cx1, GRID - 1); x++) n += V[y * GRID + x]; if (n >= 0.6 * W) A = y }
    for (let y = vowel.y0; y <= vowel.y1 && B < 0; y++) for (let x = Math.max(cx0, 0); x <= Math.min(cx1, GRID - 1); x++) if (V[y * GRID + x]) { B = y; break }
    hi = ch.y1
  }
  if (A < 0 || B < 0) return null
  B = Math.min(A, B)
  const start = fit.s + PAD
  const wall = A + ROOM_ARM * (B - A), c = visOf(ch, family === 'side' ? 'x' : 'y')
  // 보이는 가운데를 옮기는 양 = 상자를 옮기는 양(모양 그대로 옮김).
  let move = main ? start + fit.r * (wall - start) - c : 0
  // 틈 최소값은 첫닿자 ↔ 기둥 · 보 사이에만 건다(하니무스 2026-12-04, 거북이 「틈 규칙 C040 새 가르기로 다시」). 꼭지 · 곁줄기는 애초에 안 잰다(A = 큰 줄기).
  // ㄱ · ㅋ 내림처럼 닿자의 홀자 쪽 끝이 줄기 하나의 끝이면 보에 닿아도 된다(겹치지만 않게) — 본문 고딕이 그 칸을 일부러 붙인다.
  const tip = family !== 'side' && !off('gapTip') && stemTipOf(ch, strokes)
  const gapMin = tip ? 0 : gapMinOf(opennessOfClosed(closedOf(ch, family)), t)
  let pushed = 0
  if (gapOn && A - (hi + move) < gapMin) { const to = A - gapMin - hi; pushed = move - to; move = to }
  if (family === 'side') dx = move; else dy = move
  // 3. 받침: 위아래 = 식 D(아래에서 위로), 좌우 = 「첫닿자 왼끝 ~ 기둥 오른끝」 가운데 + 한 값.
  let finalDx = 0, finalDy = 0
  if (final && !off('haloFinal')) {
    const jo = maskOf(strokes.filter((s) => s.part === 'JO'))
    if (jo) {
      let R = vowel.x1
      if (family !== 'below') {
        const { col, maxCol } = stemColumns(V, vowel)
        for (let x = vowel.x1; x >= vowel.x0; x--) if (col[x] >= 0.8 * maxCol) { R = x; break }
      }
      const bo = finalOffsetOf(family, t)
      if (bo !== undefined) finalDx = ((ch.x0 + dx + R) / 2 + bo - visOf(jo, 'x')) / PX
      const fy = visFitOf(family, true, 'fy', t)
      if (fy) {
        // 위 자소(옮긴 첫닿자 + 홀자) 가운데 받침 폭 안 잉크: 맨 아래 줄 · 폭이 받침 0.6 넘는 가로줄기 아래면.
        const mdx = Math.round(dx), mdy = Math.round(dy), Wb = jo.x1 - jo.x0
        let low = -1, wide = -1
        for (let y = Math.min(vowel.y0, ch.y0 + mdy); y <= Math.max(vowel.y1, ch.y1 + mdy); y++) {
          let n = 0
          for (let x = jo.x0; x <= jo.x1; x++) {
            const cy = y - mdy, cx = x - mdx
            const inCh = cy >= 0 && cy < GRID && cx >= 0 && cx < GRID && ch.on[cy * GRID + cx]
            if (inCh || (y >= 0 && y < GRID && V[y * GRID + x])) n++
          }
          if (n > 0) low = y
          if (n >= 0.6 * Wb) wide = y
        }
        if (low >= 0) {
          const Aup = family !== 'side' && wide >= 0 ? wide : low
          // 아래에서 위로 잰다: 좌표를 뒤집어(−y) 같은 셈.
          const wallF = -(Aup + ROOM_ARM * (low - Aup)), startF = fy.s - PAD
          const target = startF + fy.r * (wallF - startF)
          finalDy = -(target - -visOf(jo, 'y')) / PX
          // 받침은 위 잉크에 닿도록 올라가지 않는다: 같은 세로줄에서 마주 보는 틈(받침 윗변 ↔ 그 위 가장 가까운 잉크)이 `FINAL_TOUCH`보다 좁아지면 거기서 멈춘다. 처음부터 더 좁으면 안 올린다. 굵을 때만(t > 0) — 처음 굵기 글자는 그대로다.
          // 식 D는 섞임 · 아래 짜임에서 보(넓은 가로줄기)를 보고 받침을 올리므로, 받침 칸이 낮아지면 기둥 밑에 닿았다(다람쥐 검수 2026-12-04: 굵기 15 「줙」).
          if (!off('finalTouch') && t > 0 && finalDy < 0) {
            let room = Infinity
            for (let x = jo.x0; x <= jo.x1; x++) {
              let top = -1
              for (let y = jo.y0; y <= jo.y1; y++) if (jo.on[y * GRID + x]) { top = y; break }
              if (top < 0) continue
              for (let y = top - 1; y >= 0 && top - y - 1 < room; y--) {
                const cy = y - mdy, cx = x - mdx
                if (V[y * GRID + x] || (cy >= 0 && cy < GRID && cx >= 0 && cx < GRID && ch.on[cy * GRID + cx])) { room = top - y - 1; break }
              }
            }
            if (room + finalDy * PX < FINAL_TOUCH) finalDy = Math.min(0, -(room - FINAL_TOUCH) / PX)
          }
        }
      }
    }
  }
  return { family, dx: dx / PX, dy: dy / PX, finalDx, finalDy, start: start - PAD, wall: wall - PAD, pillar: A - PAD, center: c - PAD, ratio: fit.r, gap: A - (hi + move), gapMin, pushed, tip }
}

type Boxes = Partial<Record<Part, BoxConfig>>
/** 규칙 결과를 칸에 옮긴다: 첫닿자 칸 · 받침 칸을 통째로 옮긴다(크기 · 모양은 그대로). 사용자가 손으로 옮긴 칸(`keep`)은 그대로 둔다(C037). */
export function roomBoxes(boxes: Boxes, fit: RoomFit | null, keep?: ReadonlySet<Part>): Boxes {
  if (!fit) return boxes
  const out = { ...boxes }
  if (out.CH && !keep?.has('CH') && (fit.dx || fit.dy)) out.CH = { ...out.CH, x: out.CH.x + fit.dx, y: out.CH.y + fit.dy }
  if (out.JO && !keep?.has('JO') && (fit.finalDx || fit.finalDy)) out.JO = { ...out.JO, x: out.JO.x + fit.finalDx, y: out.JO.y + fit.finalDy }
  return out
}
/** 옛 흐림 선 대신 이 규칙을 쓰나. 주소 `?off=roomRule`이면 옛 흐림 선(되돌려 보기용, 사다리에는 없음). */
export const ROOM_RULE = () => !off('roomRule')
