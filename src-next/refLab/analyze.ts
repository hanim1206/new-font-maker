import { binarize, blobs, blur, cleanThin, distance, levels, resample, thin } from './image'
import type { Gray, Mask } from './image'
import { buildGraph, chains, prune } from './graph'
import type { Chain } from './graph'
import { fitStems, grainStems } from './stems'
import { addResidualStems } from './residual'
import type { RefStem } from './stems'
import { drawRef, drawRefParts, tuneJoinCaps } from './drawRef'
import { coverage, match, rasterize } from './raster'
import { fitNib } from './nib'
import { applyPatches, fitPatches } from './patch'
import type { Patch } from './patch'
import { fitTool, toolStems } from './tool'
import type { Tool } from './tool'
import { sortMarks } from './marks'
import type { Mark, MarkKind } from './marks'
import type { Nib } from './nib'
import type { Match } from './raster'
import type { MultiPolygon } from '../../src/services/polygonBoolean'

export interface Options {
  /** 작업 그림 긴 변(px) */
  size?: number
  /** 흐림(작업 그림 px). 없으면 알아서 */
  sigma?: number
  /** 볼 구역(원본 px). 없으면 큰 글줄만 알아서 */
  crop?: { x: number; y: number; w: number; h: number }
  /** 실금으로 보고 지울 반 폭(작업 그림 px). 0 = 안 지움, 없으면 알아서 */
  hairline?: number
  /** 다듬기 바퀴 수(기본 3) · 조각으로 고칠 덩어리의 가장 작은 넓이(작업 그림 px, 기본 20) */
  trimRounds?: number
  trimMin?: number
  /** 도구 자국으로 볼 덩어리의 가장 작은 넓이(작업 그림 px, 기본 20) */
  markMin?: number
  /** 견주기 전에 두 그림을 고르는 흐림(작업 그림 px, 기본 2.5, 0 = 안 고름) */
  smooth?: number
}

export interface Analysis {
  /** 작업 그림(잘라 키운 회색) */
  gray: Gray
  /** 원본에서 잘라 낸 구역과 배율 */
  crop: { x: number; y: number; w: number; h: number; k: number }
  cut: number
  inkDark: boolean
  /** 실금 지우기 전 흑백 */
  raw: Mask
  ref: Mask
  skeleton: Mask
  chains: Chain[]
  stems: RefStem[]
  /** em 한 변(px) = 글줄 키 */
  scale: number
  inkEngine: MultiPolygon
  /** 줄기 번호 → 그 줄기 잉크(끝 덧그림 포함) */
  perStem: Map<number, MultiPolygon>
  inkFull: MultiPolygon
  oursEngine: Mask
  oursFull: Mask
  matchEngine: Match
  matchFull: Match
  /** 가장자리 결까지 입힌 줄기 · 그림 · 일치율 */
  grain: RefStem[]
  inkGrain: MultiPolygon
  oursGrain: Mask
  matchGrain: Match
  /** 납작붓 하나(+ 줄기마다 크기 · 제 붓 각도)로 읽은 값 · 그림 · 일치율 */
  nib: Nib
  /** 뼈대 + 도구: 중심선 · 이음은 그대로, 살은 폰트 도구 하나와 줄기별 도구 값만으로 그린 그림 */
  tool: Tool
  toolStems: RefStem[]
  inkTool: MultiPolygon
  oursTool: Mask
  matchTool: Match
  /** 매끈하게 고른 원본(견주는 기준) */
  refSmooth: Mask
  /** 고르지 않고 칸 그대로 견준 일치율(옛 자) */
  strict: { engine: number; full: number; grain: number; tool: number; mark: number; trim: number }
  /** 도구 자국: 뼈대 + 도구 그림에 남은 조각을 자리별로 가르고, 되풀이되는 것은 본으로 묶어 입힌 그림 */
  marks: Mark[]
  markKinds: MarkKind[]
  inkMark: MultiPolygon
  oursMark: Mask
  matchMark: Match
  /** 다듬기: 결까지 입히고 남은 틀린 덩어리를 덧줄기 · 깎는 줄기로 고친 그림 */
  patches: Patch[]
  inkTrim: MultiPolygon
  oursTrim: Mask
  matchTrim: Match
  ms: Record<string, number>
}

