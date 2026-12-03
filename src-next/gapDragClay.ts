import type { BoxConfig, LayoutType, Part } from '../src/types'
import type { LayoutSeams } from './gapDrag'
import { PART_INK, inkMasksOf } from './gapDragInk'
import type { InkMasks } from './gapDragInk'

/**
 * 찰흙 밀기(틈 · 면 끌기 실험실). 칸 벽에 밀려 닿자 · 받침 잉크가 이웃 잉크와 최소 틈보다 가까워지면, 자소를 상자째 멈추지 않고
 * 막힌 곳만 바깥 벽 쪽으로 눌러 두고 막히지 않은 곳은 그대로 늘어나게 그린다(쪼의 ㅉ 다리가 ㅗ 꼭지 옆으로 내려오는 꼴).
 * 하니무스 2026-12-03 20:49 「레이아웃 벽 밀릴 때 최소틈을 유지하며 저렇게 밀려도 재밌을 것 같아서」 → 20:57 「ㅇㅇ」. 거북이 흉내 카드
 * board/map/2026-12-03-2050_거북이_다리-꼭지옆-흉내.md.
 * 획 데이터는 안 고친다 — 그려진 path의 점만 그릴 때 옮긴다(레이아웃 층). 획 두께는 그대로(가운데선 점만 옮김).
 * 홀자는 사용자가 옮긴 덩어리라 안 누른다. 닿자는 바깥 벽(위 · 왼쪽), 받침은 바닥을 붙든 채 눌린다.
 */

const PAD = 12
const SCALE = 2
const N = (100 + PAD * 2) * SCALE
const PART_OF_INK = new Map(Object.entries(PART_INK).map(([part, color]) => [color, part as Part]))

/** 처음 길이의 이보다 더 납작하게는 안 누른다(가설 — 더 눌러야 하면 끌기가 멈춘다). 0.3은 ㅌ · ㄹ이 줄로 뭉개져(12-03 21:42) 올림. */
const MIN_SQUEEZE = 0.6

interface ClayRule { part: Part; obstacles: Part[]; axis: 'x' | 'y'; dir: 1 | -1; anchor: number }

const DEFORMABLE = new Set<Part>(['CH', 'JO'])

/** 짜임의 이음에서 누를 규칙: 닿자는 + 쪽(아래 · 오른쪽)에 막히면 위 · 왼쪽 벽을 붙들고, 받침은 − 쪽(위)에 막히면 바닥을 붙든다. */
function rulesOf(def: LayoutSeams, boxes: Partial<Record<Part, BoxConfig>>): ClayRule[] {
  const out = new Map<string, ClayRule>()
  for (const seam of def.seams) {
    for (const face of seam.a) {
      if (!DEFORMABLE.has(face.part)) continue
      const box = boxes[face.part]
      if (!box) continue
      const key = `${face.part}${seam.axis}+`
      const rule = out.get(key) ?? { part: face.part, obstacles: [], axis: seam.axis, dir: 1 as const, anchor: (seam.axis === 'y' ? box.y : box.x) * 100 }
      for (const b of seam.b) if (b.part !== face.part && !rule.obstacles.includes(b.part)) rule.obstacles.push(b.part)
      out.set(key, rule)
    }
    for (const face of seam.b) {
      if (!DEFORMABLE.has(face.part)) continue
      const box = boxes[face.part]
      if (!box) continue
      const key = `${face.part}${seam.axis}-`
      const rule = out.get(key) ?? { part: face.part, obstacles: [], axis: seam.axis, dir: -1 as const, anchor: (seam.axis === 'y' ? box.y + box.height : box.x + box.width) * 100 }
      for (const a of seam.a) if (a.part !== face.part && !rule.obstacles.includes(a.part)) rule.obstacles.push(a.part)
      out.set(key, rule)
    }
  }
  return [...out.values()].filter((rule) => rule.obstacles.length)
}

const toPx = (unit: number) => Math.round((unit + PAD) * SCALE)
const toUnit = (px: number) => px / SCALE - PAD

