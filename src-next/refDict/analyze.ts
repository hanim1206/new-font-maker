/**
 * 사전 먼저 분석기 · 한 줄 흐름.
 * 그림 → 잉크 판 → 글자 칸 → (글자) → 사전 줄기 놓기 → 줄기 자리 · 붓 맞추기.
 */
import type { Gray, Mask } from './image'
import { binarize, blobs, blur, levels, resample } from './image'
import type { Cell } from './cells'
import { cellsOf } from './cells'
import type { Dict } from './dict'
import { inkBox } from './dict'
import type { Grid, Nib, Pt } from './nib'
import type { FitStem } from './model'
import { cloneStem, fitStemOf } from './model'
import type { Stage, Tools } from './fit'
import { CellFit, descend, reseed, scanGroups, tuneTools } from './fit'
import { followStrokes, readBlades } from './blade'
import type { BladeRead } from './blade'

export interface Prepared { ref: Mask; scale: number; ox: number; oy: number }

/** 잉크 상자로 자르고 긴 변을 long 칸으로 맞춘 잉크 판 */
export function prepare(g: Gray, long = 1600, sigma = 1.2): Prepared {
  const lv = levels(g)
  const rough = binarize(g, lv.cut, false)
  let n = 0
  for (let i = 0; i < rough.d.length; i++) n += rough.d[i]
  const invert = n > rough.d.length / 2
  const m0 = invert ? binarize(g, lv.cut, true) : rough
  let x0 = g.w, x1 = 0, y0 = g.h, y1 = 0
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (m0.d[y * g.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  const pad = 6
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(g.w - 1, x1 + pad); y1 = Math.min(g.h - 1, y1 + pad)
  const scale = long / Math.max(x1 - x0 + 1, y1 - y0 + 1)
  const big = blur(resample(g, x0, y0, x1 - x0 + 1, y1 - y0 + 1, scale), scale > 1 ? sigma : 0)
  const ref = binarize(big, levels(big).cut, invert)
  // 외곽선에서 떨어져 있는 덩어리는 떨어진 채로 둔다: 원본에서 따로인 두 덩어리가 키우고 흐리는 사이 붙었으면(가는 틈) 그 틈을 다시 판다.
  // 틈 = 원본에서는 잉크가 아닌데 여기서는 잉크이고, 3칸 안에 서로 다른 원본 덩어리 둘이 있는 칸 (하니무스 12-22: 선인장 ㅅ 두 획은 떨어져 있다)
  const src = blobs(m0).labels
  const at = (X: number, Y: number) => { const sx = Math.min(g.w - 1, Math.floor(X / scale) + x0), sy = Math.min(g.h - 1, Math.floor(Y / scale) + y0); return src[sy * g.w + sx] }
  const cut: number[] = []
  for (let Y = 0; Y < ref.h; Y++) for (let X = 0; X < ref.w; X++) {
    if (!ref.d[Y * ref.w + X] || at(X, Y) > 0) continue
    let a = 0, two = false
    for (let dy = -3; dy <= 3 && !two; dy++) for (let dx = -3; dx <= 3; dx++) {
      const xx = X + dx, yy = Y + dy
      if (xx < 0 || yy < 0 || xx >= ref.w || yy >= ref.h) continue
      const l = at(xx, yy)
      if (l > 0) { if (!a) a = l; else if (l !== a) { two = true; break } }
    }
    if (two) cut.push(Y * ref.w + X)
  }
  for (const i of cut) ref.d[i] = 0
  return { ref, scale, ox: x0, oy: y0 }
}

/** 붓 첫 어림: 세로로 긴 잉크의 가로 폭 = 붓 가로, 가로로 긴 잉크의 세로 폭 = 붓 세로(가운데값) */
export function guessNib(m: Mask): Nib {
  const { w, h, d } = m
  const hr = new Uint16Array(w * h), vr = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) { let x = 0; while (x < w) { if (!d[y * w + x]) { x++; continue } let e = x; while (e < w && d[y * w + e]) e++; for (let k = x; k < e; k++) hr[y * w + k] = e - x; x = e } }
  for (let x = 0; x < w; x++) { let y = 0; while (y < h) { if (!d[y * w + x]) { y++; continue } let e = y; while (e < h && d[e * w + x]) e++; for (let k = y; k < e; k++) vr[k * w + x] = e - y; y = e } }
  const ws: number[] = [], hs: number[] = []
  for (let i = 0; i < w * h; i += 3) if (d[i]) { if (vr[i] > 2.5 * hr[i]) ws.push(hr[i]); else if (hr[i] > 2.5 * vr[i]) hs.push(vr[i]) }
  const med = (a: number[]) => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0 }
  const nw = med(ws), nh = med(hs)
  const W = nw || nh || 10, H = nh || nw || 10
  return { w: W, h: H, r: Math.min(W, H) * 0.15, ang: 0 }
}

