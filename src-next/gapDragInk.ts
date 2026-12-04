import type { Part } from '../src/types'
import type { Edge, Face, LayoutSeams, Seam } from './gapDrag'

/**
 * 그려진 글자(SVG)를 자소마다 따로 칠해 잉크 바깥 윤곽 · 틈을 잰다(틈 · 면 끌기 실험실).
 * 렌더러가 자소마다 다른 색(눈으로는 같은 검정)을 쓰게 하고, 그 색의 path만 캔버스에 다시 칠한다.
 * 좌표는 SVG viewBox 단위(글자 칸 0–1 = 0–100).
 */

/** 자소 → 거의 검정인 서로 다른 색(렌더러 `strokeColorOf`). */
export const PART_INK: Record<Part, string> = { CH: '#1b1a1a', JU: '#1a1b1a', JU_H: '#1a1a1b', JU_V: '#1b1b1a', JO: '#1a1b1b' }
const PART_OF_INK = new Map(Object.entries(PART_INK).map(([part, color]) => [color, part as Part]))

const PAD = 12 // viewBox 밖으로 나간 잉크까지
const SCALE = 2 // viewBox 1 = 2px
const N = (100 + PAD * 2) * SCALE

export interface InkMask { part: Part; data: Uint8Array }
export type InkMasks = Partial<Record<Part, Uint8Array>>

const toUnit = (px: number) => px / SCALE - PAD + 0.5 / SCALE

let shared: HTMLCanvasElement | null = null
function canvas(): CanvasRenderingContext2D | null {
  if (!shared) { shared = document.createElement('canvas'); shared.width = N; shared.height = N }
  return shared.getContext('2d', { willReadFrequently: true })
}

/** 그려진 SVG에서 자소마다 잉크 칸 지도(N × N, 1 = 잉크). */
export function inkMasksOf(svg: SVGSVGElement, only?: ReadonlySet<Part>, prev?: InkMasks): InkMasks {
  const ctx = canvas()
  if (!ctx) return {}
  const byPart = new Map<Part, SVGPathElement[]>()
  for (const path of svg.querySelectorAll<SVGPathElement>('path')) {
    const fill = path.getAttribute('fill') ?? ''
    const stroke = path.getAttribute('stroke') ?? ''
    const part = PART_OF_INK.get(fill) ?? PART_OF_INK.get(stroke)
    if (!part) continue
    const list = byPart.get(part) ?? []
    list.push(path)
    byPart.set(part, list)
  }
  const out: InkMasks = {}
  for (const [part, paths] of byPart) {
    // 찰흙 밀기는 누른 자소만 다시 칠한다(나머지는 앞 지도 그대로).
    if (only && prev && !only.has(part) && prev[part]) { out[part] = prev[part]; continue }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, N, N)
    ctx.setTransform(SCALE, 0, 0, SCALE, PAD * SCALE, PAD * SCALE)
    ctx.fillStyle = '#000'
    ctx.strokeStyle = '#000'
    for (const path of paths) {
      const d = path.getAttribute('d')
      if (!d) continue
      const shape = new Path2D(d)
      if (PART_OF_INK.has(path.getAttribute('fill') ?? '')) {
        ctx.fill(shape, (path.getAttribute('fill-rule') as CanvasFillRule | null) ?? 'nonzero')
      } else {
        ctx.lineWidth = Number(path.getAttribute('stroke-width') ?? 1)
        ctx.lineCap = (path.getAttribute('stroke-linecap') as CanvasLineCap | null) ?? 'butt'
        ctx.lineJoin = (path.getAttribute('stroke-linejoin') as CanvasLineJoin | null) ?? 'miter'
        ctx.miterLimit = Number(path.getAttribute('stroke-miterlimit') ?? 4)
        ctx.stroke(shape)
      }
    }
    // 그린 자리만 읽는다(getImageData가 셈의 가장 큰 몫이었다).
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const path of paths) {
      let b: DOMRect
      try { b = path.getBBox() } catch { x0 = -PAD; y0 = -PAD; x1 = 100 + PAD; y1 = 100 + PAD; break }
      const m = Number(path.getAttribute('stroke-width') ?? 0) / 2 + 1
      x0 = Math.min(x0, b.x - m); y0 = Math.min(y0, b.y - m); x1 = Math.max(x1, b.x + b.width + m); y1 = Math.max(y1, b.y + b.height + m)
    }
    const px0 = Math.max(0, Math.floor((x0 + PAD) * SCALE)), py0 = Math.max(0, Math.floor((y0 + PAD) * SCALE))
    const px1 = Math.min(N, Math.ceil((x1 + PAD) * SCALE)), py1 = Math.min(N, Math.ceil((y1 + PAD) * SCALE))
    const mask = new Uint8Array(N * N)
    if (px1 > px0 && py1 > py0) {
      const w = px1 - px0
      const pixels = ctx.getImageData(px0, py0, w, py1 - py0).data
      for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) mask[y * N + x] = pixels[((y - py0) * w + x - px0) * 4 + 3] > 110 ? 1 : 0
    }
    out[part] = mask
  }
  return out
}

