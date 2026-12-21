import type { Mask } from './image'
import type { RefStem } from './stems'

/**
 * 글줄 · 음절 칸 · 초중종 꼬리표 · 기준선 · 특성.
 * 음절 칸과 초중종은 「넣어 준 글자」가 있을 때만 제대로 붙는다(없으면 칸만 어림).
 * 초중종 가르기는 자리와 줄기 꼴로 하는 어림이다(홀자 기둥 · 보를 먼저 찾고, 거기 붙은 줄기는 홀자, 나머지는 위 · 아래로).
 */
export type JamoTag = 'CH' | 'JU' | 'JO' | '?'
export interface Syllable {
  line: number
  x0: number; y0: number; x1: number; y1: number
  char: string | null
  jamo: { cho: string; jung: string; jong: string } | null
  stems: number[]
}
export interface Guide { kind: 'top' | 'bottom' | 'pillar' | 'beam' | 'box'; x0: number; y0: number; x1: number; y1: number }
export interface Layout {
  lines: { y0: number; y1: number; x0: number; x1: number }[]
  syllables: Syllable[]
  tags: Map<number, JamoTag>
  names: Map<number, string>
  guides: Guide[]
  /** 글자 키(px): 글줄 잉크 높이의 가운데값 */
  em: number
}

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
const V_VERT = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅣ'
const V_HORZ = 'ㅗㅛㅜㅠㅡ'

export function decompose(ch: string): { cho: string; jung: string; jong: string } | null {
  const c = ch.charCodeAt(0) - 0xac00
  if (c < 0 || c > 11171) return null
  return { cho: CHO[Math.floor(c / 588)], jung: JUNG[Math.floor((c % 588) / 28)], jong: JONG[c % 28] }
}
export const vowelKind = (jung: string): 'vert' | 'horz' | 'mixed' => (V_VERT.includes(jung) ? 'vert' : V_HORZ.includes(jung) ? 'horz' : 'mixed')

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }

interface Info { s: RefStem; cx: number; cy: number; x0: number; x1: number; y0: number; y1: number; len: number; horiz: boolean; vert: boolean; w: number }
function infoOf(s: RefStem): Info {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, len = 0
  s.pts.forEach((p, i) => {
    const h = s.widths[i] / 2
    x0 = Math.min(x0, p[0] - h); x1 = Math.max(x1, p[0] + h); y0 = Math.min(y0, p[1] - h); y1 = Math.max(y1, p[1] + h)
    if (i) len += Math.hypot(p[0] - s.pts[i - 1][0], p[1] - s.pts[i - 1][1])
  })
  const a = s.pts[0], b = s.pts[s.pts.length - 1]
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1])
  const chord = Math.hypot(dx, dy)
  const straightish = !s.closed && chord > 0.9 * len
  return { s, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, x0, x1, y0, y1, len, horiz: straightish && dy < 0.27 * dx, vert: straightish && dx < 0.27 * dy, w: median(s.widths) }
}

