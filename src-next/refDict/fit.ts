/**
 * 사전 먼저 분석기 · 맞추기.
 * 줄기 자리와 붓 값을 조금씩 움직여, 붓으로 그은 그림과 원본이 어긋나는 칸 수를 줄인다.
 * 줄기 수 · 이름 · 이음은 사전이 정한 그대로 두고 자리만 찾는다(뼈대를 그림에서 뽑지 않는다).
 */
import type { Grid, Nib, Scratch } from './nib'
import { scratchOf, strokePixels } from './nib'
import type { Dynamics, FitStem } from './model'
import { centerline, cloneStem, resolve, stampsOf, valid } from './model'

/** 도구: 붓 하나 + 눌림 + 줄기 종류마다 붓 배수(가로 · 세로) */
export interface Tools { nib: Nib; dyn: Dynamics; kinds: Record<string, [number, number]>; /** 고리는 타원 붓으로 */ ringEll?: boolean }
export const cloneTools = (t: Tools): Tools => ({ nib: { ...t.nib }, dyn: { ...t.dyn }, kinds: Object.fromEntries(Object.entries(t.kinds).map(([k, v]) => [k, [v[0], v[1]]])), ringEll: t.ringEll })
/** 그 줄기 종류가 쓰는 붓 */
export function nibFor(t: Tools, name: string): Nib {
  const k = t.kinds[name] ?? [1, 1]
  return { w: t.nib.w * k[0], h: t.nib.h * k[1], r: t.nib.r * Math.min(k[0], k[1]), ang: t.nib.ang, ell: t.ringEll && name === '둥근줄기' }
}

const key = (s: FitStem, t: Tools): string => {
  const r = (v: number) => Math.round(v * 200)
  return [s.turn ? s.turn.map(r).join('~') + '~' + r(s.bladeLen ?? 0) : '', s.blade ? `${s.blade[0] === null ? 'n' : r(s.blade[0])}:${s.blade[1] === null ? 'n' : r(s.blade[1])}:${s.bladeExt ? r(s.bladeExt[0]) + ':' + r(s.bladeExt[1]) : ''}` : '', r(s.a[0]), r(s.a[1]), r(s.b[0]), r(s.b[1]), r(s.bend[0]), r(s.bend[1]), r(s.c[0]), r(s.c[1]), r(s.rx), r(s.ry), r(s.sq * 10), r(s.k * 10), r(s.flare[0] * 10), r(s.flare[1] * 10), s.press.map((v) => r(v * 10)).join('/'), s.wig.map(r).join('/'), r(s.lead[0]), r(s.lead[1]), s.ring.map((v) => r(v * 10)).join('/'), r(s.soft * 10), s.rel.head, s.rel.tail,
    r(t.nib.w), r(t.nib.h), r(t.nib.r), r(t.nib.ang * 50), r(t.dyn.flare * 10), r(t.dyn.flareLen * 10), r(t.dyn.flareJoin * 10), t.ringEll ? 1 : 0, r((t.kinds[s.name]?.[0] ?? 1) * 10), r((t.kinds[s.name]?.[1] ?? 1) * 10)].join(',')
}

const OVERLAP = 0.2

export class CellFit {
  grid: Grid
  ref: Uint8Array
  cnt: Uint8Array
  sc: Scratch
  stems: FitStem[] = []
  tools: Tools
  private pix: Int32Array[] = []
  private keys: string[] = []
  /** 어긋난 칸 수(원본에만 + 그림에만) */
  err = 0
  refArea = 0
  /** 줄기 자국 넓이의 합 · 덮인 칸 수(둘의 차 = 줄기끼리 겹친 넓이) */
  private sum = 0
  private covered = 0
  /** 맞추기 점수: 어긋난 칸 + 겹친 넓이의 몫(줄기가 남의 잉크를 대신 덮지 않게) */
  score(): number { return this.err + OVERLAP * (this.sum - this.covered) }