/** 줄(가로 이음이면 세로 열)마다 그 자소 잉크의 끝. `edge` 쪽 가장 바깥. 없으면 -1. */
function extremes(mask: Uint8Array, edge: Edge): Int16Array {
  const out = new Int16Array(N).fill(-1)
  const along = edge === 'left' || edge === 'right' // 줄마다 x를 찾는다
  for (let line = 0; line < N; line++) {
    if (along) {
      if (edge === 'right') { for (let x = N - 1; x >= 0; x--) if (mask[line * N + x]) { out[line] = x; break } }
      else { for (let x = 0; x < N; x++) if (mask[line * N + x]) { out[line] = x; break } }
    } else {
      if (edge === 'bottom') { for (let y = N - 1; y >= 0; y--) if (mask[y * N + line]) { out[line] = y; break } }
      else { for (let y = 0; y < N; y++) if (mask[y * N + line]) { out[line] = y; break } }
    }
  }
  return out
}

/** 한 이음의 틈 한 줄: 줄 위치 `at`, 그 줄에서 a 잉크 끝 `from` ~ b 잉크 끝 `to`(viewBox 단위). */
export interface GapRow { at: number; from: number; to: number }
export interface SeamInk {
  seam: Seam
  rows: GapRow[]
  /** 가장 좁은 잉크 틈(em). */
  gap: number
  /** 이음 가운데(축 방향, viewBox 단위). */
  center: number
  /** 이음이 뻗은 범위(다른 축, viewBox 단위). */
  span: [number, number]
}
/** 면 하나의 바깥 윤곽(조각 여럿). `full` = 그 자소의 그 쪽 바깥 전부, `near` = 이음 줄 안쪽만. */
export interface FaceInk { face: Face; full: [number, number][][]; near: [number, number][][] }
export interface GlyphInk { seams: Record<string, SeamInk>; faces: Record<string, FaceInk>; masks: InkMasks }

const pixelGap = (a: number, b: number) => b - a - 1
const HOLE_MAX = 45 * SCALE
function fillHoles(line: Float64Array) {
  let last = -1
  for (let i = 0; i < line.length; i++) {
    if (line[i] < 0) continue
    if (last >= 0 && i - last > 1 && i - last <= HOLE_MAX) for (let k = last + 1; k < i; k++) line[k] = line[last] + (line[i] - line[last]) * (k - last) / (i - last)
    last = i
  }
}