/** 글줄 찾기: 가로로 잉크가 있는 줄 띠. 가장 큰 띠의 절반보다 작은 띠(작은 글씨)는 뺀다 */
export function textRegion(m: Mask): { x: number; y: number; w: number; h: number; lines: [number, number][] } {
  const { w, h } = m
  const { labels, list } = blobs(m)
  void labels
  const big = list.filter((b) => b.area >= 12)
  const rows = new Uint8Array(h)
  for (const b of big) for (let y = b.y0; y <= b.y1; y++) rows[y] = 1
  const bands: [number, number][] = []
  for (let y = 0; y < h; y++) if (rows[y]) { const s = y; while (y < h && rows[y]) y++; bands.push([s, y - 1]) }
  if (!bands.length) return { x: 0, y: 0, w, h, lines: [] }
  const tall = Math.max(...bands.map(([a, b]) => b - a + 1))
  const keep = bands.filter(([a, b]) => b - a + 1 >= 0.5 * tall)
  let x0 = w, x1 = 0
  const y0 = keep[0][0], y1 = keep[keep.length - 1][1]
  for (const b of big) {
    const cy = (b.y0 + b.y1) / 2
    if (!keep.some(([a, c]) => cy >= a && cy <= c)) continue
    x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1)
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, lines: keep }
}