  constructor(grid: Grid, ref: Uint8Array, stems: FitStem[], tools: Tools) {
    this.grid = grid
    this.ref = ref
    this.cnt = new Uint8Array(grid.w * grid.h)
    this.sc = scratchOf(grid)
    this.tools = cloneTools(tools)
    for (let i = 0; i < ref.length; i++) if (ref[i]) this.refArea++
    this.err = this.refArea
    this.set(stems, tools)
  }

  private add(list: Int32Array, sign: 1 | -1): void {
    const { cnt, ref } = this
    this.sum += sign * list.length
    if (sign > 0) for (let q = 0; q < list.length; q++) { const i = list[q]; if (cnt[i]++ === 0) { this.covered++; this.err += ref[i] ? -1 : 1 } }
    else for (let q = 0; q < list.length; q++) { const i = list[q]; if (--cnt[i] === 0) { this.covered--; this.err += ref[i] ? 1 : -1 } }
  }

  /** 줄기 · 붓을 바꿔 놓는다. 되돌리는 함수를 돌려준다 */
  set(stems: FitStem[], tools: Tools): () => void {
    const next = stems.map(cloneStem)
    resolve(next, (t, ang) => { const nb = nibFor(tools, t.name); return (Math.abs(nb.w * Math.sin(ang)) + Math.abs(nb.h * Math.cos(ang))) * t.k })
    const prev = { stems: this.stems, tools: this.tools, pix: this.pix.slice(), keys: this.keys.slice() }
    const pix: Int32Array[] = [], keys: string[] = []
    for (let i = 0; i < next.length; i++) {
      const k = key(next[i], tools)
      if (k === this.keys[i]) { pix.push(this.pix[i]); keys.push(k); continue }
      if (this.pix[i]) this.add(this.pix[i], -1)
      const nib = nibFor(tools, next[i].name)
      const p = strokePixels(nib, stampsOf(next[i], tools.dyn, nib.w, nib.h), next[i].k, next[i].closed, this.grid, this.sc)
      this.add(p, 1)
      pix.push(p); keys.push(k)
    }
    for (let i = next.length; i < this.pix.length; i++) this.add(this.pix[i], -1)
    this.stems = next; this.tools = cloneTools(tools); this.pix = pix; this.keys = keys
    return () => {
      for (let i = 0; i < Math.max(prev.pix.length, pix.length); i++) {
        if (prev.keys[i] === keys[i]) continue
        if (pix[i]) this.add(pix[i], -1)
        if (prev.pix[i]) this.add(prev.pix[i], 1)
      }
      this.stems = prev.stems; this.tools = prev.tools; this.pix = prev.pix; this.keys = prev.keys
    }
  }

  /** 고쳐 보고 나아지면 둔다 */
  attempt(mutate: (stems: FitStem[]) => void, cost?: (stems: FitStem[]) => number): boolean {
    const before = this.score() + (cost ? cost(this.stems) : 0)
    const trial = this.stems.map(cloneStem)
    mutate(trial)
    const undo = this.set(trial, this.tools)
    if (this.stems.every(valid) && this.score() + (cost ? cost(this.stems) : 0) < before - 1e-9) return true
    undo()
    return false
  }

  /** 줄기 si가 혼자 덮는 원본 잉크 칸 수와 자국 넓이 */
  ownInk(si: number): { own: number; alone: number; area: number } {
    const p = this.pix[si]
    let own = 0, alone = 0
    for (let q = 0; q < p.length; q++) if (this.cnt[p[q]] === 1) { alone++; if (this.ref[p[q]]) own++ }
    return { own, alone, area: p.length }
  }

  /** 지금 그림(0/1) */
  mask(): Uint8Array {
    const d = new Uint8Array(this.cnt.length)
    for (let i = 0; i < d.length; i++) d[i] = this.cnt[i] ? 1 : 0
    return d
  }

