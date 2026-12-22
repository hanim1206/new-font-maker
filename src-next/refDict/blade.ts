/**
 * 도구 읽기 · 끌: 열린 끝의 끝선을 그림에서 직접 잰다.
 * 끝선이 곧으면 그 각도가 그 끝의 날 각도다. 열린 끝의 절반 넘게가 곧게 잘려 있으면 이 그림의 도구는 끌(곧은 날 · 각진 모서리),
 * 아니면 둥근 붓(모서리 굴림 r). 끌이면 줄기를 날로 긋고, 줄기 끝(뼈대 끝)은 날 가운데가 멈춘 자리로 옮긴다.
 */
import { CellFit, nibFor, descend } from './fit'
import { centerline, cloneStem, valid } from './model'
import type { FitStem } from './model'

export interface EndRead { cell: number; stem: number; end: 0 | 1; name: string; /** 끝선이 곧은가 */ straight: boolean; /** 날 각도(라디안, 그림 좌표) */ ang: number; /** 가로에서 잰 각도(°, 0~180, 위로 도는 쪽이 +) */ deg: number; /** 끝점을 획 방향으로 옮길 거리 */ shift: number; at: [number, number]; /** 두 귀에서 잰 「끝선보다 짧은 길이」(칸). 각진 귀 = 0 */ short: number[]; /** 사전은 다른 줄기에 붙여 놓았지만 그림에서 제 끝선이 읽힌 끝 */ joined?: boolean }

function readEnd(fit: CellFit, s: FitStem, e: 0 | 1, joined = false, blobAt?: (x: number, y: number) => number): Omit<EndRead, 'cell' | 'stem' | 'end' | 'name'> | null {
  const ln = centerline(s), n = ln.length
  if (n < 2) return null
  const i = e === 0 ? 0 : n - 1, p = ln[i]
  const nb = nibFor(fit.tools, s.name)
  let j = i
  while (j !== (e === 0 ? n - 1 : 0) && Math.hypot(ln[j][0] - p[0], ln[j][1] - p[1]) < 6) j += e === 0 ? 1 : -1
  const dx = p[0] - ln[j][0], dy = p[1] - ln[j][1], l = Math.hypot(dx, dy)
  if (l < 1e-6) return null
  const u: [number, number] = [dx / l, dy / l], v: [number, number] = [-u[1], u[0]]
  const dir = Math.atan2(u[1], u[0])
  const hw = ((Math.abs(nb.w * Math.sin(dir)) + Math.abs(nb.h * Math.cos(dir))) * s.k) / 2
  if (hw < 3) return null
  const g = fit.grid
  // 제 덩어리 안의 잉크만 본다(가는 틈으로 떨어진 옆 획을 제 잉크로 읽지 않게)
  const mp = ln[n >> 1], my = blobAt ? blobAt(n === 2 ? (ln[0][0] + ln[1][0]) / 2 : mp[0], n === 2 ? (ln[0][1] + ln[1][1]) / 2 : mp[1]) : 0
  const ink = (x: number, y: number) => { const ix = Math.floor((x - g.x0) * g.scale), iy = Math.floor((y - g.y0) * g.scale); return ix >= 0 && iy >= 0 && ix < g.w && iy < g.h && fit.ref[iy * g.w + ix] > 0 && (!my || blobAt!(x, y) === my) }
  const ys: number[] = [], ts: number[] = []
  const back = Math.min(1.5 * hw, 0.45 * Math.hypot(ln[n - 1][0] - ln[0][0], ln[n - 1][1] - ln[0][1]))
  for (let f = -0.7; f <= 0.7001; f += 0.1) {
    const sx = p[0] - u[0] * back + v[0] * f * hw, sy = p[1] - u[1] * back + v[1] * f * hw
    if (!ink(sx, sy)) continue
    let t = 0
    const max = back + 2.5 * hw
    while (t < max && ink(sx + u[0] * t, sy + u[1] * t)) t += 0.5
    if (t >= max) continue
    ys.push(f * hw); ts.push(t - back)
  }
  const m = ys.length
  // 붙은 끝은 한쪽이 상대 줄기 잉크에 묻혀 있어 보이는 쪽만으로 잰다
  if (m < (joined ? 5 : 9)) return null
  let sx = 0, sy = 0, sxx = 0, sxy = 0
  for (let q = 0; q < m; q++) { sx += ys[q]; sy += ts[q]; sxx += ys[q] * ys[q]; sxy += ys[q] * ts[q] }
  const b = (m * sxy - sx * sy) / (m * sxx - sx * sx), a0 = (sy - b * sx) / m
  let res = 0
  for (let q = 0; q < m; q++) res += Math.abs(ts[q] - a0 - b * ys[q])
  res /= m
  const d: [number, number] = [v[0] + b * u[0], v[1] + b * u[1]]
  const ang = Math.atan2(d[1], d[0])
  const deg = (((Math.atan2(-d[1], d[0]) * 180) / Math.PI) % 180 + 180) % 180
  // 모서리 굴림: 끝선과 옆선이 만나는 귀에서 3칸 안쪽이 끝선보다 얼마나 짧은가(각진 귀 = 0, 둥근 귀 = 반지름에 따라 커짐)
  const short: number[] = []
  for (const sg of [1, -1]) {
    const y0 = sg * 0.7 * hw, tp = a0 + b * y0 - Math.max(5, 0.25 * hw)
    const bx = p[0] + u[0] * tp, by = p[1] + u[1] * tp
    if (!ink(bx + v[0] * y0, by + v[1] * y0)) continue
    let ye = y0
    while (Math.abs(ye) < 2.5 * hw && ink(bx + v[0] * ye, by + v[1] * ye)) ye += sg * 0.5
    if (Math.abs(ye) >= 2.5 * hw) continue
    const y = ye - sg * 3.5
    let t = 0
    while (t < 2 * hw && ink(bx + v[0] * y + u[0] * t, by + v[1] * y + u[1] * t)) t += 0.5
    short.push(Math.max(0, a0 + b * y - (tp + t)))
  }
  return { straight: res < 0.05 * hw + 0.8 && Math.abs(b) < 2.2, ang, deg, shift: a0, at: [p[0] + u[0] * a0, p[1] + u[1] * a0], short }
}