export function analyze(src: Gray, opt: Options = {}): Analysis {
  const ms: Record<string, number> = {}
  let t0 = Date.now()
  const tick = (k: string) => { const t = Date.now(); ms[k] = t - t0; t0 = t }
  // 1 잉크 쪽 정하기 + 볼 구역
  const lv0 = levels(src)
  let darkCount = 0
  for (let i = 0; i < src.d.length; i++) if (src.d[i] < lv0.cut) darkCount++
  const inkDark = darkCount < src.d.length / 2
  const rough = binarize(blur(src, 0.8), lv0.cut, !inkDark)
  const reg = opt.crop ?? textRegion(rough)
  const pad = Math.round(Math.max(reg.w, reg.h) * 0.04) + 4
  const cx = Math.max(0, reg.x - pad), cy = Math.max(0, reg.y - pad)
  const cw = Math.min(src.w, reg.x + reg.w + pad) - cx, ch = Math.min(src.h, reg.y + reg.h + pad) - cy
  const size = opt.size ?? 1500
  const k = Math.min(4, size / Math.max(cw, ch))
  let gray = resample(src, cx, cy, cw, ch, k)
  tick('자르기')
  // 2 흐림 + 문턱
  const sigma = opt.sigma ?? Math.max(2, k * 0.7)
  gray = blur(gray, sigma)
  const lv = levels(gray)
  let ref = binarize(gray, lv.cut, !inkDark)
  // 볼 구역 밖 글줄(작은 글씨)과 티끌 지우기
  {
    const { labels, list } = blobs(ref)
    const drop = new Set<number>()
    const lines = opt.crop ? null : (reg as ReturnType<typeof textRegion>).lines
    for (const b of list) {
      if (b.area < 20) { drop.add(b.id); continue }
      if (lines) {
        const yc = (b.y0 + b.y1) / 2 / k + cy
        if (!lines.some(([a, c]) => yc >= a - 2 && yc <= c + 2)) drop.add(b.id)
      }
    }
    if (drop.size) {
      const d = new Uint8Array(ref.d)
      for (let i = 0; i < d.length; i++) if (drop.has(labels[i])) d[i] = 0
      ref = { w: ref.w, h: ref.h, d }
    }
  }
  // 가는 선(실금) 지우기: 가운데 획 반 두께의 4.5%보다 가는 흰 틈 · 검은 선은 잡티로 본다
  const raw = ref
  let hair = opt.hairline ?? -1
  if (hair < 0) {
    const d0 = distance(ref)
    const sk0 = thin(ref)
    const v: number[] = []
    for (let i = 0; i < sk0.d.length; i++) if (sk0.d[i]) v.push(d0[i])
    v.sort((a, b) => a - b)
    hair = Math.max(1, Math.min(3, 0.045 * (v.length ? v[Math.floor(v.length / 2)] : 10)))
  }
  if (hair > 0) {
    const cleaned = cleanThin(ref, hair)
    // 가장자리는 건드리지 않게: 바뀐 곳 가운데 실금(양쪽이 같은 색으로 막힌 곳)만 받아들인다 → 닫기 · 열기 결과를 그대로 쓰되 모서리 뭉개짐을 막으려 원본과 다른 점만 덩어리로 보고, 덩어리 넓이가 작으면 원본을 둔다
    const diff: Mask = { w: ref.w, h: ref.h, d: new Uint8Array(ref.d.length) }
    for (let i = 0; i < diff.d.length; i++) diff.d[i] = cleaned.d[i] !== ref.d[i] ? 1 : 0
    const { labels, list } = blobs(diff)
    const keep = new Set<number>()
    for (const b of list) if (Math.max(b.x1 - b.x0, b.y1 - b.y0) > 6 * hair + 4) keep.add(b.id)
    const d = new Uint8Array(ref.d)
    for (let i = 0; i < d.length; i++) if (keep.has(labels[i])) d[i] = cleaned.d[i]
    ref = { w: ref.w, h: ref.h, d }
  }
  tick('흑백')
  const dist = distance(ref)
  tick('거리')
  const skeleton = thin(ref)
  tick('뼈대')
  const { nodes, edges } = buildGraph(skeleton, dist)
  prune(nodes, edges, dist, ref.w, 4)
  const chs = chains(nodes, edges)
  tick('사슬')
  const liveDeg = (n: number) => nodes[n].edges.filter((e) => !edges[e].dead).length
  // 지워진 덩어리는 회색 그림에서도 종이로(자가 걸리지 않게)
  const g2: Gray = { w: gray.w, h: gray.h, d: new Float32Array(gray.d) }
  {
    const paper = inkDark ? lv.light : lv.dark
    const grown = new Uint8Array(ref.d)
    const { w, h } = ref
    for (let pass = 0; pass < 2; pass++) {
      const s = new Uint8Array(grown)
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (!s[y * w + x] && (s[y * w + x - 1] || s[y * w + x + 1] || s[y * w + x - w] || s[y * w + x + w])) grown[y * w + x] = 1
    }
    const inkV = inkDark ? lv.dark : lv.light
    for (let i = 0; i < g2.d.length; i++) {
      if (!grown[i]) g2.d[i] = paper
      // 메운 실금은 잉크로
      else if (ref.d[i] && !raw.d[i]) g2.d[i] = inkV
    }
  }
  const stems = fitStems(chs, { gray: g2, cut: lv.cut, inkDark, dist, nodes, liveDeg })
  tick('줄기')
  // em = 글줄 키: 잉크 상자 높이를 글줄 수로 나눈 값
  let y0 = ref.h, y1 = 0
  for (let y = 0; y < ref.h; y++) for (let x = 0; x < ref.w; x++) if (ref.d[y * ref.w + x]) { if (y < y0) y0 = y; if (y > y1) y1 = y }
  const nLines = opt.crop ? 1 : Math.max(1, (reg as ReturnType<typeof textRegion>).lines.length)
  const scale = Math.max(40, (y1 - y0 + 1) / nLines)
  // 못 그린 덩어리(뼈대에 안 잡힌 짧은 곁가지 · 끝)를 줄기로 보탠다: 그려 보고 → 남은 곳을 다시 봄
  const fitCtx = { gray: g2, cut: lv.cut, inkDark, dist, nodes, liveDeg }
  // 잘못 잡힌 줄기 빼기: 제 잉크의 4분의 1 넘게 원본 밖으로 나가면 버린다(남은 곳은 다시 줄기로 보탠다)
  const dropBad = () => {
    const parts = drawRefParts(stems, scale, 'full')
    for (let i = stems.length - 1; i >= 0; i--) {
      const own = parts.perStem.get(stems[i].id)
      if (!own?.length) continue
      const { all, out } = coverage(own, scale, ref)
      if (all && out / all > 0.25) {
        const id = stems[i].id
        stems.splice(i, 1)
        for (const s of stems) for (const e of s.ends) if (e.to === id) { e.kind = 'free'; e.to = null }
      }
    }
  }
  for (let round = 0; round < 3; round++) {
    dropBad()
    const cur = rasterize(drawRef(stems, scale, 'full'), scale, ref.w, ref.h)
    if (!addResidualStems(stems, ref, cur, fitCtx)) break
  }
  dropBad()
  tuneJoinCaps(stems, scale, ref)
  tick('남은 곳')
  const inkEngine = drawRef(stems, scale, 'engine')
  const fullParts = drawRefParts(stems, scale, 'full')
  const inkFull = fullParts.ink
  const grain = grainStems(stems, fitCtx)
  const inkGrain = drawRef(grain, scale, 'full')
  const nib = fitNib(stems)
  tick('그리기')
  const oursGrain = rasterize(inkGrain, scale, ref.w, ref.h)
  // 견주는 자: 원본 흑백 그림의 가장자리는 픽셀 때문에 한 칸씩 우글우글하다. 그 거칠기를 맞히려 들지 않게,
  // 원본과 우리 그림을 똑같이 흐려 다시 흑백으로 만든 뒤(매끈하게 고른 뒤) 견준다. 꼴 차이만 남는다.
  const SM = opt.smooth ?? 2.5
  const smooth = (m: Mask): Mask => (SM > 0 ? binarize(blur({ w: m.w, h: m.h, d: Float32Array.from(m.d) }, SM), 0.5, true) : m)
  const refS = smooth(ref)
  const cmp = (ours: Mask): Match => match(refS, smooth(ours))
  const tool = fitTool(stems, grain)
  const tStems = toolStems(grain, stems, tool, (globalThis as { __toolDbg?: { w?: boolean; e?: boolean } }).__toolDbg)
  const inkTool = drawRef(tStems, scale, 'full')
  const oursTool = rasterize(inkTool, scale, ref.w, ref.h)
  const marks: Mark[] = [], markKinds: MarkKind[] = []
  // 자국은 매끈하게 고른 그림끼리 견줘 남은 조각에서만 찾는다(픽셀 거칠기는 자국이 아니다)
  let inkMark = inkTool, oursMark = oursTool
  for (let round = 0; round < (opt.trimRounds ?? 3); round++) {
    const cur = smooth(oursMark)
    const more = fitPatches(refS, cur, scale, opt.markMin ?? 20)
    if (!more.length) break
    const sorted = sortMarks(more, tStems, refS, cur)
    for (const m of sorted.marks) { if (m.kind >= 0) m.kind += markKinds.length; marks.push(m) }
    markKinds.push(...sorted.kinds)
    inkMark = applyPatches(inkMark, sorted.marks, scale)
    oursMark = rasterize(inkMark, scale, ref.w, ref.h)
  }
  tick('도구')
  const patches: Patch[] = []
  let inkTrim = inkGrain, oursTrim = oursGrain
  for (let round = 0; round < (opt.trimRounds ?? 3); round++) {
    const more = fitPatches(ref, oursTrim, scale, opt.trimMin ?? 20)
    if (!more.length) break
    patches.push(...more)
    inkTrim = applyPatches(inkTrim, more, scale)
    oursTrim = rasterize(inkTrim, scale, ref.w, ref.h)
  }
  tick('다듬기')
  const oursEngine = rasterize(inkEngine, scale, ref.w, ref.h)
  const oursFull = rasterize(inkFull, scale, ref.w, ref.h)
  const strict = { engine: match(ref, oursEngine).iou, full: match(ref, oursFull).iou, grain: match(ref, oursGrain).iou, tool: match(ref, oursTool).iou, mark: match(ref, oursMark).iou, trim: match(ref, oursTrim).iou }
  const res: Analysis = {
    gray, crop: { x: cx, y: cy, w: cw, h: ch, k }, cut: lv.cut, inkDark, raw, ref, skeleton, chains: chs, stems, scale,
    inkEngine, inkFull, perStem: fullParts.perStem, oursEngine, oursFull, matchEngine: cmp(oursEngine), matchFull: cmp(oursFull), grain, inkGrain, oursGrain, matchGrain: cmp(oursGrain), nib, tool, toolStems: tStems, inkTool, oursTool, matchTool: cmp(oursTool), refSmooth: refS, strict, marks, markKinds, inkMark, oursMark, matchMark: cmp(oursMark), patches, inkTrim, oursTrim, matchTrim: cmp(oursTrim), ms,
  }
  tick('견주기')
  return res
}