const BIG = 1 << 20
const dtCache = new WeakMap<Uint8Array, Int32Array>()
/** 잉크까지의 거리(3-4 챔퍼, 한 칸 = 3). 잉크 지도마다 한 번만 센다(안 누른 자소의 지도는 판마다 그대로 다시 쓰인다). */
function distanceOf(mask: Uint8Array): Int32Array {
  const hit = dtCache.get(mask)
  if (hit) return hit
  const dt = new Int32Array(N * N)
  for (let k = 0; k < N * N; k++) dt[k] = mask[k] ? 0 : BIG
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x
    let v = dt[k]
    if (x > 0) v = Math.min(v, dt[k - 1] + 3)
    if (y > 0) { v = Math.min(v, dt[k - N] + 3); if (x > 0) v = Math.min(v, dt[k - N - 1] + 4); if (x < N - 1) v = Math.min(v, dt[k - N + 1] + 4) }
    dt[k] = v
  }
  for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
    const k = y * N + x
    let v = dt[k]
    if (x < N - 1) v = Math.min(v, dt[k + 1] + 3)
    if (y < N - 1) { v = Math.min(v, dt[k + N] + 3); if (x < N - 1) v = Math.min(v, dt[k + N + 1] + 4); if (x > 0) v = Math.min(v, dt[k + N - 1] + 4) }
    dt[k] = v
  }
  dtCache.set(mask, dt)
  return dt
}

/** 줄마다 누를 비(1 = 그대로). 막힌 줄이 없으면 null. */
function squeezeOf(masks: InkMasks, rule: ClayRule, floorPx: (obstacle: Part) => number): Float32Array | null {
  const mine = masks[rule.part]
  if (!mine) return null
  const s = new Float32Array(N).fill(1)
  const anchorPx = toPx(rule.anchor)
  let any = false
  const at = (line: number, k: number) => (rule.axis === 'y' ? line + k * N : line * N + k) // y축 이음: 줄 = 열 x, k = y
  for (let line = 0; line < N; line++) {
    // 내 잉크가 + 쪽(dir)으로 뻗은 끝.
    let ext = -1
    if (rule.dir === 1) { for (let k = N - 1; k >= 0; k--) if (mine[at(line, k)]) { ext = k; break } }
    else { for (let k = 0; k < N; k++) if (mine[at(line, k)]) { ext = k; break } }
    if (ext < 0) continue
    // 그 줄에서 내 잉크 앞(dir 쪽)의 가장 가까운 이웃 잉크, 이웃마다 최소 틈을 빼서 한계.
    let limit = rule.dir === 1 ? Infinity : -Infinity
    for (const obstacle of rule.obstacles) {
      const other = masks[obstacle]
      if (!other) continue
      const floor = floorPx(obstacle)
      // 이웃 잉크까지의 실제 거리(대각선 포함)로 — 줄 방향으로만 재면 비스듬히 다가오는 곳(ㅈ 다리 끝과 ㅜ 보)을 놓쳐 끌기가 멈췄다(하니무스 12-03 22:19).
      const dt = distanceOf(other)
      const tooClose = (k: number) => dt[at(line, k)] / 3 - 1 < floor
      if (rule.dir === 1) { for (let k = Math.max(0, anchorPx); k < N; k++) if (tooClose(k)) { limit = Math.min(limit, k - 1); break } }
      else { for (let k = Math.min(N - 1, anchorPx); k >= 0; k--) if (tooClose(k)) { limit = Math.max(limit, k + 1); break } }
    }
    if (!Number.isFinite(limit)) continue
    const over = rule.dir === 1 ? ext > limit : ext < limit
    if (!over) continue
    const span = ext - anchorPx
    if (Math.abs(span) < 1) continue
    s[line] = Math.max(0, Math.min(1, (limit - anchorPx) / span))
    any = true
  }
  return any ? s : null
}

const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
/** path d의 점을 옮긴다(절대 좌표 M L Q C T S, A는 끝점만). H · V는 그대로. */
function warpD(d: string, move: (x: number, y: number) => [number, number]): string {
  const parts = d.match(/[a-zA-Z][^a-zA-Z]*/g)
  if (!parts) return d
  return parts.map((chunk) => {
    const cmd = chunk[0]
    const nums = (chunk.slice(1).match(NUM) ?? []).map(Number)
    if ('MLQCTS'.includes(cmd)) {
      const out: number[] = []
      for (let i = 0; i + 1 < nums.length; i += 2) out.push(...move(nums[i], nums[i + 1]))
      return `${cmd} ${out.map((v) => +v.toFixed(3)).join(' ')}`
    }
    if (cmd === 'A') {
      const out = [...nums]
      for (let i = 0; i + 6 < nums.length; i += 7) { const [x, y] = move(nums[i + 5], nums[i + 6]); out[i + 5] = x; out[i + 6] = y }
      return `${cmd} ${out.map((v) => +v.toFixed(3)).join(' ')}`
    }
    return chunk
  }).join(' ')
}