/** 자소 지도 → 이음마다 틈 · 면마다 윤곽. */
export function glyphInkOf(masks: InkMasks, def: LayoutSeams): GlyphInk {
  const ext = new Map<string, Int16Array>()
  const extOf = (face: Face) => {
    const key = `${face.part}.${face.edge}`
    let got = ext.get(key)
    if (!got) { const mask = masks[face.part]; got = mask ? extremes(mask, face.edge) : new Int16Array(N).fill(-1); ext.set(key, got) }
    return got
  }
  const seams: Record<string, SeamInk> = {}
  const nearLines: Record<string, Set<number>> = {}
  for (const seam of def.seams) {
    const aLine = new Float64Array(N).fill(-1), bLine = new Float64Array(N).fill(-1)
    for (let line = 0; line < N; line++) {
      let a = -1, b = Infinity
      for (const face of seam.a) { const v = extOf(face)[line]; if (v >= 0) a = Math.max(a, v) }
      for (const face of seam.b) { const v = extOf(face)[line]; if (v >= 0) b = Math.min(b, v) }
      aLine[line] = a
      bLine[line] = b === Infinity ? -1 : b
    }
    // 한쪽 잉크가 잠깐 비는 줄(획과 획 사이 — 각의 ㄱ 끝과 ㅏ 기둥 사이 아래)은 양옆 잉크 끝을 이어 메운다. 바깥으로 늘이지는 않는다.
    fillHoles(aLine); fillHoles(bLine)
    const raw: { line: number; a: number; b: number }[] = []
    for (let line = 0; line < N; line++) {
      const a = aLine[line], b = bLine[line]
      if (a < 0 || b < 0 || b <= a + 1) continue
      raw.push({ line, a, b })
    }
    if (raw.length === 0) continue
    const least = Math.min(...raw.map((row) => pixelGap(row.a, row.b)))
    // 틈 자리: 두 잉크 끝 사이의 흰 자리만 칠한다. 잉크(어느 자소든) 위는 안 덮는다 — 칸이 떨어진 틈(가의 ㄱ|ㅏ)도, 칸이 겹쳐 잉크가 파고든 틈(솩의 ㅅ 다리 사이 ㅗ 꼭지)도 같은 규칙.
    // 전에는 칸 경계 둘레 띠를 네모로 칠해, 겹친 칸에서는 엉뚱한 곳이 틈처럼 보였다(하니무스 2026-12-03 19:57 「여집합 · 교집합이 같은 파란 박스면 헷갈린다」 → 20:01 「추천으로 가보자」).
    const anyInk = Object.values(masks).filter((m): m is Uint8Array => !!m)
    const inkAt = (line: number, k: number) => anyInk.some((m) => (seam.axis === 'x' ? m[line * N + k] : m[k * N + line]) === 1)
    const rows: GapRow[] = []
    const kept: typeof raw = []
    for (const row of raw) {
      let start = -1
      let any = false
      const from0 = Math.ceil(row.a) + 1, to0 = Math.floor(row.b) - 1
      for (let k = from0; k <= to0 + 1; k++) {
        const white = k <= to0 && !inkAt(row.line, k)
        if (white && start < 0) start = k
        if (!white && start >= 0) {
          const from = toUnit(start) - 0.5 / SCALE, to = toUnit(k - 1) + 0.5 / SCALE
          if (to - from >= 0.4) { rows.push({ at: toUnit(row.line), from, to }); any = true }
          start = -1
        }
      }
      if (any) kept.push(row)
    }
    // 서너 줄짜리 가는 띠는 버린다 — 획 끝 높이가 달라 한 줄만 저쪽 획까지 이어지는 자리(사 · 솩의 ㅅ 다리 끝).
    const near = (r: GapRow, q: GapRow) => q !== r && Math.abs(q.at - r.at) <= 3 / SCALE + 1e-6 && q.from < r.to && r.from < q.to
    const thick = rows.filter((r) => rows.filter((q) => near(r, q)).length >= 4)
    rows.length = 0
    rows.push(...thick)
    if (rows.length === 0) continue
    const center = rows.reduce((sum, row) => sum + (row.from + row.to) / 2, 0) / rows.length
    seams[seam.id] = { seam, rows, gap: (least / SCALE) / 100, center, span: [rows[0].at, rows[rows.length - 1].at] }
    for (const face of [...seam.a, ...seam.b]) {
      const key = `${face.part}.${face.edge}`
      const set = nearLines[key] ?? new Set<number>()
      for (const row of kept) for (let k = -3 * SCALE; k <= 3 * SCALE; k++) set.add(row.line + k)
      nearLines[key] = set
    }
  }
  const faces: Record<string, FaceInk> = {}
  for (const seam of def.seams) for (const face of [...seam.a, ...seam.b]) {
    const key = `${face.part}.${face.edge}`
    if (faces[key]) continue
    const e = extOf(face)
    const vertical = face.edge === 'left' || face.edge === 'right'
    const pieces = (only?: Set<number>): [number, number][][] => {
      const out: [number, number][][] = []
      let cur: [number, number][] = []
      let last = -10, lastV = 0
      for (let line = 0; line < N; line++) {
        const v = e[line]
        if (v < 0 || (only && !only.has(line))) continue
        const jump = line - last > 2 || Math.abs(v - lastV) > 6 * SCALE
        if (jump && cur.length) { out.push(cur); cur = [] }
        const pos = toUnit(v) + (face.edge === 'right' || face.edge === 'bottom' ? 0.5 / SCALE : -0.5 / SCALE)
        cur.push(vertical ? [pos, toUnit(line)] : [toUnit(line), pos])
        last = line; lastV = v
      }
      if (cur.length) out.push(cur)
      return out.filter((piece) => piece.length > 1)
    }
    faces[key] = { face, full: pieces(), near: pieces(nearLines[key]) }
  }
  return { seams, faces, masks }
}

