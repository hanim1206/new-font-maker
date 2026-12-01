import { off } from './moldOff'
import type { HaloStroke } from './moldHalo'
import type { BoxConfig, DecomposedSyllable, Part } from '../src/types'
import roomTable from './moldRoomTable.json'

/**
 * 틈 규칙 「남은 자리 비례」(하니무스 2026-11-30 00:00 카드 「확정, 넘침 단계는 따로」). 사다리 보정의 흐림 선 세 칸(옆 · 위 · 받침)의
 * 「무엇을 보정하나」만 빌리고 숫자는 이 규칙으로 바꾼다(하니무스 2026-11-29 「보정의 개념만 차용하고 정확한 수치는 우리가 지금 연구하고 있는 거 바탕으로」).
 * 규칙 · 숫자: project-files `board/lad/2026-11-30-0020_고양이_틈규칙-확정.md`. 식은 고양이 `study/gap-map/rule.py` · `axis2.py` · `batall.py` ·
 * 조합판 `play.tpl.html` `place`와 같다. 기준 비율 표는 `moldRoomTable.json`(`scripts/reference-lab/gap-room/make_room_table.py`).
 *
 * 1. 첫닿자 자리 = 「남은 자리」 안 같은 비율. 남은 자리 = 글자 바깥 끝(옆: 글자 원점 x, 아래 · 섞임: 모든 글자 잉크 맨 위) ~ 홀자 벽.
 *    벽 = 옆: 높이가 닿자의 반 넘는 첫 기둥 왼면 / 아래 · 섞임: 닿자 폭 안에서 폭이 닿자의 0.6 넘는 첫 가로줄기 윗면(문턱 임시).
 *    곁줄기 · 꼭지가 있으면 벽을 곁줄기 끝 쪽으로 20%. 비율은 기준 글자(옆 ㅏ · ㅑ, 아래 ㅡ · ㅜ · ㅗ, 섞임 ㅢ · ㅟ · ㅘ)에서 잰 표 값.
 * 2. 다른 축: 옆 위아래 · 아래 좌우는 그대로. 섞임 좌우는 「글자 원점 ~ 가장 긴 기둥 왼면」 안 같은 비율.
 * 3. 받침: 높이는 그대로(바닥 칸 값). 좌우 = 「첫닿자 왼끝 ~ 기둥 오른끝」 가운데에서 기준 글자만큼 떨어진 자리.
 * 4. 닿자 크기 · 모양이 바뀌어도 1의 비율은 그대로(표 값이라 자연히).
 * 5. 틈 최소값: 비율대로 놓아 기둥(가로줄기)과의 축 방향 틈이 최소보다 작으면 바깥으로 민다. 400 11px, 900 닫힘 6 · 반트임 4 · 트임 3.4px. 사이 굵기는 잇기(가설).
 * 넘칠 때 굵기 → 칸 줄이기는 아직 연구 중이라 넣지 않는다.
 *
 * 숫자는 모두 고양이 캔버스 px(338칸, 1px = 글자 칸의 1/260 = 글자 높이 0.43%) 그대로 쓰고, 칸 좌표로는 `PX`로 옮긴다.
 * 캔버스 원점: x = 31(글자 원점), y = 31.2(노토 틀 1000u 칸 윗변 — 평균 칸 윗면 · 왼면과 맞춰 잼, 2026-11-30 비버, 흩어짐 1px 안팎).
 */

/** 칸 좌표 1 = 260px. */
export const PX = 260
const ORIGIN = { x: 31, y: 31.2 }
/** 모든 글자 잉크 맨 위(고양이 `TOP` 44px). */
const TOP_PX = 44
/** 글자 원점 x(고양이 `LEFT` 31px). */
const LEFT_PX = 31
/** 곁줄기 · 꼭지가 벽을 옮기는 몫(고양이 2026-11-29 22:35 「ㅇㅇ완전괜춘」, 0 · 0.1 · 0.2 · 0.3 · 0.5 · 1 가운데 오차가 가장 작음). */
export const ROOM_ARM = 0.2
/** 틈 최소값(px). 400은 트임과 상관없이 11, 900은 닿자 홀자 쪽 면이 닫힌 정도로 셋(고양이 open4.py, 뿌리 넷). */
export const GAP_MIN = { 400: 11, 900: { closed: 6, half: 4, open: 3.4 } } as const
/** 닫힘 문턱(고양이 openness.py, 임시): 0.6 넘으면 닫힘, 0.25 넘으면 반트임. */
const CLOSED_AT = 0.6, HALF_AT = 0.25

export type RoomFamily = 'side' | 'below' | 'mixed'
const SIDE = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅣ', BELOW = 'ㅗㅛㅜㅠㅡ', MIXED = 'ㅘㅙㅚㅝㅞㅟㅢ'
export function roomFamilyOf(medial: string | undefined): RoomFamily | null {
  if (!medial) return null
  return SIDE.includes(medial) ? 'side' : BELOW.includes(medial) ? 'below' : MIXED.includes(medial) ? 'mixed' : null
}