/** 귀가 끝선보다 이만큼(칸)보다 덜 짧으면 각진 귀로 본다 [임시: 선인장 · 서울력 봄산책 두 장으로 잡음] */
const SHARP = 1.8

export interface BladeRead { kind: '끌' | '납작붓' | '둥근 붓'; straight: number; of: number; ends: EndRead[]; /** 외곽선에서 떨어진 덩어리라 사전의 붙임을 푼 획(글) */ apart: string[]; /** 곧게 잘린 끝들의 귀가 끝선보다 짧은 길이의 가운데 값(칸) · 거기서 셈한 귀 굴림 반지름 */ short: number; round: number }

/** 다 맞춘 칸들에서 끝선을 읽어 도구 종류를 정하고, 끌이면 줄기마다 날 각도를 넣는다(나빠지는 줄기는 그대로 둔다) */
export function readBlades(fits: CellFit[], blobAt?: (x: number, y: number) => number): BladeRead {
  const ends: EndRead[] = []
  // 외곽선 먼저: 사전은 붙여 놓았지만 그림에서 서로 다른 덩어리에 놓인 두 줄기는 붙임을 푼다(그 끝은 열린 끝이 되어 아래에서 끝선을 잰다)
  const apart: string[] = []
  const midOf = (q: FitStem) => { const l = centerline(q); return l.length === 2 ? [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2] : l[l.length >> 1] }
  if (blobAt) fits.forEach((fit) => {
    const t = fit.stems.map(cloneStem)
    let any = false
    t.forEach((s) => {
      if (s.closed || s.parked) return
      const m = midOf(s), my = blobAt(m[0], m[1])
      if (!my) return
      for (const e of ['head', 'tail'] as const) {
        const o = t.find((q) => q.n === s.rel[e])
        if (!o || o.closed) continue
        const om = midOf(o), ob = blobAt(om[0], om[1])
        if (!ob || ob === my) continue
        s.rel = { ...s.rel, [e]: null }; any = true
        s.own = `사전은 ${o.name}에 붙여 ${e === 'head' ? '시작' : '맺음'}, 그림의 외곽선에서는 떨어진 덩어리`
        apart.push(`${s.name}: ${s.own}`)
      }
    })
    if (any) fit.set(t, fit.tools)
  })
  fits.forEach((fit, ci) => fit.stems.forEach((s, si) => {
    if (s.closed) return
    for (const e of [0, 1] as const) {
      const jn = e === 0 ? s.rel.head : s.rel.tail
      if (jn !== null) {
        // 사전이 붙여 놓은 끝도 잰다(하니무스 12-22: 선인장 ㅅ 둘째 획 머리 · 곁줄기 끝은 따로 시작하고 끝난다).
        // 읽힌 선이 상대 줄기의 옆선(같은 방향)이면 그냥 붙은 자리이므로 뺀다
        const o = fit.stems.find((q) => q.n === jn)
        const rj = readEnd(fit, s, e, true, blobAt)
        if (!o || o.closed || !rj || !rj.straight) continue
        let df = (rj.ang - Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0])) % Math.PI
        if (df > Math.PI / 2) df -= Math.PI
        if (df < -Math.PI / 2) df += Math.PI
        if (Math.abs(df) < (15 * Math.PI) / 180) continue
        ends.push({ cell: ci, stem: si, end: e, name: s.name, ...rj, joined: true })
        continue
      }
      const r = readEnd(fit, s, e, false, blobAt)
      if (r) ends.push({ cell: ci, stem: si, end: e, name: s.name, ...r })
    }
  }))
  const straight = ends.filter((x) => x.straight).length
  // 종류: 끝이 곧게 잘렸고 귀가 각지면 끌, 끝은 곧은데 귀가 둥글면 납작붓, 끝이 곧지 않으면 둥근 붓
  const sh = ends.filter((x) => x.straight && !x.joined).flatMap((x) => x.short).sort((p, q) => p - q)
  const short = sh.length ? sh[Math.floor(sh.length / 2)] : 0
  const round = short < 1 ? 0 : short + 3.5 + Math.sqrt(7 * short)
  const flatEnd = ends.length > 0 && straight / ends.length >= 0.5
  const kind = !flatEnd ? '둥근 붓' : short < SHARP ? '끌' : '납작붓'
  // 끌로 읽힌 그림은 모든 열린 줄기를 날로 긋는다(점수가 떨어져도 붓으로 되돌리지 않는다. 어긋남은 날 각도 · 운필을 고쳐서 줄인다).
  // 곧게 잘린 끝 = 읽은 날 각도, 곧지 않은 열린 끝 = 그 끝에서 잰 각도 그대로, 다른 줄기에 닿은 끝 = 반대쪽 끝과 같은 견준 각도(없으면 획에 직각)
  if (kind === '끌') fits.forEach((fit, ci) => {
    const t = fit.stems.map((q) => ({ ...q }))
    t.forEach((s, si) => {
      if (s.closed) return
      // 끌은 「찍고 옆으로 옮기기」 · 길 흔들림 없이 곧게 긋는다. 머리 꼴은 날 각도가 만든다
      if (s.lead[0] !== 0 || s.lead[1] !== 0) { s.a = [s.a[0] + s.lead[0], s.a[1] + s.lead[1]]; s.lead = [0, 0] }
      s.wig = [0, 0, 0]; s.free = true
      const mine = ends.filter((x) => x.cell === ci && x.stem === si)
      const ln = centerline(s), nb = nibFor(fit.tools, s.name)
      if (ln.length < 2) return
      s.blade = [null, null]; s.bladeExt = [0, 0]
      for (const m of mine) {
        s.blade[m.end] = m.ang; s.bladeExt[m.end] = m.shift
        if (m.joined) { s.rel = { ...s.rel, [m.end === 0 ? 'head' : 'tail']: null }; s.own = `사전은 다른 줄기에 붙여 ${m.end === 0 ? '시작' : '맺음'}, 그림은 제 끝선에서 따로 ${m.end === 0 ? '시작' : '맺음'}` }
      }
      for (const e of [0, 1] as const) if (s.blade[e] === null) {
        const led = e === 0 && (s.lead[0] !== 0 || s.lead[1] !== 0) && ln.length > 2
        const p = ln[e === 0 ? (led ? 1 : 0) : ln.length - 1], q = ln[e === 0 ? (led ? 2 : 1) : ln.length - 2]
        const d = Math.atan2(p[1] - q[1], p[0] - q[0])
        // 닿은 끝: 붓이 덮던 만큼(획 방향 붓 길이의 절반) 내밀어 이음 자리가 비지 않게
        s.bladeExt[e] = led ? 0 : ((Math.abs(nb.w * Math.cos(d)) + Math.abs(nb.h * Math.sin(d))) * s.k) / 2
        s.blade[e] = s.blade[1 - e] !== null ? s.blade[1 - e] : d + Math.PI / 2
      }
      // 날 길이를 도구 값 하나로 고정하고(붓 긴 변), 지금 굵기가 그대로 나오게 줄기 세기를 맞춘다. 그 뒤 굵기는 날을 돌려 만든다
      const Lc = Math.max(fit.tools.nib.w, fit.tools.nib.h)
      const d0 = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]), W = Math.abs(nb.w * Math.sin(d0)) + Math.abs(nb.h * Math.cos(d0))
      const rs = [0, 1].map((e) => Math.abs(Math.sin((s.blade![e] as number) - d0)))
      s.k = Math.max(0.15, Math.min(2.2, (s.k * W) / (Lc * Math.max(0.35, (rs[0] + rs[1]) / 2))))
      s.bladeLen = Lc; s.turn = [0, 0, 0]
    })
    fit.set(t, fit.tools)
    // 고리도 납작한 날로: 날을 눕힌 각도를 -40° ~ 40°에서 그림에 가장 잘 맞는 것으로 고른다(타원 붓으로 되돌리지 않는다)
    t.forEach((s, si) => {
      if (!s.closed) return
      let best = 0, bestErr = Infinity
      for (let deg = -40; deg <= 40; deg += 10) {
        const u = fit.stems.map((q) => ({ ...q }))
        u[si].blade = [(deg * Math.PI) / 180, (deg * Math.PI) / 180]
        fit.set(u, fit.tools)
        if (fit.err < bestErr) { bestErr = fit.err; best = deg }
      }
      const u = fit.stems.map((q) => ({ ...q }))
      u[si].blade = [(best * Math.PI) / 180, (best * Math.PI) / 180]
      fit.set(u, fit.tools)
    })
  })
  return { kind, straight, of: ends.length, ends, short, round, apart }
}