export const polylineD = (points: readonly [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('')
/** 틈 줄들을 하나의 칠할 모양으로. */
export function gapAreaD(ink: SeamInk): string {
  const h = 1 / SCALE
  return ink.rows.map((row) => ink.seam.axis === 'x'
    ? `M${row.from.toFixed(2)} ${(row.at - h / 2).toFixed(2)}H${row.to.toFixed(2)}V${(row.at + h / 2 + 0.05).toFixed(2)}H${row.from.toFixed(2)}Z`
    : `M${(row.at - h / 2).toFixed(2)} ${row.from.toFixed(2)}H${(row.at + h / 2 + 0.05).toFixed(2)}V${row.to.toFixed(2)}H${(row.at - h / 2).toFixed(2)}Z`).join('') // 같은 감김 방향 — 여러 틈을 한 path로 합칠 때 겹친 곳이 비지 않게
}

const distToPiece = (x: number, y: number, piece: readonly [number, number][]) => {
  let best = Infinity
  for (let i = 1; i < piece.length; i++) {
    const [ax, ay] = piece[i - 1], [bx, by] = piece[i]
    const dx = bx - ax, dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy))
  }
  return best
}
export const distToFace = (x: number, y: number, ink: FaceInk) => Math.min(Infinity, ...ink.near.map((piece) => distToPiece(x, y, piece)))
/** 틈 자리까지 거리(안이면 0). */
export function distToGap(x: number, y: number, ink: SeamInk): number {
  const [u, v] = ink.seam.axis === 'x' ? [y, x] : [x, y] // u = 줄 위치, v = 축 방향
  let best = Infinity
  for (const row of ink.rows) {
    const du = Math.abs(u - row.at)
    const dv = v < row.from ? row.from - v : v > row.to ? v - row.to : 0
    best = Math.min(best, Math.hypot(du, dv))
  }
  return best
}

