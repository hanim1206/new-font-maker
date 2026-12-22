/**
 * 사전 먼저 분석기 · 줄기 모형.
 * 글자를 알면 줄기 사전(평균 글자 줄기: 이름 · 필순 · 이음 · 닿음)이 줄기 수와 관계를 정해 준다.
 * 그림에서 찾는 것은 줄기마다 「자리」뿐이다: 머리 · 맺음 · 휨(열린 줄기), 가운데 · 반지름 · 네모남(고리).
 * 두께는 줄기가 아니라 붓(nib.ts)이 정한다. 줄기에는 붓 크기 배수 k 하나만 둔다.
 */
import type { Pt, Stamp } from './nib'

/** 사전 줄기(평균 글자 한 줄기, 좌표는 em 0–1) */
export interface DictStem {
  n: number
  name: string
  tag: string
  closed: boolean
  points: Pt[]
  /** 두께(em). 고리는 평균 */
  thickness: number
  rel: { head: number | null; tail: number | null }
}

export interface FitStem {
  n: number
  name: string
  tag: string
  closed: boolean
  /** 열린 줄기: 머리 · 맺음 · 휨(현 가운데에서 곡선 가운데까지 벗어난 양) */
  a: Pt
  b: Pt
  bend: Pt
  /** 고리: 가운데 · 반지름 둘 · 네모남(2 = 타원, 클수록 네모) */
  c: Pt
  rx: number
  ry: number
  sq: number
  /** 붓 크기 배수 */
  k: number
  /** 끝 눌림(끝에서 붓이 커지는 몫). 머리 · 맺음 */
  flare: [number, number]
  /** 붓 누르는 세기: 머리에서 맺음까지 고른 간격 다섯 마디(사이는 고르게 바뀜). 1 = 그대로 */
  press: number[]
  /** 중심선 잔휨: 길이 1/4 · 2/4 · 3/4 자리에서 옆으로 벗어난 양(붓이 지나간 길의 흔들림) */
  wig: number[]
  /**
   * 들어가는 길(기필): 붓을 머리 a에 대고, lead만큼 옮긴 뒤에 맺음 쪽으로 긋는다.
   * 납작붓 ㅅ 내림 = 찍고 → 오른쪽으로 살짝 → 내림(하니무스 12-22). [0, 0] = 바로 긋기
   */
  lead: Pt
  /** 고리: 한 바퀴를 여덟으로 나눈 마디마다 붓 누르는 세기(오른쪽에서 시작해 아래로 돈다). 1 = 그대로 */
  ring: number[]
  /** 고리: 비낀 자리(모서리)에서 붓을 덜 누르는 몫 */
  soft: number
  /** 사전 자리(자소 묶음을 옮기면 같이 옮겨짐)와 거기서 벗어나도 되는 거리. 줄기가 남의 자리를 차지하지 않게 */
  home: Pt
  roam: number
  rel: { head: number | null; tail: number | null }
  /** 끌 날 각도(라디안, 그림 좌표): 머리 · 맺음. 그림의 끝선에서 읽는다. 한쪽만 읽혔으면 획 방향에 견준 각도를 그대로 쓴다. 없으면 붓(둥근 네모)으로 긋는다 */
  blade?: [number | null, number | null]
  /** 끌: 날 가운데가 멈춘 자리까지 머리 · 맺음을 획 방향으로 더 내민 길이(사전 줄기 끝에서) */
  bladeExt?: [number, number]
  /** 그림의 획을 따라 사전과 다르게 그은 획: 무엇이 다른지(예: 「사전 두 획 → 한 획」). 그 서체만의 획 버릇 */
  own?: string
  /** 끌 돌리기: 머리 · 허리 · 맺음에서 날을 더 돌린 각도(라디안). 날 길이는 그대로 두고 굵기를 날 각도로 만든다(하니무스 12-22) */
  turn?: [number, number, number]
  /** 끌 날 길이(고정). 있으면 획 굵기 = 날 길이 × sin(날과 획 방향 사이 각도) */
  bladeLen?: number
  /** 곡선으로 긋기: 사전의 방향 · 길이 · 곧음 · 자리에 묶지 않고 그림을 따라간다(개성 서체, 하니무스 12-22) */
  free?: boolean
  /** 사전에서 곧은 줄기였나(휨을 늦게 푼다) */
  straight: boolean
  /** 사전 방향(머리 → 맺음 각도). 맞추는 동안 이 방향에서 크게 못 벗어난다 */
  dir0: number
  /** 사전 길이(칸에 놓은 뒤, 자소 묶음을 늘이면 같이 바뀜). 0 = 안 봄 */
  len0: number
  /** 자소 묶음을 늘인 몫(가로 · 세로). 사전 꼴에서 너무 멀어지지 않게 0.33~2.5배 안 */
  g: [number, number]
  /** 사전 자리에서 못 찾아 남은 잉크에서 다시 찾은 줄기(다른 꼴) */
  reseeded?: boolean
  /** 잠깐 빼 둔 줄기(다른 줄기를 먼저 맞춘 뒤 남은 잉크에서 찾는다) */
  parked?: boolean
}