export function layoutOf(ref: Mask, stems: RefStem[], text: string): Layout {
  const { w, h } = ref
  // 글줄: 잉크가 있는 가로 띠
  const rowInk = new Int32Array(h)
  for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) c += ref.d[y * w + x]; rowInk[y] = c }
  const bands: [number, number][] = []
  for (let y = 0; y < h; y++) if (rowInk[y]) { const s = y; while (y < h && rowInk[y]) y++; bands.push([s, y - 1]) }
  const tall = Math.max(1, ...bands.map(([a, b]) => b - a + 1))
  // 작은 띠(받침 아래 떨어진 점 등)는 가까운 큰 띠에 붙인다
  const big = bands.filter(([a, b]) => b - a + 1 >= 0.45 * tall)
  const lines = big.map(([a, b]) => ({ y0: a, y1: b, x0: w, x1: 0 }))
  for (const [a, b] of bands) {
    if (b - a + 1 >= 0.45 * tall) continue
    let best = -1, bd = Infinity
    lines.forEach((l, i) => { const d = Math.min(Math.abs(a - l.y1), Math.abs(b - l.y0)); if (d < bd) { bd = d; best = i } })
    if (best >= 0 && bd < 0.2 * tall) { lines[best].y0 = Math.min(lines[best].y0, a); lines[best].y1 = Math.max(lines[best].y1, b) }
  }
  const hangul = [...text].filter((c) => decompose(c))
  // 받침이 떨어져 띠가 둘로 갈린 글줄: 넣어 준 글자 수에 가장 잘 맞게 이웃 띠를 묶는다
  if (hangul.length && lines.length > 1 && lines.length <= 5) {
    const span = (a: number, b: number) => { let x0 = w, x1 = 0; for (let y = lines[a].y0; y <= lines[b].y1; y++) { if (!rowInk[y]) continue; for (let x = 0; x < w; x++) if (ref.d[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x } } return { y0: lines[a].y0, y1: lines[b].y1, x0, x1 } }
    let best: typeof lines | null = null, bs = Infinity
    for (let mask = 0; mask < 1 << (lines.length - 1); mask++) {
      const groups: typeof lines = []
      let a = 0
      for (let i = 0; i < lines.length; i++) if (i === lines.length - 1 || !(mask & (1 << i))) { groups.push(span(a, i)); a = i + 1 }
      const sum = groups.reduce((t, g) => t + Math.max(1, Math.round((g.x1 - g.x0 + 1) / (0.95 * (g.y1 - g.y0 + 1)))), 0)
      const score = Math.abs(sum - hangul.length) + 0.01 * (lines.length - groups.length)
      if (score < bs) { bs = score; best = groups }
    }
    if (best) lines.splice(0, lines.length, ...best)
  }
  const em = median(lines.map((l) => l.y1 - l.y0 + 1)) || h
  // 글줄마다 음절 수: 넣어 준 글자를 글줄 폭 ÷ 글줄 키 어림에 비례해 나눈다
  const cols = lines.map((l) => {
    const ink = new Int32Array(w)
    for (let x = 0; x < w; x++) { let c = 0; for (let y = l.y0; y <= l.y1; y++) c += ref.d[y * w + x]; ink[x] = c }
    let x0 = 0, x1 = w - 1
    while (x0 < w && !ink[x0]) x0++
    while (x1 > 0 && !ink[x1]) x1--
    l.x0 = x0; l.x1 = x1
    return ink
  })
  const guess = lines.map((l) => Math.max(1, Math.round((l.x1 - l.x0 + 1) / (0.95 * (l.y1 - l.y0 + 1)))))
  let counts = guess.slice()
  if (hangul.length) {
    // 같은 크기 글자라고 보고 글줄 폭에 비례해 나눈다
    const total = lines.reduce((a, l) => a + (l.x1 - l.x0 + 1), 0)
    counts = lines.map((l) => Math.max(1, Math.round(((l.x1 - l.x0 + 1) * hangul.length) / total)))
    let diff = hangul.length - counts.reduce((a, b) => a + b, 0)
    for (let i = counts.length - 1; diff !== 0 && i >= 0; i = i ? i - 1 : counts.length - 1) {
      if (diff > 0) { counts[i]++; diff-- } else if (counts[i] > 1) { counts[i]--; diff++ } else if (counts.every((c) => c <= 1)) break
    }
  }
  const syllables: Syllable[] = []
  let ci = 0
  lines.forEach((l, li) => {
    const ink = cols[li]
    const n = counts[li]
    const W = l.x1 - l.x0 + 1
    // 자를 자리 후보: 빈 세로 틈
    const cand: { x: number; g: number }[] = []
    for (let x = l.x0; x <= l.x1; x++) if (!ink[x]) { const s = x; while (x <= l.x1 && !ink[x]) x++; cand.push({ x: (s + x - 1) / 2, g: x - s }) }
    let cuts: number[] = []
    if (n > 1) {
      if (cand.length >= n - 1) {
        // 폭이 고르게 + 넓은 틈 먼저(동적 계획)
        const m = cand.length, ideal = W / n
        const cost = (a: number, b: number) => ((b - a - ideal) / ideal) ** 2
        const INF = 1e18
        const dp = Array.from({ length: n }, () => new Float64Array(m).fill(INF))
        const from = Array.from({ length: n }, () => new Int32Array(m).fill(-1))
        for (let j = 0; j < m; j++) dp[1][j] = cost(l.x0, cand[j].x) - 0.2 * Math.min(1, cand[j].g / (0.12 * ideal))
        for (let k = 2; k < n; k++) for (let j = k - 1; j < m; j++) for (let i = k - 2; i < j; i++) {
          const v = dp[k - 1][i] + cost(cand[i].x, cand[j].x) - 0.2 * Math.min(1, cand[j].g / (0.12 * ideal))
          if (v < dp[k][j]) { dp[k][j] = v; from[k][j] = i }
        }
        let bj = -1, bv = INF
        for (let j = n - 2; j < m; j++) { const v = dp[n - 1][j] + cost(cand[j].x, l.x1); if (v < bv) { bv = v; bj = j } }
        for (let k = n - 1; k >= 1 && bj >= 0; k--) { cuts.unshift(cand[bj].x); bj = from[k][bj] }
      } else {
        for (let k = 1; k < n; k++) {
          const c = l.x0 + (W * k) / n
          let bx = c, bv = Infinity
          for (let x = Math.round(c - 0.15 * W / n); x <= c + 0.15 * W / n; x++) if (x > l.x0 && x < l.x1 && ink[x] < bv) { bv = ink[x]; bx = x }
          cuts.push(bx)
        }
      }
    }
    const edges = [l.x0 - 0.5, ...cuts, l.x1 + 0.5]
    for (let k = 0; k < n; k++) {
      const a = Math.ceil(edges[k]), b = Math.floor(edges[k + 1])
      let x0 = b, x1 = a, y0 = l.y1, y1 = l.y0
      for (let y = l.y0; y <= l.y1; y++) for (let x = a; x <= b; x++) if (ref.d[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      const char = hangul.length ? hangul[ci] ?? null : null
      ci++
      syllables.push({ line: li, x0, y0, x1, y1, char, jamo: char ? decompose(char) : null, stems: [] })
    }
  })
  // 줄기 → 음절
  const infos = stems.map(infoOf)
  for (const f of infos) {
    let best = -1, bd = Infinity
    syllables.forEach((sy, i) => {
      const l = lines[sy.line]
      if (f.cy < l.y0 - 2 || f.cy > l.y1 + 2) return
      const d = f.cx < sy.x0 ? sy.x0 - f.cx : f.cx > sy.x1 ? f.cx - sy.x1 : 0
      if (d < bd) { bd = d; best = i }
    })
    if (best >= 0) syllables[best].stems.push(f.s.id)
  }
  const tags = new Map<number, JamoTag>()
  const names = new Map<number, string>()
  const guides: Guide[] = []
  const byId = new Map(infos.map((f) => [f.s.id, f]))
  for (const l of lines) {
    guides.push({ kind: 'top', x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y0 }, { kind: 'bottom', x0: l.x0, y0: l.y1 + 1, x1: l.x1, y1: l.y1 + 1 })
  }
  for (const sy of syllables) {
    guides.push({ kind: 'box', x0: sy.x0, y0: sy.y0, x1: sy.x1 + 1, y1: sy.y1 + 1 })
    const fs = sy.stems.map((id) => byId.get(id)!).filter(Boolean)
    const W = sy.x1 - sy.x0 + 1, H = sy.y1 - sy.y0 + 1
    for (const f of fs) {
      tags.set(f.s.id, '?')
      names.set(f.s.id, f.s.closed ? '둥근줄기' : f.horiz ? '가로줄기' : f.vert ? '세로줄기' : f.s.straight ? ((f.s.pts[f.s.pts.length - 1][0] - f.s.pts[0][0]) * (f.s.pts[f.s.pts.length - 1][1] - f.s.pts[0][1]) < 0 ? '삐침' : '내림') : '둥근줄기')
    }
    if (!sy.jamo) continue
    const kind = vowelKind(sy.jamo.jung)
    const hasJong = !!sy.jamo.jong
    const ju = new Set<number>()
    let pillar: Info | undefined, beam: Info | undefined
    if (kind !== 'horz') {
      // 기둥: 오른쪽 절반에 있는 가장 긴 세로줄기
      pillar = fs.filter((f) => f.vert && f.cx > sy.x0 + 0.45 * W && f.len > (hasJong ? 0.3 : 0.5) * H).sort((a, b) => b.len - a.len)[0]
      // ㅐ ㅔ ㅒ ㅖ: 기둥 둘
      if (pillar) {
        ju.add(pillar.s.id); names.set(pillar.s.id, '기둥')
        guides.push({ kind: 'pillar', x0: pillar.cx, y0: sy.y0, x1: pillar.cx, y1: sy.y1 })
        if ('ㅐㅔㅒㅖㅙㅞ'.includes(sy.jamo.jung)) {
          const second = fs.filter((f) => f !== pillar && f.vert && f.len > 0.6 * pillar!.len && f.cx > sy.x0 + 0.35 * W && Math.abs(f.cy - pillar!.cy) < 0.25 * H).sort((a, b) => b.cx - a.cx)[0]
          if (second) { ju.add(second.s.id); names.set(second.s.id, '기둥') }
        }
      }
    }
    if (kind !== 'vert') {
      // 보: 폭을 거의 다 가로지르는 가로줄기. 받침이 없으면 아래쪽, 있으면 가운데 것
      const lo = hasJong ? 0.25 : 0.4, hi = hasJong ? 0.78 : 1.01
      beam = fs.filter((f) => f.horiz && f.len > (kind === 'mixed' ? 0.4 : 0.55) * W && (f.cy - sy.y0) / H > lo && (f.cy - sy.y0) / H < hi)
        .sort((a, b) => b.len - a.len)[0]
      if (beam) {
        ju.add(beam.s.id); names.set(beam.s.id, '보')
        guides.push({ kind: 'beam', x0: sy.x0, y0: beam.cy, x1: sy.x1, y1: beam.cy })
      }
    }
    // 기둥 · 보에 붙은 짧은 줄기 = 곁줄기 · 짧은기둥
    for (const f of fs) {
      if (ju.has(f.s.id) || f.s.closed) continue
      const to = f.s.ends.filter((e) => e.kind !== 'free').map((e) => e.to)
      const onPillar = pillar && to.includes(pillar.s.id) && f.horiz && f.len < 0.45 * W
      const onBeam = beam && to.includes(beam.s.id) && f.vert && f.len < 0.45 * H
      // 섞임 홀자: 보가 기둥에 붙는다. ㅐ의 걸침: 두 기둥 사이
      if (onPillar) { ju.add(f.s.id); names.set(f.s.id, '곁줄기') }
      else if (onBeam && !(kind === 'horz' && 'ㅡ'.includes(sy.jamo.jung))) { ju.add(f.s.id); names.set(f.s.id, '짧은기둥') }
    }
    // 나머지: 위(첫닿자) · 아래(받침)
    let split = sy.y1 + 1
    if (hasJong) {
      if (kind === 'vert' && pillar) split = pillar.y1 - 0.02 * H
      else if (beam) {
        const below = fs.filter((f) => ju.has(f.s.id)).reduce((m, f) => Math.max(m, f.y1), beam.y1)
        split = kind === 'mixed' && pillar ? Math.max(below, pillar.y1) - 0.02 * H : below - 0.02 * H
      } else split = sy.y0 + 0.6 * H
    }
    for (const f of fs) {
      if (ju.has(f.s.id)) { tags.set(f.s.id, 'JU'); continue }
      tags.set(f.s.id, hasJong && f.cy > split ? 'JO' : 'CH')
    }
  }
  return { lines, syllables, tags, names, guides, em }
}

export interface Traits {
  em: number
  /** 세로 · 가로줄기 두께(글자 키 = 1000) */
  vert: number
  horz: number
  contrast: number
  /** 본문 고딕 평균 굵기 눈금 어림(100~900) */
  weight: number
  stems: number
  straight: number
  curved: number
  rings: number
  corners: number
  ends: number
  roundEnds: number
  slantEnds: number
  slantAngle: number
  /** 글자 폭 ÷ 키(음절 칸 가운데값) */
  widthRatio: number
}

/** 본문 고딕 평균 글자(줄기 시험판 뼈대)의 기둥 두께(u, 글자 키 약 900u). 굵기 눈금 어림에 쓴다 */
const PILLAR_U: [number, number][] = [[100, 32], [200, 46], [300, 59], [400, 79], [500, 94], [600, 109], [700, 124], [800, 139], [900, 160]]

export function traitsOf(stems: RefStem[], lay: Layout): Traits {
  const infos = stems.map(infoOf)
  const wAvg = (fs: Info[]) => { let s = 0, n = 0; for (const f of fs) { s += f.w * f.len; n += f.len } return n ? s / n : 0 }
  const em = lay.em
  let v = wAvg(infos.filter((f) => f.vert)), hz = wAvg(infos.filter((f) => f.horiz))
  if (!v) v = wAvg(infos)
  if (!hz) hz = v
  const vu = (v / em) * 900
  let weight = 100
  if (vu <= PILLAR_U[0][1]) weight = 100
  else if (vu >= PILLAR_U[8][1]) weight = 900
  else for (let i = 0; i < 8; i++) if (vu >= PILLAR_U[i][1] && vu <= PILLAR_U[i + 1][1]) weight = PILLAR_U[i][0] + (100 * (vu - PILLAR_U[i][1])) / (PILLAR_U[i + 1][1] - PILLAR_U[i][1])
  let ends = 0, roundEnds = 0, slantEnds = 0, slantSum = 0, corners = 0
  for (const s of stems) {
    if (s.closed) continue
    s.ends.forEach((e, k) => {
      if (e.kind === 'corner') corners += 0.5
      if (e.kind !== 'free') return
      ends++
      const hw = s.widths[k === 0 ? 0 : s.widths.length - 1] / 2
      if (e.round > 0.6 * hw) roundEnds++
      const ang = (Math.atan2(Math.abs(e.dL - e.dR), 2 * hw) * 180) / Math.PI
      if (ang > 8 && e.round <= 0.6 * hw) { slantEnds++; slantSum += ang }
    })
  }
  const ratios = lay.syllables.map((s) => (s.x1 - s.x0 + 1) / em)
  return {
    em, vert: (v / em) * 1000, horz: (hz / em) * 1000, contrast: v ? hz / v : 1, weight: Math.round(weight / 10) * 10,
    stems: stems.length, straight: stems.filter((s) => s.straight).length, curved: stems.filter((s) => !s.straight && !s.closed).length, rings: stems.filter((s) => s.closed).length,
    corners: Math.round(corners), ends, roundEnds, slantEnds, slantAngle: slantEnds ? slantSum / slantEnds : 0, widthRatio: median(ratios),
  }
}