  iou(): number {
    let both = 0, uni = 0
    for (let i = 0; i < this.cnt.length; i++) { const o = this.cnt[i] > 0, r = this.ref[i] > 0; if (o && r) both++; if (o || r) uni++ }
    return uni ? both / uni : 0
  }
}

type Move = (stems: FitStem[], d: number) => void

/** 한 방향으로 나아지는 동안 계속 간다. 안 나아지면 반대로 */
function line(cell: CellFit, move: Move, d: number, cost?: (stems: FitStem[]) => number): boolean {
  let any = false
  for (const dir of [1, -1]) {
    let n = 0
    while (n < 12 && cell.attempt((s) => move(s, dir * d), cost)) { n++; any = true }
    if (n) break
  }
  return any
}

export interface Stage {
  /** 자소 묶음째 옮기기 · 늘이기 */
  groups?: boolean
  /** 줄기 낱낱이 */
  stems?: boolean
  /** 휨 */
  bend?: boolean
  /** 곧은 줄기에도 휨 */
  bendAll?: boolean
  /** 줄기마다 붓 크기 배수 */
  k?: boolean
  /** 줄기마다 누르는 세기 변화(다섯 마디) */
  press?: boolean
  /** 끌 돌리기(머리 · 허리 · 맺음 날 각도) */
  turn?: boolean
  /** 줄기마다 중심선 잔휨(세 마디) */
  wig?: boolean
  /** 들어가는 길(기필): 이 이름의 줄기만 */
  lead?: string[]
  steps: number[]
}

function groupMoves(cell: CellFit): Move[] {
  const tags = [...new Set(cell.stems.map((s) => s.tag))]
  const moves: Move[] = []
  const sel: ((s: FitStem) => boolean)[] = [() => true, ...tags.map((t) => (s: FitStem) => s.tag === t)]
  for (const pick of sel) {
    const box = (stems: FitStem[]) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      for (const s of stems) if (pick(s)) for (const p of s.closed ? [[s.c[0] - s.rx, s.c[1] - s.ry], [s.c[0] + s.rx, s.c[1] + s.ry]] : [s.a, s.b]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]) }
      return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
    }
    const each = (stems: FitStem[], f: (p: [number, number]) => void, g?: (s: FitStem) => void) => {
      for (const s of stems) if (pick(s)) { f(s.home); if (s.closed) { f(s.c); g?.(s) } else { f(s.a); f(s.b); g?.(s) } }
    }
    moves.push((st, d) => each(st, (p) => { p[0] += d }))
    moves.push((st, d) => each(st, (p) => { p[1] += d }))
    moves.push((st, d) => { const b = box(st), f = 1 + (2 * d) / b.w; each(st, (p) => { p[0] = b.cx + (p[0] - b.cx) * f }, (s) => { s.rx *= f; s.bend[0] *= f; s.g[0] *= f; s.len0 *= Math.hypot(Math.cos(s.dir0) * f, Math.sin(s.dir0)) }) })
    moves.push((st, d) => { const b = box(st), f = 1 + (2 * d) / b.h; each(st, (p) => { p[1] = b.cy + (p[1] - b.cy) * f }, (s) => { s.ry *= f; s.bend[1] *= f; s.g[1] *= f; s.len0 *= Math.hypot(Math.cos(s.dir0), Math.sin(s.dir0) * f) }) })
    // 한쪽 가장자리만 밀기(반대쪽은 제자리)
    for (const side of [-1, 1]) {
      moves.push((st, d) => { const b = box(st), f = 1 + d / b.w, o = b.cx - side * b.w / 2; each(st, (p) => { p[0] = o + (p[0] - o) * f }, (s) => { s.rx *= f; s.bend[0] *= f; s.g[0] *= f; s.len0 *= Math.hypot(Math.cos(s.dir0) * f, Math.sin(s.dir0)) }) })
      moves.push((st, d) => { const b = box(st), f = 1 + d / b.h, o = b.cy - side * b.h / 2; each(st, (p) => { p[1] = o + (p[1] - o) * f }, (s) => { s.ry *= f; s.bend[1] *= f; s.g[1] *= f; s.len0 *= Math.hypot(Math.cos(s.dir0), Math.sin(s.dir0) * f) }) })
    }
  }
  return moves
}