/** 사전이 정한 꼴을 지키나: 방향은 사전에서 곧은 줄기 20도 · 휜 줄기 35도 안, 휨은 길이의 6% · 40% 안 */
export function valid(s: FitStem): boolean {
  if (s.g[0] < 0.33 || s.g[0] > 2.5 || s.g[1] < 0.33 || s.g[1] > 2.5) return false
  if (s.free && !s.closed) return Math.hypot(s.bend[0], s.bend[1]) <= 0.6 * Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) + 0.5
  if (s.roam > 0) { const m = stemMid(s); if (Math.hypot(m[0] - s.home[0], m[1] - s.home[1]) > s.roam) return false }
  if (s.closed) return s.rx > 2 && s.ry > 2
  const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1]
  const L = Math.hypot(dx, dy)
  if (L < 1e-6) return true // 아주 짧은 줄기(꼭지)는 방향을 안 본다
  let d = Math.abs(Math.atan2(dy, dx) - s.dir0)
  if (d > Math.PI) d = 2 * Math.PI - d
  if (L > 6 && d > (s.straight ? 20 : 35) * Math.PI / 180) return false
  // 길이: 사전 길이의 0.45~2.2배(짧은 줄기는 여유를 더 준다)
  if (s.len0 > 0 && (L < 0.45 * s.len0 - 4 || L > 2.2 * s.len0 + 12)) return false
  return Math.hypot(s.bend[0], s.bend[1]) <= (s.straight ? 0.06 : 0.4) * L + 0.5
}

export const stemMid = (s: FitStem): Pt => (s.closed ? s.c : [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2])

export const cloneStem = (s: FitStem): FitStem => ({ ...s, a: [s.a[0], s.a[1]], b: [s.b[0], s.b[1]], bend: [s.bend[0], s.bend[1]], lead: [s.lead[0], s.lead[1]], ring: s.ring.slice(), c: [s.c[0], s.c[1]], flare: [s.flare[0], s.flare[1]], press: s.press.slice(), wig: s.wig.slice(), home: [s.home[0], s.home[1]], g: [s.g[0], s.g[1]], rel: { ...s.rel } })

/** 사전 줄기 → 맞출 줄기. map = em 좌표를 그림 좌표로 옮기는 함수 */
export function fitStemOf(d: DictStem, map: (p: Pt) => Pt): FitStem {
  const P = d.points.map(map)
  const base: FitStem = { n: d.n, name: d.name, tag: d.tag, closed: d.closed, a: [0, 0], b: [0, 0], bend: [0, 0], c: [0, 0], rx: 0, ry: 0, sq: 2.6, k: 1, flare: [0, 0], press: [1, 1, 1, 1, 1], wig: [0, 0, 0], lead: [0, 0], ring: [1, 1, 1, 1, 1, 1, 1, 1], soft: 0, home: [0, 0], roam: 0, rel: { ...d.rel }, straight: true, dir0: 0, len0: 0, g: [1, 1] }
  if (d.closed) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const [x, y] of P) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    return { ...base, c: [(x0 + x1) / 2, (y0 + y1) / 2], home: [(x0 + x1) / 2, (y0 + y1) / 2], rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 }
  }
  const a = P[0], b = P[P.length - 1]
  // 곡선 가운데(길이 절반 자리)
  const arc = [0]
  for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const half = arc[arc.length - 1] / 2
  let j = 0
  while (j < P.length - 2 && arc[j + 1] < half) j++
  const f = arc[j + 1] > arc[j] ? (half - arc[j]) / (arc[j + 1] - arc[j]) : 0
  const m: Pt = [P[j][0] + (P[j + 1][0] - P[j][0]) * f, P[j][1] + (P[j + 1][1] - P[j][1]) * f]
  const bend: Pt = [m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2]
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const straight = Math.hypot(bend[0], bend[1]) < 0.03 * L
  return { ...base, a: [a[0], a[1]], b: [b[0], b[1]], bend: straight ? [0, 0] : bend, straight, dir0: Math.atan2(b[1] - a[1], b[0] - a[0]), len0: L, home: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
}