/** 누른 자리에서 r(viewBox 단위) 안에 잉크가 있는 자소 중 가장 가까운 것. */
export function partNear(masks: InkMasks, x: number, y: number, r: number): Part | null {
  const cx = Math.round((x + PAD) * SCALE), cy = Math.round((y + PAD) * SCALE), R = Math.round(r * SCALE)
  let best: Part | null = null, bestD = Infinity
  for (const [part, mask] of Object.entries(masks) as [Part, Uint8Array][]) {
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const px = cx + dx, py = cy + dy
      if (px < 0 || py < 0 || px >= N || py >= N || !mask[py * N + px]) continue
      const d = dx * dx + dy * dy
      if (d < bestD) { bestD = d; best = part }
    }
  }
  return best
}
export const distToFaceFull = (x: number, y: number, ink: FaceInk) => Math.min(Infinity, ...ink.full.map((piece) => distToPiece(x, y, piece)))

/** ㅗ 꼭지 길이(em): 홀자 잉크 키 − 보 두께. 보 두께는 잉크 왼쪽 끝 근처 한 열의 잉크 줄 수. */
export function kkokjiOf(mask: Uint8Array | undefined): number | undefined {
  if (!mask) return undefined
  let x0 = N, x1 = -1, y0 = N, y1 = -1
  for (let i = 0; i < mask.length; i++) if (mask[i]) { const x = i % N, y = (i / N) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0) return undefined
  const col = Math.round(x0 + (x1 - x0) * 0.1)
  let t = 0
  for (let y = y0; y <= y1; y++) if (mask[y * N + col]) t++
  return Math.max(0, (y1 - y0 + 1 - t) / SCALE / 100)
}

/**
 * ㅗ가 든 위 틈을 둘로 나눠 잰다(하니무스 2026-12-03 「곡에서 꼭지랑 닿자 사이도 틈 아니니?」).
 * 꼭지 틈 = 꼭지 열에서 닿자 잉크 밑 ↔ 꼭지 꼭대기, 보 틈 = 나머지 열에서 닿자 잉크 밑 ↔ 보 윗면. 둘 다 가장 좁은 곳(em).
 * `barY` = 꼭지 위 닿자 잉크 밑(viewBox 단위). 닿자 칸 안 높이 비로 바꿔, 닿자 밑변을 올릴 때 꼭지 위 잉크가 얼마나 따라 오르나 어림한다(가설).
 */
export function kkokjiGapsOf(ch: Uint8Array | undefined, ju: Uint8Array | undefined): { kkokjiGap: number; boGap: number; barY: number } | undefined {
  if (!ch || !ju) return undefined
  const top = (m: Uint8Array, x: number) => { for (let y = 0; y < N; y++) if (m[y * N + x]) return y; return -1 }
  const bot = (m: Uint8Array, x: number) => { for (let y = N - 1; y >= 0; y--) if (m[y * N + x]) return y; return -1 }
  let x0 = N, x1 = -1
  for (let x = 0; x < N; x++) if (top(ju, x) >= 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x) }
  if (x1 < 0) return undefined
  const boTop = top(ju, Math.round(x0 + (x1 - x0) * 0.1))
  let k = Infinity, b = Infinity, kBar = -1
  for (let x = x0; x <= x1; x++) {
    const t = top(ju, x), c = bot(ch, x)
    if (t < 0 || c < 0 || t <= c) continue
    const g = t - c - 1
    if (t < boTop - 2) { if (g < k) { k = g; kBar = c } } else if (g < b) b = g
  }
  if (k === Infinity || b === Infinity) return undefined
  return { kkokjiGap: k / SCALE / 100, boGap: b / SCALE / 100, barY: toUnit(kBar) }
}

/** 잉크 쌍 사이 가장 가까운 거리를 잴 때 이보다 멀면 더 안 센다(em). 최소 틈 슬라이더 끝(0.08)보다 넉넉히. */
const PAIR_CAP = 0.1
/**
 * 자소 잉크 쌍마다 가장 가까운 거리(em, `PAIR_CAP`까지). 겹치면 −0.01.
 * 끌다가 멈출 자리는 칸 변 어림이 아니라 이 값으로 정한다(하니무스 2026-12-03 20:47 「이렇게 잉크가 겹치는 문제만 좀 .. 우리 최소틈 말한거」).
 * 틈 줄(`glyphInkOf`)은 두 잉크가 겹친 줄을 건너뛰어 겹침을 못 봤다.
 * 빠르게: 두 잉크 상자를 캡만큼 넓혀 겹치는 곳에서만 3-4 챔퍼 거리를 잰다.
 */
