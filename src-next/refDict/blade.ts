/**
 * 도구 읽기 · 끌: 열린 끝의 끝선을 그림에서 직접 잰다.
 * 끝선이 곧으면 그 각도가 그 끝의 날 각도다. 열린 끝의 절반 넘게가 곧게 잘려 있으면 이 그림의 도구는 끌(곧은 날 · 각진 모서리),
 * 아니면 둥근 붓(모서리 굴림 r). 끌이면 줄기를 날로 긋고, 줄기 끝(뼈대 끝)은 날 가운데가 멈춘 자리로 옮긴다.
 */
import { CellFit, nibFor } from './fit'
import { centerline } from './model'
import type { FitStem } from './model'

export interface EndRead { cell: number; stem: number; end: 0 | 1; name: string; /** 끝선이 곧은가 */ straight: boolean; /** 날 각도(라디안, 그림 좌표) */ ang: number; /** 가로에서 잰 각도(°, 0~180, 위로 도는 쪽이 +) */ deg: number; /** 끝점을 획 방향으로 옮길 거리 */ shift: number; at: [number, number] }

function readEnd(fit: CellFit, s: FitStem, e: 0 | 1): Omit<EndRead, 'cell' | 'stem' | 'end' | 'name'> | null {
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
  const ink = (x: number, y: number) => { const ix = Math.floor((x - g.x0) * g.scale), iy = Math.floor((y - g.y0) * g.scale); return ix >= 0 && iy >= 0 && ix < g.w && iy < g.h && fit.ref[iy * g.w + ix] > 0 }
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
  if (m < 9) return null
  let sx = 0, sy = 0, sxx = 0, sxy = 0
  for (let q = 0; q < m; q++) { sx += ys[q]; sy += ts[q]; sxx += ys[q] * ys[q]; sxy += ys[q] * ts[q] }
  const b = (m * sxy - sx * sy) / (m * sxx - sx * sx), a0 = (sy - b * sx) / m
  let res = 0
  for (let q = 0; q < m; q++) res += Math.abs(ts[q] - a0 - b * ys[q])
  res /= m
  const d: [number, number] = [v[0] + b * u[0], v[1] + b * u[1]]
  const ang = Math.atan2(d[1], d[0])
  const deg = (((Math.atan2(-d[1], d[0]) * 180) / Math.PI) % 180 + 180) % 180
  return { straight: res < 0.05 * hw + 0.8 && Math.abs(b) < 2.2, ang, deg, shift: a0, at: [p[0] + u[0] * a0, p[1] + u[1] * a0] }
}

export interface BladeRead { kind: '끌' | '둥근 붓'; straight: number; of: number; ends: EndRead[] }

/** 다 맞춘 칸들에서 끝선을 읽어 도구 종류를 정하고, 끌이면 줄기마다 날 각도를 넣는다(나빠지는 줄기는 그대로 둔다) */
export function readBlades(fits: CellFit[]): BladeRead {
  const ends: EndRead[] = []
  fits.forEach((fit, ci) => fit.stems.forEach((s, si) => {
    if (s.closed) return
    for (const e of [0, 1] as const) {
      if ((e === 0 ? s.rel.head : s.rel.tail) !== null) continue
      const r = readEnd(fit, s, e)
      if (r) ends.push({ cell: ci, stem: si, end: e, name: s.name, ...r })
    }
  }))
  const straight = ends.filter((x) => x.straight).length
  const kind = ends.length > 0 && straight / ends.length >= 0.5 ? '끌' : '둥근 붓'
  if (kind === '끌') fits.forEach((fit, ci) => fit.stems.forEach((s0, si) => {
    const mine = ends.filter((x) => x.cell === ci && x.stem === si && x.straight)
    if (!mine.length || s0.closed) return
    const mut = (stems: FitStem[]) => {
      const s = stems[si]
      s.blade = [null, null]; s.bladeExt = [0, 0]
      for (const m of mine) { s.blade[m.end] = m.ang; s.bladeExt[m.end] = m.shift }
      // 다른 줄기에 닿은 끝: 붓이 덮던 만큼(획 방향 붓 길이의 절반) 내밀어 이음 자리가 비지 않게
      const ln = centerline(s), nb = nibFor(fit.tools, s.name)
      for (const e of [0, 1] as const) if (s.blade[e] === null) { const p = ln[e === 0 ? 0 : ln.length - 1], q = ln[e === 0 ? 1 : ln.length - 2]; const d = Math.atan2(p[1] - q[1], p[0] - q[0]); s.bladeExt[e] = ((Math.abs(nb.w * Math.cos(d)) + Math.abs(nb.h * Math.sin(d))) * s.k) / 2 }
    }
    // 받아들이기: 어긋난 칸 수만 본다(맞추기 점수의 겹침 벌점은 닿은 끝을 내민 만큼 늘 늘어나므로 여기선 안 봄)
    const before = fit.err
    const t = fit.stems.map((q) => ({ ...q }))
    mut(t)
    const undo = fit.set(t, fit.tools)
    // 끌로 읽힌 그림에서는 날이 기본이다. 크게 나빠질 때만(원본 잉크의 0.6% 넘게) 붓으로 되돌린다. 자리는 다음 단계에서 다시 고른다
    if (fit.err > before + 0.006 * fit.refArea) undo()
  }))
  return { kind, straight, of: ends.length, ends }
}