export function cellMask(ref: Mask, labels: Int32Array, cell: Cell, pad: number): { grid: Grid; d: Uint8Array } {
  const x0 = Math.max(0, cell.x0 - pad), y0 = Math.max(0, cell.y0 - pad), x1 = Math.min(ref.w - 1, cell.x1 + pad), y1 = Math.min(ref.h - 1, cell.y1 + pad)
  const w = x1 - x0 + 1, h = y1 - y0 + 1
  const ids = new Set(cell.blobIds)
  const d = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ids.has(labels[(y + y0) * ref.w + x + x0])) d[y * w + x] = 1
  return { grid: { w, h, scale: 1, x0, y0 }, d }
}

/** 판을 1/f로 줄인다(상자 평균 ≥ 절반) */
export function shrink(grid: Grid, d: Uint8Array, f: number): { grid: Grid; d: Uint8Array } {
  const w = Math.ceil(grid.w / f), h = Math.ceil(grid.h / f)
  const o = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0
    for (let yy = y * f; yy < Math.min(grid.h, (y + 1) * f); yy++) for (let xx = x * f; xx < Math.min(grid.w, (x + 1) * f); xx++) { s += d[yy * grid.w + xx]; n++ }
    o[y * w + x] = s * 2 >= n ? 1 : 0
  }
  return { grid: { w, h, scale: grid.scale / f, x0: grid.x0, y0: grid.y0 }, d: o }
}

/** 사전 줄기를 칸에 놓는다: 사전 잉크 상자 → 칸 잉크 상자 */
export function placeStems(dict: Dict, ch: string, cell: Cell): FitStem[] | null {
  const ds = dict.get(ch)
  if (!ds) return null
  const b = inkBox(ds)
  const sx = (cell.x1 - cell.x0 + 1) / (b.x1 - b.x0), sy = (cell.y1 - cell.y0 + 1) / (b.y1 - b.y0)
  const map = (p: Pt): Pt => [cell.x0 + (p[0] - b.x0) * sx, cell.y0 + (p[1] - b.y0) * sy]
  const roam = 0.22 * Math.min(cell.x1 - cell.x0, cell.y1 - cell.y0)
  return ds.map((d) => ({ ...fitStemOf(d, map), roam }))
}

export interface CellResult { cell: Cell; ch: string; fit: CellFit; log: [string, number][]; variant: string }

/**
 * 사전이 아는 다른 꼴. 지금은 꼭지 하나: 누운 꼭지 ↔ 선 꼭지(줄기 사전 「ㅊ ㅎ 선 · 누운 꼭지」).
 * 평균 글자가 누운 꼴이면 선 꼴도 같이 맞춰 보고 나은 쪽을 고른다.
 */