const CURVE_N = 12
const RING_N = 40

/** 중심선 표본(열린 줄기: 2차 곡선, 고리: 네모난 타원) */
export function centerline(s: FitStem): Pt[] {
  if (s.closed) {
    const out: Pt[] = []
    const e = 2 / s.sq
    for (let i = 0; i < RING_N; i++) {
      const t = (i / RING_N) * 2 * Math.PI
      const co = Math.cos(t), si = Math.sin(t)
      out.push([s.c[0] + s.rx * Math.sign(co) * Math.abs(co) ** e, s.c[1] + s.ry * Math.sign(si) * Math.abs(si) ** e])
    }
    return out
  }
  const led = s.lead[0] !== 0 || s.lead[1] !== 0
  // 들어가는 길이 있으면 곡선은 옮긴 자리(a + lead)에서 시작한다
  const a: Pt = led ? [s.a[0] + s.lead[0], s.a[1] + s.lead[1]] : s.a
  const wiggly = s.wig.some((v) => v !== 0)
  if (!s.bend[0] && !s.bend[1] && !wiggly) return led ? [s.a, a, s.b] : [s.a, s.b]
  const cx = (a[0] + s.b[0]) / 2 + 2 * s.bend[0], cy = (a[1] + s.b[1]) / 2 + 2 * s.bend[1]
  const out: Pt[] = []
  for (let i = 0; i <= CURVE_N; i++) {
    const t = i / CURVE_N, u = 1 - t
    out.push([u * u * a[0] + 2 * u * t * cx + t * t * s.b[0], u * u * a[1] + 2 * u * t * cy + t * t * s.b[1]])
  }
  if (wiggly) {
    const dx = s.b[0] - a[0], dy = s.b[1] - a[1], L = Math.hypot(dx, dy) || 1
    const nx = -dy / L, ny = dx / L
    const w = [0, s.wig[0], s.wig[1], s.wig[2], 0]
    for (let i = 0; i <= CURVE_N; i++) {
      // 마디 사이는 부드럽게(코사인) 잇는다
      const u = (i / CURVE_N) * 4, k = Math.min(3, Math.floor(u)), f = (1 - Math.cos((u - k) * Math.PI)) / 2
      const o = w[k] + (w[k + 1] - w[k]) * f
      out[i] = [out[i][0] + nx * o, out[i][1] + ny * o]
    }
  }
  if (led) out.unshift(s.a)
  return out
}

function closestOn(line: Pt[], p: Pt, closed: boolean): { q: Pt; angle: number } {
  let best: Pt = line[0], bd = Infinity, angle = 0
  const n = line.length
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = line[i], b = line[(i + 1) % n]
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const L2 = ex * ex + ey * ey || 1e-9
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2))
    const q: Pt = [a[0] + ex * t, a[1] + ey * t]
    const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2
    if (d < bd) { bd = d; best = q; angle = Math.atan2(ey, ex) }
  }
  return { q: best, angle }
}

/**
 * 사전의 이음 · 닿음을 지킨다(제자리에서 고침).
 * - 모서리 이음(두 끝이 서로를 가리킴): 먼저 쓰는 줄기 끝이 임자, 나중 줄기 끝이 그 점으로 온다.
 * - 닿음(끝이 상대 몸을 가리킴): 그 끝을 상대 중심선 위 가장 가까운 점으로 옮긴다.
 */