/**
 * 그림의 획 따라가기: 사전은 두 획으로 나눴지만 그림에서는 한 번에 그은 획(모서리 없이 휘어 넘어감)을 한 획으로 잇는다.
 * 한 자소 안에서 앞 줄기의 맺음과 뒤 줄기의 머리가 맞닿아 꺾이는 짝마다, 한 획(휜 줄기)으로 바꿔 다시 맞춰 보고 그림에 더 맞으면 받는다.
 * 받은 획에는 own(사전과 다르게 쓴 획)을 적는다. 개성 서체가 정석 획과 어디서 다른지 보이게 하려는 것이다(하니무스 12-22).
 */
export function followStrokes(fit: CellFit): string[] {
  const notes: string[] = []
  // ① 붙여 긋기 풀기: 사전은 다른 줄기에 붙여 시작(끝)하지만 그림에서는 떨어진 자리에서 따로 그은 획
  for (let i = 0; i < fit.stems.length; i++) for (const e of ['head', 'tail'] as const) {
    const p = fit.stems[i]
    if (p.closed || p.parked || p.rel[e] === null) continue
    const other = fit.stems.find((o) => o.n === p.rel[e])
    const before = fit.err, keep = fit.stems.map(cloneStem)
    const t = fit.stems.map(cloneStem)
    t[i].rel = { ...t[i].rel, [e]: null }
    if (t[i].bladeExt) t[i].bladeExt = e === 'head' ? [0, t[i].bladeExt![1]] : [t[i].bladeExt![0], 0]
    t[i].own = `사전은 ${other?.name ?? '다른 줄기'}에 붙여 ${e === 'head' ? '시작' : '맺음'}, 그림은 떨어진 자리에서 따로 그음`
    fit.set(t, fit.tools)
    descend(fit, { stems: true, bend: true, bendAll: true, k: true, press: true, wig: true, turn: true, steps: [4, 2, 1, 0.5] })
    if ((globalThis as Record<string, unknown>).__bladeDbg) console.log('풀기 시험', p.name, e, before, fit.err)
    if (fit.err < before * 0.97) notes.push(`${p.name}: ${t[i].own}`); else fit.set(keep, fit.tools)
  }
  // ② 두 획 잇기
  for (let guard = 0; guard < 4; guard++) {
    let done = false
    const st = fit.stems
    for (let i = 0; i < st.length && !done; i++) for (let j = 0; j < st.length && !done; j++) {
      const p = st[i], q = st[j]
      if (i === j || p.closed || q.closed || p.parked || q.parked || p.tag !== q.tag) continue
      const nb = nibFor(fit.tools, p.name)
      if (Math.hypot(p.b[0] - q.a[0], p.b[1] - q.a[1]) > 0.9 * Math.max(nb.w, nb.h) * Math.max(p.k, q.k)) continue
      const d1 = Math.atan2(p.b[1] - p.a[1], p.b[0] - p.a[0]), d2 = Math.atan2(q.b[1] - q.a[1], q.b[0] - q.a[0])
      let turn = Math.abs(d2 - d1); if (turn > Math.PI) turn = 2 * Math.PI - turn
      if (turn < (40 * Math.PI) / 180 || turn > (130 * Math.PI) / 180) continue
      const before = fit.err, keep = st.map(cloneStem)
      const t = st.map(cloneStem), m = t[i], z = t[j]
      const c = [(p.b[0] + q.a[0]) / 2, (p.b[1] + q.a[1]) / 2]
      m.b = [q.b[0], q.b[1]]
      const mid = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2]
      m.bend = [(c[0] - mid[0]) * 0.7, (c[1] - mid[1]) * 0.7]; m.free = true
      m.k = (p.k + q.k) / 2; m.press = [1, 1, 1, 1, 1]; m.wig = [0, 0, 0]; m.lead = [0, 0]; m.flare = [p.flare[0], q.flare[1]]
      m.straight = false; m.dir0 = Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]); m.len0 = 0; m.roam = 0
      m.rel = { head: p.rel.head, tail: q.rel.tail }
      if (p.blade && q.blade) { m.blade = [p.blade[0], q.blade[1]]; m.bladeExt = [p.bladeExt?.[0] ?? 0, q.bladeExt?.[1] ?? 0] }
      m.own = `사전은 두 획(${p.name} + ${q.name}), 그림은 한 번에 그은 한 획`
      z.a = [c[0], c[1]]; z.b = [c[0], c[1]]; z.bend = [0, 0]; z.k = 0.02; z.parked = true; z.len0 = 0; z.roam = 0; z.blade = undefined; z.bladeExt = undefined; z.lead = [0, 0]; z.wig = [0, 0, 0]
      for (const o of t) { if (o.rel.head === q.n) o.rel.head = o === m ? null : p.n; if (o.rel.tail === q.n) o.rel.tail = o === m ? null : p.n }
      fit.set(t, fit.tools)
      if ((globalThis as Record<string, unknown>).__bladeDbg) console.log('잇기 처음', fit.err, t.map(valid).join(''), JSON.stringify([m.a, m.b, m.bend, m.k, m.blade, m.bladeExt]))
      descend(fit, { stems: true, bend: true, bendAll: true, k: true, press: true, wig: true, turn: true, steps: [4, 2, 1, 0.5] })
      if ((globalThis as Record<string, unknown>).__bladeDbg) console.log('잇기 시험', p.name, q.name, before, fit.err)
      if (fit.err < before) { notes.push(m.own); done = true } else fit.set(keep, fit.tools)
    }
    if (!done) break
  }
  return notes
}