function stemMoves(cell: CellFit, st: Stage): Move[] {
  const moves: Move[] = []
  cell.stems.forEach((s0, i) => {
    if (s0.parked) return
    if (s0.closed) {
      moves.push((s, d) => { s[i].c[0] += d }, (s, d) => { s[i].c[1] += d })
      moves.push((s, d) => { s[i].rx = Math.max(1, s[i].rx + d) }, (s, d) => { s[i].ry = Math.max(1, s[i].ry + d) })
      moves.push((s, d) => { s[i].sq = Math.max(2, Math.min(12, s[i].sq + d * 0.4)) })
      if (st.k) moves.push((s, d) => { s[i].soft = Math.max(-0.3, Math.min(0.5, s[i].soft + d * 0.02)) })
    } else {
      moves.push((s, d) => { s[i].a[0] += d; s[i].b[0] += d }, (s, d) => { s[i].a[1] += d; s[i].b[1] += d })
      moves.push((s, d) => { s[i].a[0] += d }, (s, d) => { s[i].a[1] += d }, (s, d) => { s[i].b[0] += d }, (s, d) => { s[i].b[1] += d })
      if (st.bend && (st.bendAll || !s0.straight)) moves.push((s, d) => { s[i].bend[0] += d / 2 }, (s, d) => { s[i].bend[1] += d / 2 })
    }
    if (!s0.closed && st.lead?.includes(s0.name)) {
      // 들어가는 길은 붓 가로 한 개 반을 넘지 않는다
      const cap = cell.tools.nib.w * 1.5
      for (const q of [0, 1]) moves.push((s, d) => { const v = [s[i].lead[0], s[i].lead[1]]; v[q] += d; if (Math.hypot(v[0], v[1]) <= cap) s[i].lead[q] = v[q] })
      // 곡선 가운데는 그대로 두고 들어가는 길만 늘이기
      for (const q of [0, 1]) moves.push((s, d) => { const v = [s[i].lead[0], s[i].lead[1]]; v[q] += d; if (Math.hypot(v[0], v[1]) <= cap) { s[i].lead[q] = v[q]; s[i].bend[q] -= d / 2 } })
    }
    if (st.k) {
      moves.push((s, d) => { s[i].k = Math.max(0.3, Math.min(2.2, s[i].k * (1 + d * 0.02))) })
      if (!s0.closed && st.turn && s0.blade && s0.turn) for (let q = 0; q < 3; q++) moves.push((s, d) => { const t = s[i].turn!; s[i].turn = [t[0], t[1], t[2]]; s[i].turn![q] = Math.max(-1.2, Math.min(1.2, t[q] + d * 0.012)) })
      if (!s0.closed && st.wig) for (let q = 0; q < 3; q++) moves.push((s, d) => { const lim = s[i].free ? 14 : 40; s[i].wig[q] = Math.max(-lim, Math.min(lim, s[i].wig[q] + d / 2)) })
      if (s0.closed && st.press) for (let q = 0; q < 8; q++) moves.push((s, d) => { s[i].ring[q] = Math.max(0.5, Math.min(1.6, s[i].ring[q] + d * 0.02)) })
      // 줄기마다 끝 눌림(머리 · 맺음)
      if (!s0.closed && st.press) for (const q of [0, 1]) moves.push((s, d) => { s[i].flare[q] = Math.max(-0.4, Math.min(0.8, s[i].flare[q] + d * 0.02)) })
      if (!s0.closed && st.press) for (let q = 0; q < 5; q++) moves.push((s, d) => { s[i].press[q] = Math.max(0.3, Math.min(1.8, s[i].press[q] + d * 0.02)) })
    }
  })
  return moves
}