/** 자소마다 그 색의 path. */
function pathsByPart(svg: SVGSVGElement): Map<Part, SVGPathElement[]> {
  const out = new Map<Part, SVGPathElement[]>()
  for (const path of svg.querySelectorAll<SVGPathElement>('path')) {
    const part = PART_OF_INK.get(path.getAttribute('fill') ?? '') ?? PART_OF_INK.get(path.getAttribute('stroke') ?? '')
    if (!part) continue
    const list = out.get(part) ?? []
    list.push(path)
    out.set(part, list)
  }
  return out
}

interface StrokeSpan { path: SVGPathElement; near: number; far: number; lo: number; hi: number; half: number; floorK: number }

/** path d의 점 좌표(제어점 포함). */
function pointsOf(d: string): [number, number][] {
  const out: [number, number][] = []
  warpD(d, (x, y) => { out.push([x, y]); return [x, y] })
  return out
}

/**
 * 획을 통째로 누른다(하니무스 12-03 21:40 「ㅇ · ㅎ 같은 원은 납작해져도 스페이드 꼴이 되면 안 된다」, 21:42 텡의 ㅌ).
 * 줄마다 다른 비로 점을 옮기면 곧은 획이 휘고 원이 뾰족해진다. 그래서 획마다 비 하나 — 곧은 획은 곧게, 원은 타원으로 남는다.
 * 서로 닿은 획은 한 덩어리로 같은 비를 쓴다(이음이 안 떨어지게). 다만 덩어리에 「가까운 끝」으로만 붙은 획(ㅈ 다리 · ㅌ 가운데 보)은
 * 제 비를 따로 써서, 막힌 획만 짧아지고 나머지는 그대로 남는다(찰흙 밀기). 누르는 기준은 그 덩어리 · 획의 가까운 면(벽 쪽).
 */
function warpStrokes(paths: SVGPathElement[], rule: ClayRule, s: Float32Array) {
  const along = rule.axis === 'y' ? 1 : 0 // 누르는 축 좌표 번호
  const sign = rule.dir
  const spans: StrokeSpan[] = []
  for (const path of paths) {
    const pts = pointsOf(path.getAttribute('d') ?? '')
    if (!pts.length) continue
    const half = Number(path.getAttribute('stroke-width') ?? 0) / 2
    const a = pts.map((p) => p[along] * sign)
    const c = pts.map((p) => p[1 - along])
    // 여러 번 누르면 겹쳐 쌓이니, 처음(원래 d) 길이 대비로 한계를 건다.
    const a0 = pointsOf(path.dataset.origD ?? '').map((p) => p[along] * sign)
    const span = Math.max(...a) - Math.min(...a), span0 = a0.length ? Math.max(...a0) - Math.min(...a0) : span
    const floorK = span > 1e-6 ? Math.min(1, (MIN_SQUEEZE * span0) / span) : 1
    spans.push({ path, near: Math.min(...a) - half, far: Math.max(...a) + half, lo: Math.min(...c) - half, hi: Math.max(...c) + half, half, floorK })
  }
  if (!spans.length) return
  const anchor = rule.anchor * sign
  // 획마다 줄 비의 최소 → 먼 면이 가야 할 곳.
  const target = spans.map((sp) => {
    let k = 1
    for (let px = Math.max(0, toPx(sp.lo)); px <= Math.min(N - 1, toPx(sp.hi)); px++) k = Math.min(k, s[px])
    return k >= 1 ? sp.far : anchor + (sp.far - anchor) * k
  })
  // 닿은 획 묶기(상자 겹침). 가까운 끝으로만 붙은 획은 따로.
  const overlap = (p: StrokeSpan, q: StrokeSpan) => p.lo <= q.hi && q.lo <= p.hi && p.near <= q.far && q.near <= p.far
  const free = spans.map((sp, i) => {
    if (sp.far - sp.near < sp.half * 6) return false
    let touched = false
    for (let j = 0; j < spans.length; j++) {
      if (j === i || !overlap(sp, spans[j])) continue
      touched = true
      const q = spans[j]
      // 겹친 축 구간이 이 획의 가까운 끝 근처(두께 세 배 안)여야.
      if (Math.min(sp.far, q.far) > sp.near + sp.half * 6) return false
    }
    return touched
  })
  const group = spans.map((_, i) => i)
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])))
  for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) if (!free[i] && !free[j] && overlap(spans[i], spans[j])) group[root(i)] = root(j)
  const groupNear = new Map<number, number>()
  const groupK = new Map<number, number>()
  const groupFloor = new Map<number, number>()
  spans.forEach((sp, i) => { if (!free[i]) { const g = root(i); groupFloor.set(g, Math.max(groupFloor.get(g) ?? 0, sp.floorK)) } })
  spans.forEach((sp, i) => { if (free[i]) return; const g = root(i); groupNear.set(g, Math.min(groupNear.get(g) ?? Infinity, sp.near)) })
  spans.forEach((sp, i) => {
    if (free[i]) return
    const g = root(i), e = groupNear.get(g)!
    const k = sp.far - e > 1e-6 ? (target[i] - e) / (sp.far - e) : 1
    groupK.set(g, Math.min(groupK.get(g) ?? 1, k))
  })
  const mapGroup = (v: number, g: number) => { const e = groupNear.get(g)!; return e + (v - e) * Math.max(groupFloor.get(g) ?? 1, groupK.get(g) ?? 1) }
  // 따로 쓰는 획은 붙은 덩어리를 따라 가까운 끝을 옮긴 뒤 제 비로.
  const hostOf = (i: number) => { for (let j = 0; j < spans.length; j++) if (j !== i && !free[j] && overlap(spans[i], spans[j])) return root(j); return -1 }
  spans.forEach((sp, i) => {
    let move: (v: number) => number
    if (free[i]) {
      const host = hostOf(i)
      const e0 = sp.near + sp.half
      const e1 = host >= 0 ? mapGroup(e0, host) : e0
      const k = sp.far - e0 > 1e-6 ? Math.max(sp.floorK, Math.min(1, (target[i] - sp.half - e1) / (sp.far - sp.half - e0))) : 1
      move = (v) => e1 + (v - e0) * k
    } else {
      const g = root(i)
      if ((groupK.get(g) ?? 1) >= 1 || (groupFloor.get(g) ?? 1) >= 1) return
      move = (v) => mapGroup(v, g)
    }
    const warp = (x: number, y: number): [number, number] => along === 1 ? [x, move(y * sign) * sign] : [move(x * sign) * sign, y]
    sp.path.setAttribute('d', warpD(sp.path.getAttribute('d') ?? '', warp))
  })
}