export function variantsOf(stems: FitStem[]): { name: string; stems: FitStem[] }[] {
  const out = [{ name: '', stems }]
  const i = stems.findIndex((s) => s.name === '꼭지' && !s.closed)
  if (i < 0) return out
  // 꼭지를 잠깐 빼 두고 나머지를 먼저 맞춘 뒤, 남은 잉크 덩어리에서 꼭지를 찾는다
  const alt = stems.map(cloneStem)
  const t = alt[i]
  const m: Pt = [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2]
  t.a = [m[0], m[1]]; t.b = [m[0], m[1]]; t.bend = [0, 0]; t.k = 0.02; t.parked = true; t.len0 = 0; t.roam = 0
  out.push({ name: '꼭지 다시 찾기', stems: alt })
  return out
}
export interface Analysis { prep: Prepared; cells: CellResult[]; tools: Tools; blade: BladeRead; log: string[] }

/**
 * text: 글자들. 한 칸에 후보가 여럿이면 `서|시|셔`처럼 적는다(칸 사이는 띄어쓰기) → 사전 줄기로 맞춰 보고 가장 잘 맞는 글자를 고른다.
 */
export function analyzeText(g: Gray, dict: Dict, text: string, opt: { long?: number; trace?: (s: string) => void; stop?: string } = {}): Analysis {
  const say = opt.trace ?? (() => {})
  const prep = prepare(g, opt.long)
  const alts = text.includes('|') ? text.trim().split(/\s+/).map((t) => t.split('|')) : [...text.replace(/\s/g, '')].map((c) => [c])
  const chars = alts.map((a) => a[0])
  const { cells, labels } = cellsOf(prep.ref, chars.length)
  if (cells.length !== chars.length) throw new Error(`칸 ${cells.length}개 ≠ 글자 ${chars.length}자`)
  let tools: Tools = { nib: guessNib(prep.ref), dyn: { flare: 0.1, flareLen: 1, flareJoin: 0 }, kinds: {} }
  say(`붓 첫 어림 가로 ${tools.nib.w} 세로 ${tools.nib.h}`)
  const F = 3
  const fine = cells.map((c) => cellMask(prep.ref, labels, c, Math.round(tools.nib.w)))
  const coarse = fine.map((m) => shrink(m.grid, m.d, F))
  const results: CellResult[] = []
  // 1 거칠게: 자소 묶음 → 줄기
  const cfits = cells.map((c, i) => {
    let best: { fit: CellFit; log: [string, number][]; variant: string; ch: string } | null = null
    for (const ch of alts[i]) {
    const placed = placeStems(dict, ch, c)
    if (!placed) { if (alts[i].length === 1) throw new Error(`사전에 없는 글자 ${ch}`); continue }
    let mine: { fit: CellFit; log: [string, number][]; variant: string; ch: string } | null = null
    for (const v of variantsOf(placed)) {
      const fit = new CellFit(coarse[i].grid, coarse[i].d, v.stems, tools)
      const log: [string, number][] = [['놓기', fit.iou()]]
      const hh = tools.nib.h / 2
      scanGroups(fit, { x0: c.x0 + hh, y0: c.y0 + hh, x1: c.x1 - hh, y1: c.y1 - hh })
      log.push(['훑기', fit.iou()])
      descend(fit, { groups: true, steps: [24, 12, 6] })
      log.push(['자소 묶음', fit.iou()])
      if (opt.stop !== 'groups') {
        descend(fit, { stems: true, bend: true, k: v.name !== '', steps: [12, 6, 3] })
        log.push(['줄기', fit.iou()])
      }
      if (v.name && opt.stop !== 'groups') { if (!reseed(fit)) { say(`${ch} 「${v.name}」: 남은 잉크에서 못 찾음`); continue } log.push(['꼭지 찾기', fit.iou()]) }
      if (v.name) say(`${ch} 다른 꼴 「${v.name}」 점수 ${fit.score().toFixed(0)} (사전 꼴 ${mine?.fit.score().toFixed(0)})`)
      if (!mine || fit.score() < mine.fit.score() * 0.97) mine = { fit, log, variant: v.name, ch }
    }
    if (!mine) continue
    const sc = pickScore(mine.fit)
    if (alts[i].length > 1) say(`칸 ${i + 1} 후보 ${ch}: 점수 ${sc.toFixed(0)} (어긋남 ${mine.fit.err} · 일치 ${(mine.fit.iou() * 100).toFixed(1)}%)`)
    if (!best || sc < pickScore(best.fit)) best = mine
    }
    chars[i] = best!.ch
    results.push({ cell: c, ch: chars[i], fit: best!.fit, log: best!.log, variant: best!.variant })
    return best!.fit
  })
  if (opt.stop) return { prep, cells: results, tools, blade: { kind: '둥근 붓', straight: 0, of: 0, ends: [], short: 0, round: 0, apart: [] }, log: [] }
  for (let it = 0; it < 2; it++) {
    tools = tuneTools(cfits, tools, [6, 3, 1.5])
    cfits.forEach((fit, i) => { descend(fit, { groups: true, stems: true, bend: true, steps: [6, 3] }); results[i].log.push([`붓 ${it + 1}`, fit.iou()]) })
  }
  say(`거친 판 붓 가로 ${tools.nib.w.toFixed(1)} 세로 ${tools.nib.h.toFixed(1)} 굴림 ${tools.nib.r.toFixed(1)}`)
  // 2 곱게
  const ffits = cells.map((c, i) => {
    const fit = new CellFit(fine[i].grid, fine[i].d, cfits[i].stems, tools)
    results[i].fit = fit
    return fit
  })
  const stage = (name: string, st: Stage) => ffits.forEach((fit, i) => { descend(fit, st); results[i].log.push([name, fit.iou()]) })
  stage('곱게', { stems: true, bend: true, steps: [3, 1.5] })
  tools = tuneTools(ffits, tools, [2, 1, 0.5], { flare: true })
  stage('붓 하나', { stems: true, bend: true, bendAll: true, steps: [2, 1, 0.5] })
  ffits.forEach((fit, i) => { const n = reseed(fit); if (n) { say(`${chars[i]}: 다시 찾은 줄기 ${n}`); descend(fit, { stems: true, bend: true, k: true, steps: [2, 1] }); results[i].log.push(['다시 찾기', fit.iou()]) } })
  // 고리: 둥근 네모 붓 ↔ 타원 붓, 나은 쪽
  {
    const rings = ffits.filter((f) => f.stems.some((s) => s.closed))
    if (rings.length) {
      const before = rings.reduce((a, f) => a + f.score(), 0)
      const keep = rings.map((f) => f.stems)
      const alt: Tools = { ...tools, ringEll: true }
      rings.forEach((f) => { f.set(f.stems, alt); descend(f, { stems: true, k: true, steps: [3, 1.5, 0.75] }) })
      const after = rings.reduce((a, f) => a + f.score(), 0)
      say(`고리 붓: 둥근 네모 ${before.toFixed(0)} · 타원 ${after.toFixed(0)}`)
      if (after < before) { tools = alt; ffits.forEach((f) => f.set(f.stems, tools)) } else rings.forEach((f, i) => f.set(keep[i], tools))
    }
  }
  const names = [...new Set(ffits.flatMap((f) => f.stems.map((s) => s.name)))]
  for (let it = 0; it < 2; it++) {
    tools = tuneTools(ffits, tools, [2, 1, 0.5], { flare: true, kinds: names })
    stage(`종류별 붓 ${it + 1}`, { stems: true, bend: true, bendAll: true, steps: [2, 1, 0.5] })
  }
  stage('줄기별 세기', { stems: true, bend: true, bendAll: true, k: true, steps: [2, 1, 0.5] })
  stage('세기 변화', { stems: true, bend: true, bendAll: true, k: true, press: true, steps: [2, 1, 0.5] })
  // 들어가는 길(기필): 붓을 대고 옆으로 살짝 옮긴 뒤 긋는 줄기. 제자리에서 조금씩 늘여서는 못 찾으므로(휨이 어깨를 흉내 내고 있다)
  // 「붓 가로의 0.3 · 0.6 · 0.9배만큼 옆으로 옮기고 곧게 내림」에서 다시 맞춰 보고 나아지면 받는다
  const LEAD = (typeof process !== 'undefined' && process.env?.LEAD) || '내림'
  const leadNames = LEAD === '0' ? undefined : LEAD === 'all' ? ['내림', '삐침', '꼭지', '가로줄기', '세로줄기', '기둥', '보', '곁줄기', '짧은기둥', '걸침', '덧줄기'] : LEAD.split(',')
  if (leadNames) {
    const st: Stage = { stems: true, bend: true, bendAll: true, k: true, press: true, lead: leadNames, steps: [12, 6, 3, 1.5] }
    ffits.forEach((fit, ci) => {
      fit.stems.forEach((s0, si) => {
        if (s0.closed || !leadNames.includes(s0.name)) return
        let bestScore = fit.score(), best = fit.stems.map(cloneStem)
        const start = best.map(cloneStem)
        for (const f of [0.3, 0.6, 0.9]) for (const sign of [1, -1]) {
          const horiz = Math.abs(Math.sin(s0.dir0)) > 0.5
          const t = start.map(cloneStem)
          t[si].lead = horiz ? [sign * f * tools.nib.w, 0] : [0, sign * f * tools.nib.h * 2]
          t[si].bend = [0, 0]; t[si].wig = [0, 0, 0]
          fit.set(t, fit.tools)
          descend(fit, st)
          if (fit.score() < bestScore * 0.995) { bestScore = fit.score(); best = fit.stems.map(cloneStem) }
        }
        fit.set(best, fit.tools)
      })
      results[ci].log.push(['들어가는 길', fit.iou()])
    })
  }
  stage('길 흔들림', { stems: true, bend: true, bendAll: true, k: true, press: true, wig: true, lead: leadNames, steps: [2, 1, 0.5] })
  // 도구 읽기 · 끌: 맞춘 줄기의 열린 끝에서 끝선 각도를 그림에서 직접 읽는다. 끌이면 그 날 각도로 줄기를 다시 긋고 자리를 한 번 더 고른다
  const blobAt = (x: number, y: number) => { const X = Math.round(x), Y = Math.round(y); return X < 0 || Y < 0 || X >= prep.ref.w || Y >= prep.ref.h ? 0 : labels[Y * prep.ref.w + X] }
  const blade = readBlades(ffits, blobAt)
  for (const n of blade.apart) say(n)
  if (blade.kind !== '끌' && blade.apart.length) stage('떨어진 획 다시 맞추기', { stems: true, bend: true, bendAll: true, k: true, press: true, wig: true, lead: leadNames, steps: [2, 1, 0.5] })
  say(`도구 종류 ${blade.kind} · 곧게 잘린 끝 ${blade.straight} / 열린 끝 ${blade.of}`)
  if (blade.kind === '끌') {
    ffits.forEach((_, i) => results[i].log.push(['끌 날', ffits[i].iou()]))
    stage('곡선으로 긋기', { stems: true, bend: true, bendAll: true, k: true, press: true, wig: true, turn: true, steps: [8, 4, 2, 1, 0.5] })
    // 그림의 획 따라가기: 사전의 획 나눔을 고집하지 않는다
    ffits.forEach((fit, i) => { const notes = followStrokes(fit); for (const n of notes) say(`${results[i].ch}: ${n}`); results[i].log.push(['그림의 획 따라가기', fit.iou()]) })
  }
  return { prep, cells: results, tools, blade, log: [] }
}

/**
 * 글자 고르기 점수 = 어긋난 칸 수. 겹침 · 노는 줄기 벌점을 넣어 보니 곁줄기 있는 글자(서 력 산)가 없는 글자(시 럭 신)에 졌다.
 */
export function pickScore(fit: CellFit): number {
  return fit.err
}

export function totalIou(cells: CellResult[]): number {
  let both = 0, uni = 0
  for (const c of cells) { const f = c.fit; for (let i = 0; i < f.cnt.length; i++) { const o = f.cnt[i] > 0, r = f.ref[i] > 0; if (o && r) both++; if (o || r) uni++ } }
  return uni ? both / uni : 0
}