export function descend(cell: CellFit, st: Stage, cost?: (stems: FitStem[]) => number): void {
  for (const d of st.steps) {
    for (let round = 0; round < 6; round++) {
      let any = false
      if (st.groups) for (const m of groupMoves(cell)) any = line(cell, m, d, cost) || any
      if (st.stems) for (const m of stemMoves(cell, st)) any = line(cell, m, d, cost) || any
      if (!any) break
    }
  }
}

/** 붓 값(모든 글자가 같이 쓰는 도구)을 맞춘다 */
export function tuneTools(cells: CellFit[], tools: Tools, steps: number[], free: { ang?: boolean; flare?: boolean; kinds?: string[] } = {}): Tools {
  let cur = cloneTools(tools)
  const total = () => cells.reduce((a, c) => a + c.score(), 0)
  const tryTools = (next: Tools): boolean => {
    const before = total()
    const undo = cells.map((c) => c.set(c.stems, next))
    if (total() < before) { cur = next; return true }
    undo.forEach((u) => u())
    return false
  }
  const params: ((t: Tools, d: number) => void)[] = [
    (t, d) => { t.nib.w = Math.max(1, t.nib.w + d) },
    (t, d) => { t.nib.h = Math.max(1, t.nib.h + d) },
    (t, d) => { t.nib.r = Math.max(0, t.nib.r + d / 2) },
  ]
  if (free.ang) params.push((t, d) => { t.nib.ang += d * 0.01 })
  if (free.flare) params.push((t, d) => { t.dyn.flare = Math.max(0, t.dyn.flare + d * 0.03) }, (t, d) => { t.dyn.flareLen = Math.max(0.15, Math.min(1, t.dyn.flareLen + d * 0.05)) })
  if (free.flare) params.push((t, d) => { t.dyn.flareJoin = Math.max(-0.3, Math.min(0.8, t.dyn.flareJoin + d * 0.03)) })
  for (const name of free.kinds ?? []) for (const ax of [0, 1]) params.push((t, d) => { const k = t.kinds[name] ?? (t.kinds[name] = [1, 1]); k[ax] = Math.max(0.4, Math.min(2.2, k[ax] * (1 + d * 0.02))) })
  for (const d of steps) for (let round = 0; round < 4; round++) {
    let any = false
    for (const p of params) for (const dir of [1, -1]) {
      let n = 0
      for (; n < 10; n++) { const next = cloneTools(cur); p(next, dir * d); if (!tryTools(next)) break }
      if (n) { any = true; break }
    }
    if (!any) break
  }
  return cur
}

/**
 * 붓 그림이 못 덮은 큰 잉크 덩어리가 남으면, 그 자소의 줄기를 하나씩 그 덩어리로 옮겨 보고 나머지를 다시 맞춘다.
 * 나아지면 둔다. 예: 사전은 누운 꼭지인데 그림은 선 꼭지(누운 꼭지가 가로줄기 반쪽을 대신 덮고 있던 것).
 * 덩어리의 긴 쪽 = 중심선, 짧은 폭 = 붓 크기 배수.
 */