export function pairGapsOf(masks: InkMasks): Record<string, number> {
  const R = Math.ceil(PAIR_CAP * 100 * SCALE) + 2
  const parts = (Object.entries(masks) as [Part, Uint8Array][]).filter(([, m]) => !!m).map(([part, m]) => {
    let x0 = N, y0 = N, x1 = -1, y1 = -1
    for (let k = 0; k < N * N; k++) if (m[k]) { const x = k % N, y = (k / N) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    return { part, m, x0, y0, x1, y1 }
  }).filter((p) => p.x1 >= 0)
  const out: Record<string, number> = {}
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const A = parts[i], B = parts[j]
    const key = `${A.part}|${B.part}`
    // B 쪽에서 볼 곳: B 상자 ∩ (A 상자 + R). DT는 그 둘레 R까지.
    const bx0 = Math.max(B.x0, A.x0 - R), by0 = Math.max(B.y0, A.y0 - R), bx1 = Math.min(B.x1, A.x1 + R), by1 = Math.min(B.y1, A.y1 + R)
    if (bx0 > bx1 || by0 > by1) { out[key] = PAIR_CAP; continue }
    const gx0 = Math.max(0, bx0 - R), gy0 = Math.max(0, by0 - R), gx1 = Math.min(N - 1, bx1 + R), gy1 = Math.min(N - 1, by1 + R)
    const w = gx1 - gx0 + 1, h = gy1 - gy0 + 1
    const big = R * 3 + 1
    const dt = new Int32Array(w * h).fill(big)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (A.m[(y + gy0) * N + x + gx0]) dt[y * w + x] = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x
      let v = dt[k]
      if (x > 0) v = Math.min(v, dt[k - 1] + 3)
      if (y > 0) { v = Math.min(v, dt[k - w] + 3); if (x > 0) v = Math.min(v, dt[k - w - 1] + 4); if (x < w - 1) v = Math.min(v, dt[k - w + 1] + 4) }
      dt[k] = v
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const k = y * w + x
      let v = dt[k]
      if (x < w - 1) v = Math.min(v, dt[k + 1] + 3)
      if (y < h - 1) { v = Math.min(v, dt[k + w] + 3); if (x < w - 1) v = Math.min(v, dt[k + w + 1] + 4); if (x > 0) v = Math.min(v, dt[k + w - 1] + 4) }
      dt[k] = v
    }
    let best = big
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) if (B.m[y * N + x]) { const v = dt[(y - gy0) * w + x - gx0]; if (v < best) best = v }
    // 픽셀 중심 사이 거리 − 1픽셀 = 흰 칸 수. 겹치면(0) −0.01.
    out[key] = best === 0 ? -0.01 : Math.min(PAIR_CAP, (best / 3 - 1) / SCALE / 100)
  }
  return out
}

/**
 * 자소 안 속공간(같은 자소의 획과 획 사이 흰 틈, em). 열쇠 `CH|CH:v`(세로로 잰 것) · `CH|CH:h`(가로).
 * 하니무스 12-03 22:52 「짧을 아래로 내리면 ㄹ과 ㅂ이 납작해져 그냥 네모가 됨. ㄹ이 납작해져도 속공간에 최소 틈이 있어야 함」.
 * 세는 법: 세로줄(열)마다 그 자소 잉크 사이 흰 칸 중 가장 짧은 것 → 이어진 열 묶음(속공간 하나)마다 그중 가장 긴 열 → 묶음끼리 가장 작은 것.
 * 가로줄도 같게 센다. 잉크 사이 흰 칸이 없는 자소(ㄱ · ㅅ · ㅣ)는 안 센다.
 * 「가장 짧은 묶음」만 보면 ㅈ · ㅅ 꼭짓점 같은 원래 붙은 곳이 늘 0이라, 열마다 가장 짧은 것 중 가장 긴 열을 쓴다.
 */