export function resolve(stems: FitStem[], thick?: (s: FitStem, angle: number) => number): void {
  const byN = new Map(stems.map((s) => [s.n, s]))
  for (let pass = 0; pass < 2; pass++) for (const s of stems) {
    if (s.closed) continue
    for (const end of ['head', 'tail'] as const) {
      const tn = s.rel[end]
      if (tn === null) continue
      const t = byN.get(tn)
      if (!t) continue
      const p = end === 'head' ? s.a : s.b
      let q: Pt
      const mutual = !t.closed && (t.rel.head === s.n ? 'head' : t.rel.tail === s.n ? 'tail' : null)
      if (mutual) {
        if (s.n < t.n) continue // 임자
        q = mutual === 'head' ? t.a : t.b
      } else {
        const hit = closestOn(centerline(t), p, t.closed)
        q = hit.q
        // 닿음: 곧은 줄기 끝은 상대 중심선 위. 삐침 · 내림 같은 휜 줄기 끝은 상대 몸 안(반 두께의 SLACK 몫 안)이면 된다
        const slack = thick && !s.straight ? SLACK * 0.5 * thick(t, hit.angle) : 0
        const d = Math.hypot(p[0] - q[0], p[1] - q[1])
        if (d <= slack) continue
        if (slack > 0) q = [q[0] + ((p[0] - q[0]) * slack) / d, q[1] + ((p[1] - q[1]) * slack) / d]
      }
      p[0] = q[0]; p[1] = q[1]
    }
  }
}

/** 닿는 끝이 상대 중심선에서 벗어나도 되는 몫(반 두께의 배수) */
const SLACK = 0.8

export interface Dynamics {
  /** 열린 끝 눌림: 끝에서 붓이 (1 + flare)배 */
  flare: number
  /** 눌림이 풀리는 거리(줄기 길이 절반의 몫, 1 = 허리까지) */
  flareLen: number
  /** 붙은 끝(이음 · 닿음) 눌림 */
  flareJoin: number
}

/** 붓 자리 줄: 중심선 표본에 누르는 세기 · 끝 눌림 배수를 얹는다. 눌림이 풀리는 거리 = flareLen × 그 줄기 두께 */
export function stampsOf(s: FitStem, dyn: Dynamics, nibW: number, nibH: number): Stamp[] {
  const st = stampsRaw(s, dyn).map((q) => ({ ...q }))
  // 고리 · 끌: 납작한 날(길이 = 붓 가로, 두께 = 붓 세로, 모서리 각짐)을 읽은 각도로 눕혀 한 바퀴 돈다
  if (s.closed && s.blade && s.blade[0] !== null) return st.map((q) => ({ ...q, blade: [s.blade![0] as number, nibW, nibH] as [number, number, number] }))
  if (s.closed || !s.blade || (s.blade[0] === null && s.blade[1] === null) || st.length < 2) return st
  if (s.bladeExt) {
    const m = st.length
    const ex = (i: number, j: number, d: number) => { const l = Math.hypot(st[i].x - st[j].x, st[i].y - st[j].y) || 1; st[i] = { ...st[i], x: st[i].x + ((st[i].x - st[j].x) / l) * d, y: st[i].y + ((st[i].y - st[j].y) / l) * d } }
    if (s.bladeExt[0] && !(s.lead[0] !== 0 || s.lead[1] !== 0)) ex(0, 1, s.bladeExt[0])
    if (s.bladeExt[1]) ex(m - 1, m - 2, s.bladeExt[1])
  }
  // 끌: 날 각도는 획 방향에 견준 각도로 머리에서 맺음까지 잇는다. 날 길이 = 그 자리 획 두께 / sin(견준 각도)
  const n = st.length
  // 획 방향: 들어가는 길(찍고 옆으로 옮기는 첫 토막)은 획이 아니므로 그 토막에서는 다음 토막의 방향을 쓴다
  const led = (s.lead[0] !== 0 || s.lead[1] !== 0) && n > 2
  const dir = (i: number) => { const lo = led ? 1 : 0; const a = st[Math.max(lo, Math.min(n - 2, i - 1))], b = st[Math.max(lo + 1, Math.min(n - 1, i + 1))]; return Math.atan2(b.y - a.y, b.x - a.x) }
  const wrap = (d: number) => { d %= Math.PI; if (d > Math.PI / 2) d -= Math.PI; if (d <= -Math.PI / 2) d += Math.PI; return d }
  const r0 = s.blade[0] !== null ? wrap(s.blade[0] - dir(0)) : null, r1 = s.blade[1] !== null ? wrap(s.blade[1] - dir(n - 1)) : null
  const arc = [0]
  for (let i = 1; i < n; i++) arc.push(arc[i - 1] + Math.hypot(st[i].x - st[i - 1].x, st[i].y - st[i - 1].y))
  const L = arc[n - 1] || 1
  return st.map((q, i) => {
    const d = dir(i)
    const W = Math.abs(nibW * Math.sin(d)) + Math.abs(nibH * Math.cos(d))
    let r: number
    // 두 끝의 날 각도가 같으면(한쪽만 읽힘) 펜 각도를 그대로 둔 채 긋는다
    const f = arc[i] / L, tn = s.turn ? (f < 0.5 ? s.turn[0] + (s.turn[1] - s.turn[0]) * f * 2 : s.turn[1] + (s.turn[2] - s.turn[1]) * (f - 0.5) * 2) : 0
    const len = (rr: number) => s.bladeLen ?? W / Math.max(0.35, Math.abs(Math.sin(rr)))
    if (s.blade![0] !== null && s.blade![0] === s.blade![1]) { const rr = wrap((s.blade![0] as number) + tn - d); return { ...q, blade: [d + rr, len(rr)] as [number, number] } }
    if (r0 !== null && r1 !== null) { let dd = r1 - r0; if (dd > Math.PI / 2) dd -= Math.PI; if (dd < -Math.PI / 2) dd += Math.PI; r = r0 + dd * (arc[i] / L) } else r = (r0 ?? r1) as number
    return { ...q, blade: [d + r + tn, len(r + tn)] as [number, number] }
  })
}