interface RoomCell { f: number; closed: number; fx?: number; bo?: number }
type FamTable = Partial<Record<RoomFamily, Record<string, Record<string, RoomCell>>>>
const TABLE = roomTable as unknown as { '400': FamTable; '900': FamTable; '400F': FamTable; '900F': FamTable }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN }
type Key = 'f' | 'fx' | 'bo'
/** 한 굵기 표에서 값: 받침이 있으면 같은 받침 → 그 닿자 받침들 가운데 → 받침 없는 값. */
function cellValue(weight: '400' | '900', fam: RoomFamily, initial: string, final: string, key: Key): number | undefined {
  if (final) {
    const byFinal = TABLE[`${weight}F`][fam]?.[initial]
    const exact = byFinal?.[final]?.[key]
    if (exact !== undefined) return exact
    const all = Object.values(byFinal ?? {}).map((c) => c[key]).filter((v): v is number => v !== undefined)
    if (all.length) return median(all)
    if (key === 'bo') return undefined
  }
  return TABLE[weight][fam]?.[initial]?.['-']?.[key]
}
/** 900 표에 없는 닿자(기준 글자가 붙어 못 잰 칸)는 400 값 + 그 짜임 닿자들의 900 − 400 가운데. */
const shiftCache = new Map<string, number>()
function shift900(fam: RoomFamily, key: Key, withFinal: boolean): number {
  const id = `${fam}|${key}|${withFinal}`
  if (shiftCache.has(id)) return shiftCache.get(id)!
  const a = withFinal ? TABLE['400F'][fam] : TABLE['400'][fam], b = withFinal ? TABLE['900F'][fam] : TABLE['900'][fam]
  const d: number[] = []
  for (const [initial, finals] of Object.entries(b ?? {})) for (const [final, cell] of Object.entries(finals)) {
    const base = a?.[initial]?.[final]?.[key], v = cell[key]
    if (base !== undefined && v !== undefined) d.push(v - base)
  }
  const out = d.length ? median(d) : 0
  shiftCache.set(id, out)
  return out
}
/** 굵기 사이(t = 0 → 400, 1 → 900)는 잇는다(가설). */
export function roomRatioOf(fam: RoomFamily, initial: string, final: string, key: Key, t: number): number | undefined {
  const a = cellValue('400', fam, initial, final, key)
  if (a === undefined) return undefined
  if (t <= 0) return a
  const b = cellValue('900', fam, initial, final, key) ?? a + shift900(fam, key, !!final)
  return a + (b - a) * Math.min(1, t)
}
export type Openness = 'closed' | 'half' | 'open'
export function opennessOf(fam: RoomFamily, initial: string): Openness {
  const c = TABLE['400'][fam]?.[initial]?.['-']?.closed ?? 0
  return c >= CLOSED_AT ? 'closed' : c >= HALF_AT ? 'half' : 'open'
}
/** 틈 최소값(px). */
export function gapMinOf(fam: RoomFamily, initial: string, t: number): number {
  const end = GAP_MIN[900][opennessOf(fam, initial)]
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

export interface RoomFit {
  family: RoomFamily
  /** 첫닿자를 옮긴 양(칸 좌표). */
  dx: number
  dy: number
  /** 받침을 옮긴 양(칸 좌표, 가로만). */
  finalDx: number
  /** 재기용(px): 남은 자리 시작 · 벽 · 기둥(가로줄기) 면 · 닿자 가운데(고치기 전) · 기준 비율 · 틈(고친 뒤) · 틈 최소. */
  start: number
  wall: number
  pillar: number
  center: number
  ratio: number
  gap: number
  gapMin: number
  /** 틈 최소값이 민 양(px, 0이면 안 밂). */
  pushed: number
}

/**
 * 한 글자에 규칙 1 · 2 · 3 · 5를 입힌다. `strokes`는 지금 칸에 그려질 잉크(중심선 + 두께), `t`는 400 → 900 사이 몫.
 * 사다리 스위치: `haloSide`(옆 짜임 첫닿자 + 섞임 좌우) · `haloTop`(아래 · 섞임 위아래) · `haloFinal`(받침 좌우) · `gapFloor`(틈 최소값).
 */
export function roomFit(syllable: Pick<DecomposedSyllable, 'choseong' | 'jungseong' | 'jongseong'>, strokes: readonly HaloStroke[], t: number): RoomFit | null {
  const initial = syllable.choseong?.char, family = roomFamilyOf(syllable.jungseong?.char), final = syllable.jongseong?.char ?? ''
  if (!initial || !family) return null
  const ch = maskOf(strokes.filter((s) => s.part === 'CH')), vowel = maskOf(strokes.filter((s) => s.part !== 'CH' && s.part !== 'JO'))
  if (!ch || !vowel) return null
  const ratio = roomRatioOf(family, initial, final, 'f', t)
  if (ratio === undefined) return null
  const V = vowel.on
  const main = family === 'side' ? !off('haloSide') : !off('haloTop')
  const gapOn = !off('gapFloor')
  let dx = 0, dy = 0
  // 2. 섞임 좌우 먼저(위아래 벽은 닿자 폭 안에서 재므로 좌우가 정해진 뒤에).
  if (family === 'mixed' && !off('haloSide')) {
    const fx = roomRatioOf(family, initial, final, 'fx', t)
    let maxCol = 0
    const col = new Int32Array(GRID)
    for (let x = vowel.x0; x <= vowel.x1; x++) { let n = 0; for (let y = vowel.y0; y <= vowel.y1; y++) n += V[y * GRID + x]; col[x] = n; if (n > maxCol) maxCol = n }
    let stem = -1
    for (let x = vowel.x0; x <= vowel.x1; x++) if (col[x] >= 0.8 * maxCol) { stem = x; break }
    if (fx !== undefined && stem > 0) {
      const a = LEFT_PX + PAD, c = (ch.x0 + ch.x1) / 2
      dx = a + fx * (stem - a) - c
    }
  }
  const sx = Math.round(dx)
  const cx0 = ch.x0 + sx, cx1 = ch.x1 + sx
  let A = -1, B = -1, lo: number, hi: number, start: number
  if (family === 'side') {
    const H = ch.y1 - ch.y0
    for (let x = vowel.x0; x <= vowel.x1 && A < 0; x++) { let n = 0; for (let y = vowel.y0; y <= vowel.y1; y++) n += V[y * GRID + x]; if (n >= 0.5 * H) A = x }
    for (let x = vowel.x0; x <= vowel.x1 && B < 0; x++) for (let y = ch.y0; y <= ch.y1; y++) if (V[y * GRID + x]) { B = x; break }
    lo = ch.x0; hi = ch.x1; start = LEFT_PX + PAD
  } else {
    const W = cx1 - cx0
    for (let y = vowel.y0; y <= vowel.y1 && A < 0; y++) { let n = 0; for (let x = Math.max(cx0, 0); x <= Math.min(cx1, GRID - 1); x++) n += V[y * GRID + x]; if (n >= 0.6 * W) A = y }
    for (let y = vowel.y0; y <= vowel.y1 && B < 0; y++) for (let x = Math.max(cx0, 0); x <= Math.min(cx1, GRID - 1); x++) if (V[y * GRID + x]) { B = y; break }
    lo = ch.y0; hi = ch.y1; start = TOP_PX + PAD
  }
  if (A < 0 || B < 0) return null
  B = Math.min(A, B)
  const wall = A + ROOM_ARM * (B - A), c = (lo + hi) / 2, half = (hi - lo) / 2
  let pc = main ? start + ratio * (wall - start) : c
  const gapMin = gapMinOf(family, initial, t)
  let pushed = 0
  if (gapOn && A - (pc + half) < gapMin) { const to = A - gapMin - half; pushed = pc - to; pc = to }
  if (family === 'side') dx = pc - c; else dy = pc - c
  // 3. 받침 좌우: 「첫닿자 왼끝 ~ 기둥 오른끝」 가운데 + 기준 글자 몫.
  let finalDx = 0
  if (final && !off('haloFinal')) {
    const jo = maskOf(strokes.filter((s) => s.part === 'JO')), bo = roomRatioOf(family, initial, final, 'bo', t)
    if (jo && bo !== undefined) {
      let R = vowel.x1
      if (family !== 'below') {
        let maxCol = 0
        const col = new Int32Array(GRID)
        for (let x = vowel.x0; x <= vowel.x1; x++) { let n = 0; for (let y = vowel.y0; y <= vowel.y1; y++) n += V[y * GRID + x]; col[x] = n; if (n > maxCol) maxCol = n }
        for (let x = vowel.x1; x >= vowel.x0; x--) if (col[x] >= 0.8 * maxCol) { R = x; break }
      }
      const anchor = (ch.x0 + dx * 1 + R) / 2
      finalDx = (anchor + bo - (jo.x0 + jo.x1) / 2) / PX
    }
  }
  return { family, dx: dx / PX, dy: dy / PX, finalDx, start: start - PAD, wall: wall - PAD, pillar: A - PAD, center: c - PAD, ratio, gap: A - (pc + half), gapMin, pushed }
}

type Boxes = Partial<Record<Part, BoxConfig>>
/** 규칙 결과를 칸에 옮긴다: 첫닿자 칸 · 받침 칸을 통째로 옮긴다(크기 · 모양은 그대로). 사용자가 손으로 옮긴 칸(`keep`)은 그대로 둔다(C037). */
export function roomBoxes(boxes: Boxes, fit: RoomFit | null, keep?: ReadonlySet<Part>): Boxes {
  if (!fit) return boxes
  const out = { ...boxes }
  if (out.CH && !keep?.has('CH') && (fit.dx || fit.dy)) out.CH = { ...out.CH, x: out.CH.x + fit.dx, y: out.CH.y + fit.dy }
  if (out.JO && !keep?.has('JO') && fit.finalDx) out.JO = { ...out.JO, x: out.JO.x + fit.finalDx }
  return out
}
/** 옛 흐림 선 대신 이 규칙을 쓰나. 주소 `?off=roomRule`이면 옛 흐림 선(되돌려 보기용, 사다리에는 없음). */
export const ROOM_RULE = () => !off('roomRule')