/**
 * 그린 SVG에 찰흙 밀기를 입힌다(React가 그린 d를 그 자리에서 바꾼다 — 다음 그리기에서 React가 d를 안 바꿨으면 원래 d로 되돌린 뒤 다시 누른다).
 * `floorOf(part, obstacle)` = 그 쌍이 지킬 틈(em). 돌려주는 값 = 누른 뒤 다시 잰 잉크 지도.
 */
export function applyClay(svg: SVGSVGElement, layout: LayoutType, def: LayoutSeams, boxes: Partial<Record<Part, BoxConfig>>, floorOf: (part: Part, obstacle: Part) => number, on: boolean): InkMasks {
  const byPart = pathsByPart(svg)
  // 원래 d로 되돌리기.
  for (const paths of byPart.values()) for (const path of paths) {
    const now = path.getAttribute('d') ?? ''
    if (path.dataset.clayD && now === path.dataset.clayD && path.dataset.origD) path.setAttribute('d', path.dataset.origD)
    else { path.dataset.origD = now; delete path.dataset.clayD }
  }
  let masks = inkMasksOf(svg)
  if (!on) return masks
  const rules = rulesOf(def, boxes)
  if (!rules.length) return masks
  void layout
  let warped = false
  for (let round = 0; round < 3; round++) {
    let changed = false
    const touched = new Set<Part>()
    for (const rule of rules) {
      // 처음부터 겹친 쌍(엔진 기본 — 훍의 ㅜ 기둥과 ㄺ)은 안 누른다(하니무스 12-03 21:40 「처음부터 이렇게 눌리면 안 돼」).
      const s = squeezeOf(masks, rule, (obstacle) => { const f = floorOf(rule.part, obstacle); return f < 0 ? -Infinity : f * 100 * SCALE })
      if (!s) continue
      changed = true
      warpStrokes(byPart.get(rule.part) ?? [], rule, s)
      touched.add(rule.part)
    }
    if (!changed) break
    warped = true
    masks = inkMasksOf(svg, touched, masks)
  }
  if (warped) for (const paths of byPart.values()) for (const path of paths) if (path.getAttribute('d') !== path.dataset.origD) path.dataset.clayD = path.getAttribute('d') ?? ''
  void toUnit
  return masks
}