function stampsRaw(s: FitStem, dyn: Dynamics): Stamp[] {
  const line = centerline(s)
  if (s.closed) {
    const R = s.ring.length
    return line.map(([x, y], i) => {
      const u = (i / line.length) * R, j = Math.floor(u) % R, f = (1 - Math.cos((u - Math.floor(u)) * Math.PI)) / 2
      return { x, y, m: (1 - s.soft * Math.sin((2 * i / line.length) * 2 * Math.PI) ** 2) * (s.ring[j] + (s.ring[(j + 1) % R] - s.ring[j]) * f) }
    })
  }
  const arc = [0]
  for (let i = 1; i < line.length; i++) arc.push(arc[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
  const L = arc[arc.length - 1]
  const fh = (s.rel.head === null ? dyn.flare : dyn.flareJoin) + s.flare[0]
  const ft = (s.rel.tail === null ? dyn.flare : dyn.flareJoin) + s.flare[1]
  const d = Math.min(1, dyn.flareLen) * L / 2
  const flat = s.press.every((v) => v === s.press[0])
  const press = (v: number) => {
    if (flat || L <= 0) return s.press[0]
    const u = Math.max(0, Math.min(1, v / L)) * (s.press.length - 1), i = Math.min(s.press.length - 2, Math.floor(u))
    return s.press[i] + (s.press[i + 1] - s.press[i]) * (u - i)
  }
  if (((!fh && !ft) || d <= 0) && flat) return line.map(([x, y], i) => ({ x, y, m: press(arc[i]) }))
  // 눌림 구간에 표본을 더 놓는다
  const cuts = new Set<number>(arc)
  if (d > 0 && (fh || ft)) for (const f of [0.2, 0.4, 0.6, 0.8, 1]) { cuts.add(d * f); cuts.add(L - d * f) }
  if (!flat) for (let i = 1; i < s.press.length - 1; i++) cuts.add((L * i) / (s.press.length - 1))
  const ds = [...cuts].filter((v) => v >= 0 && v <= L).sort((p, q) => p - q)
  const out: Stamp[] = []
  let j = 0
  for (const v of ds) {
    while (j < line.length - 2 && arc[j + 1] < v) j++
    const f = arc[j + 1] > arc[j] ? (v - arc[j]) / (arc[j + 1] - arc[j]) : 0
    const x = line[j][0] + (line[j + 1][0] - line[j][0]) * f, y = line[j][1] + (line[j + 1][1] - line[j][1]) * f
    const uh = d > 0 ? Math.max(0, 1 - v / d) : 0, ut = d > 0 ? Math.max(0, 1 - (L - v) / d) : 0
    out.push({ x, y, m: press(v) * (1 + fh * uh * uh + ft * ut * ut) })
  }
  return out
}