export function innerGapsOf(masks: InkMasks): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [part, m] of Object.entries(masks) as [Part, Uint8Array | undefined][]) {
    if (!m) continue
    // 흰 칸이 있는 줄이 이어진 묶음 = 속공간 하나(ㄼ이면 ㄹ 쪽 · ㅂ 쪽). 묶음마다 가장 긴 것, 묶음끼리는 가장 작은 것 — 하나만 닫혀도 잡힌다.
    const best = (vertical: boolean) => {
      let worst = Infinity, groupTop = -1, groupWidth = 0
      const close = () => { if (groupWidth >= 3) worst = Math.min(worst, groupTop); groupTop = -1; groupWidth = 0 }
      for (let line = 0; line < N; line++) {
        let prev = -1, shortest = Infinity
        for (let k = 0; k < N; k++) {
          if (!m[vertical ? k * N + line : line * N + k]) continue
          if (prev >= 0 && k - prev > 1) shortest = Math.min(shortest, k - prev - 1)
          prev = k
        }
        if (Number.isFinite(shortest)) { groupTop = Math.max(groupTop, shortest); groupWidth++ } else close()
      }
      close()
      return Number.isFinite(worst) ? worst : -1
    }
    // 세로 · 가로를 따로 둔다(ㄼ처럼 한 자소 칸에 둘이 들면 가로 틈은 ㄹ과 ㅂ 사이라 처음부터 좁을 수 있다).
    const v = best(true), h = best(false)
    // 흰 칸이 하나도 없으면 0(속공간이 닫힘). 처음부터 0인 자소(ㄱ · ㅅ)는 더 줄 수 없어 안 막힌다.
    out[`${part}|${part}:v`] = Math.min(PAIR_CAP, Math.max(0, v) / SCALE / 100)
    out[`${part}|${part}:h`] = Math.min(PAIR_CAP, Math.max(0, h) / SCALE / 100)
  }
  return out
}

/** 이음 둘(세로 · 가로)이 만나는 점 자리(viewBox 단위). 틈 · 면 끌기와 이음 옮기기 실험실이 같이 쓴다. */
export function knotAt(ink: GlyphInk, seams: readonly string[]): [number, number] | null {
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

/**
 * 누른 자리 → 끌 방향. 점 = 두 방향, 틈 = 그 틈의 방향, 아무것도 아니면 null.
 * 두 틈 자리가 겹치는 곳(각의 ㄱ 아래)에서는 그 자리에서 더 좁은 틈을 잡는다 — 넓게 트인 쪽은 지나가는 자리다.
 */
export function seamAxesAt(ink: GlyphInk, def: LayoutSeams, x: number, y: number, snap: number, knotHit: number): readonly ('x' | 'y')[] | null {
  for (const knot of def.knots) { const pos = knotAt(ink, knot.seams); if (pos && Math.hypot(x - pos[0], y - pos[1]) <= knotHit) return [...new Set(def.seams.map((seam) => seam.axis))] }
  let best: { axis: 'x' | 'y'; dist: number; width: number } | null = null
  for (const seam of def.seams) {
    const s = ink.seams[seam.id]
    if (!s) continue
    const [u, v] = seam.axis === 'x' ? [y, x] : [x, y]
    let dist = Infinity, width = Infinity
    for (const row of s.rows) {
      const d = Math.hypot(Math.abs(u - row.at), v < row.from ? row.from - v : v > row.to ? v - row.to : 0)
      if (d < dist - 1e-9) { dist = d; width = row.to - row.from }
    }
    if (dist > snap) continue
    const tie = best && Math.abs(dist - best.dist) <= 1
    if (!best || (tie ? width < best.width : dist < best.dist)) best = { axis: seam.axis, dist, width }
  }
  return best ? [best.axis] : null
}
