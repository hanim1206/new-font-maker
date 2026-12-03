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

/** 한 번에 이보다 더 납작하게는 안 누른다(가설 — 더 눌러야 하면 끌기가 멈춘다). */
const MIN_SQUEEZE = 0.3
/** 획 반 두께쯤(px). 가운데선 점이 그 둘레 잉크까지 같이 눌리게 최소 필터 폭. 손 맞춤. */
const SPREAD = 9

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
      if (rule.dir === 1) { for (let k = Math.max(0, anchorPx); k < N; k++) if (other[at(line, k)]) { limit = Math.min(limit, k - 1 - floor); break } }
      else { for (let k = Math.min(N - 1, anchorPx); k >= 0; k--) if (other[at(line, k)]) { limit = Math.max(limit, k + 1 + floor); break } }
    }
    if (!Number.isFinite(limit)) continue
    const over = rule.dir === 1 ? ext > limit : ext < limit
    if (!over) continue
    const span = ext - anchorPx
    if (Math.abs(span) < 1) continue
    s[line] = Math.max(MIN_SQUEEZE, Math.min(1, (limit - anchorPx) / span))
    any = true
  }
  if (!any) return null
  // 획 두께만큼 둘레 줄도 같이(최소 필터) → 부드럽게(평균).
  const spread = new Float32Array(N)
  for (let i = 0; i < N; i++) { let v = 1; for (let k = Math.max(0, i - SPREAD); k <= Math.min(N - 1, i + SPREAD); k++) v = Math.min(v, s[k]); spread[i] = v }
  const out = new Float32Array(N)
  const R = 4
  for (let i = 0; i < N; i++) { let sum = 0, n = 0; for (let k = Math.max(0, i - R); k <= Math.min(N - 1, i + R); k++) { sum += spread[k]; n++ } out[i] = Math.min(spread[i] + 0.02, sum / n) }
  return out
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
  for (let round = 0; round < 4; round++) {
    let changed = false
    for (const rule of rules) {
      const s = squeezeOf(masks, rule, (obstacle) => Math.max(0, floorOf(rule.part, obstacle) * 100 * SCALE))
      if (!s) continue
      changed = true
      const move = (x: number, y: number): [number, number] => {
        if (rule.axis === 'y') { const k = s[Math.max(0, Math.min(N - 1, toPx(x)))]; return [x, rule.anchor + (y - rule.anchor) * k] }
        const k = s[Math.max(0, Math.min(N - 1, toPx(y)))]
        return [rule.anchor + (x - rule.anchor) * k, y]
      }
      for (const path of byPart.get(rule.part) ?? []) path.setAttribute('d', warpD(path.getAttribute('d') ?? '', move))
    }
    if (!changed) break
    warped = true
    masks = inkMasksOf(svg)
  }
  if (warped) for (const paths of byPart.values()) for (const path of paths) if (path.getAttribute('d') !== path.dataset.origD) path.dataset.clayD = path.getAttribute('d') ?? ''
  void toUnit
  return masks
}