export function reseed(cell: CellFit): number {
  const { grid, ref } = cell
  let done = 0
  for (let turn = 0; turn < 3; turn++) {
    const cnt = cell.cnt
    const seen = new Uint8Array(ref.length)
    const comps: number[][] = []
    for (let i0 = 0; i0 < ref.length; i0++) {
      if (!ref[i0] || cnt[i0] || seen[i0]) continue
      const comp: number[] = [i0]
      seen[i0] = 1
      for (let q = 0; q < comp.length; q++) {
        const i = comp[q], x = i % grid.w
        for (const j of [i - 1, i + 1, i - grid.w, i + grid.w]) {
          if (j < 0 || j >= ref.length || seen[j] || !ref[j] || cnt[j]) continue
          if ((j === i - 1 && x === 0) || (j === i + 1 && x === grid.w - 1)) continue
          seen[j] = 1; comp.push(j)
        }
      }
      comps.push(comp)
    }
    comps.sort((p, q) => q.length - p.length)
    let moved = false
    for (const comp of comps.slice(0, 3)) {
      const h0 = cell.tools.nib.h
      if (comp.length * (1 / grid.scale) ** 2 < 0.3 * h0 * h0) break
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, mx = 0, my = 0
      for (const i of comp) { const x = i % grid.w, y = Math.floor(i / grid.w); mx += x; my += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      // 덩어리가 상자를 얼마나 채우나: 가느다란 테두리 조각(가장자리 어긋남)은 줄기가 아니다
      if (comp.length < 0.5 * (x1 - x0 + 1) * (y1 - y0 + 1)) continue
      const cxp = grid.x0 + mx / comp.length / grid.scale, cyp = grid.y0 + my / comp.length / grid.scale
      let bd = Infinity, tag = ''
      cell.stems.forEach((o) => { const ln = centerline(o); for (const p of ln.length === 2 ? [ln[0], ln[1], [(ln[0][0] + ln[1][0]) / 2, (ln[0][1] + ln[1][1]) / 2]] : ln) { const d = Math.hypot(p[0] - cxp, p[1] - cyp); if (d < bd) { bd = d; tag = o.tag } } })
      const bx0 = grid.x0 + x0 / grid.scale, bx1 = grid.x0 + (x1 + 1) / grid.scale, by0 = grid.y0 + y0 / grid.scale, by1 = grid.y0 + (y1 + 1) / grid.scale
      const bw = bx1 - bx0, bh = by1 - by0
      const before = cell.score()
      const snapshot = cell.stems.map(cloneStem)
      // 짧은 줄기부터 옮겨 본다
      const lost = (i: number) => { const o = cell.ownInk(i), nb = nibFor(cell.tools, snapshot[i].name); return o.own <= 0.5 * o.alone || o.own * (1 / grid.scale) ** 2 <= 0.1 * nb.h * nb.h }
      const order = cell.stems.map((s, i) => i).filter((i) => !cell.stems[i].closed && !cell.stems[i].reseeded && cell.stems[i].tag === tag && lost(i)).sort((p, q) => Number(!!snapshot[q].parked) - Number(!!snapshot[p].parked))
      for (const si of order) {
        const nib = nibFor(cell.tools, snapshot[si].name)
        const vertical = bh >= bw
        const trial = snapshot.map(cloneStem)
        const t = trial[si]
        t.k = Math.max(0.15, Math.min(2.2, vertical ? bw / nib.w : bh / nib.h)); t.press = [1, 1, 1, 1, 1]; t.wig = [0, 0, 0]; t.lead = [0, 0]; t.roam = 0; t.flare = [0, 0]; t.bend = [0, 0]; t.reseeded = true; t.parked = false; t.len0 = 0
        const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2
        if (vertical) { const e = (nib.h * t.k) / 2; t.a = [cx, by0 + e]; t.b = [cx, Math.max(by0 + e, by1 + nib.h * 0.3)] }
        else { const e = (nib.w * t.k) / 2; t.a = [bx0 + e, cy]; t.b = [Math.max(bx0 + e, bx1 - e), cy] }
        t.dir0 = Math.atan2(t.b[1] - t.a[1], t.b[0] - t.a[0])
        // 이 줄기에 닿던 줄기 · 이 줄기가 닿던 줄기와의 관계는 푼다
        t.rel = { head: null, tail: null }
        for (const o of trial) { if (o.rel.head === t.n) o.rel.head = null; if (o.rel.tail === t.n) o.rel.tail = null }
        cell.set(trial, cell.tools)
        descend(cell, { stems: true, bend: true, steps: [6, 3, 1.5] })
        if (cell.score() < before * 0.985) { moved = true; done++; break }
        cell.set(snapshot, cell.tools)
      }
      if (moved) break
    }
    if (!moved) break
  }
  return done
}

/**
 * 자소 묶음 자리 훑기: 묶음 상자의 네 가장자리를 하나씩, 칸 전체 범위에서 훑어 가장 좋은 자리를 고른다.
 * 조금씩 움직여서는 못 빠져나오는 틀린 자리(ㄹ이 납작하게 눌린 채 굳는 것)를 넘기 위한 첫 단계.
 */
export function scanGroups(cell: CellFit, range: { x0: number; y0: number; x1: number; y1: number }, n = 14): void {
  const tags = [...new Set(cell.stems.map((s) => s.tag))]
  const boxOf = (stems: FitStem[], tag: string) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const s of stems) if (s.tag === tag) for (const p of s.closed ? [[s.c[0] - s.rx, s.c[1] - s.ry], [s.c[0] + s.rx, s.c[1] + s.ry]] : [s.a, s.b]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]) }
    return [x0, y0, x1, y1]
  }
  const remap = (stems: FitStem[], tag: string, from: number[], to: number[]) => {
    for (const ax of [0, 1]) {
      const a0 = from[ax], a1 = from[ax + 2], b0 = to[ax], b1 = to[ax + 2]
      const f = a1 - a0 > 1 ? (b1 - b0) / (a1 - a0) : 1
      const mv = (v: number) => (a1 - a0 > 1 ? b0 + (v - a0) * f : v + (b0 + b1) / 2 - (a0 + a1) / 2)
      for (const s of stems) if (s.tag === tag) {
        s.home[ax] = mv(s.home[ax])
        if (s.closed) { s.c[ax] = mv(s.c[ax]); if (ax === 0) s.rx *= f; else s.ry *= f }
        else { s.a[ax] = mv(s.a[ax]); s.b[ax] = mv(s.b[ax]); s.bend[ax] *= f; s.len0 *= ax === 0 ? Math.hypot(Math.cos(s.dir0) * f, Math.sin(s.dir0)) : Math.hypot(Math.cos(s.dir0), Math.sin(s.dir0) * f) }
        s.g[ax] *= f
      }
    }
  }
  const minW = (range.x1 - range.x0) * 0.12, minH = (range.y1 - range.y0) * 0.12
  for (let round = 0; round < 3; round++) {
    let any = false
    for (const tag of tags) for (const edge of [0, 1, 2, 3]) {
      const from = boxOf(cell.stems, tag)
      const lo = edge % 2 === 0 ? range.x0 : range.y0, hi = edge % 2 === 0 ? range.x1 : range.y1
      let bestV: number | null = null, bestS = cell.score()
      for (let k = 0; k <= n; k++) {
        const v = lo + ((hi - lo) * k) / n
        const to = from.slice()
        to[edge] = v
        const flat = from[edge % 2 + 2] - from[edge % 2] <= 1
        if (!flat && (edge < 2 ? to[edge % 2 + 2] - v : v - to[edge % 2]) < (edge % 2 === 0 ? minW : minH)) continue
        if (flat) { to[edge % 2] = v; to[edge % 2 + 2] = v }
        const trial = cell.stems.map(cloneStem)
        remap(trial, tag, from, to)
        const undo = cell.set(trial, cell.tools)
        const sc = cell.stems.every(valid) ? cell.score() : Infinity
        undo()
        if (sc < bestS - 1e-9) { bestS = sc; bestV = v }
      }
      if (bestV !== null) {
        const to = from.slice()
        if (from[edge % 2 + 2] - from[edge % 2] <= 1) { to[edge % 2] = bestV; to[edge % 2 + 2] = bestV } else to[edge] = bestV
        const trial = cell.stems.map(cloneStem)
        remap(trial, tag, from, to)
        cell.set(trial, cell.tools)
        any = true
      }
    }
    if (!any) break
  }
}
