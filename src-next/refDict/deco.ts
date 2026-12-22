/**
 * 사전 먼저 분석기 · 장식 가르기.
 * 붓으로 그은 그림과 원본이 어긋난 덩어리 가운데 두께가 있는 것만 「장식」으로 가른다.
 * 더함(+) = 붓 그림 밖으로 나온 잉크(귀 · 돌기), 뺌(−) = 붓 그림에서 깎인 자리(홈 · 깎임).
 * 가장자리를 따라 한두 칸 어긋난 얇은 띠는 장식이 아니다(남은 어긋남으로 둔다).
 */
import { distance } from './image'
import type { CellFit } from './fit'
import { centerline } from './model'

export interface Deco {
  sign: 1 | -1
  /** 칸 번호(그 글자 칸 격자) */
  pix: number[]
  area: number
  /** 가장 두꺼운 곳의 반 두께(칸) */
  depth: number
  /** 가운데(그림 좌표) */
  at: [number, number]
  /** 가장 가까운 줄기와 그 줄기의 어디(머리 · 허리 · 맺음) */
  stem: number
  part: '머리' | '허리' | '맺음' | '고리'
}

export function decosOf(cell: CellFit, minDepth: number, minArea: number): Deco[] {
  const { grid, ref, cnt } = cell
  const n = ref.length
  const out: Deco[] = []
  for (const sign of [1, -1] as const) {
    const d = new Uint8Array(n)
    for (let i = 0; i < n; i++) d[i] = sign > 0 ? (ref[i] && !cnt[i] ? 1 : 0) : (!ref[i] && cnt[i] ? 1 : 0)
    const dist = distance({ w: grid.w, h: grid.h, d })
    const seen = new Uint8Array(n)
    for (let i0 = 0; i0 < n; i0++) {
      if (!d[i0] || seen[i0]) continue
      const comp = [i0]
      seen[i0] = 1
      let depth = 0, mx = 0, my = 0
      for (let q = 0; q < comp.length; q++) {
        const i = comp[q], x = i % grid.w, y = (i - x) / grid.w
        mx += x; my += y
        if (dist[i] > depth) depth = dist[i]
        if (x > 0 && d[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; comp.push(i - 1) }
        if (x < grid.w - 1 && d[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; comp.push(i + 1) }
        if (y > 0 && d[i - grid.w] && !seen[i - grid.w]) { seen[i - grid.w] = 1; comp.push(i - grid.w) }
        if (y < grid.h - 1 && d[i + grid.w] && !seen[i + grid.w]) { seen[i + grid.w] = 1; comp.push(i + grid.w) }
      }
      if (depth < minDepth || comp.length < minArea) continue
      const at: [number, number] = [grid.x0 + (mx / comp.length + 0.5) / grid.scale, grid.y0 + (my / comp.length + 0.5) / grid.scale]
      let best = 0, bd = Infinity, part: Deco['part'] = '허리'
      cell.stems.forEach((s, si) => {
        const ln = centerline(s)
        const m = ln.length
        let acc = 0
        const lens: number[] = [0]
        for (let k = 1; k < m; k++) { acc += Math.hypot(ln[k][0] - ln[k - 1][0], ln[k][1] - ln[k - 1][1]); lens.push(acc) }
        for (let k = 0; k < (s.closed ? m : m - 1); k++) {
          const a = ln[k], b = ln[(k + 1) % m]
          const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1e-9
          const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * ex + (at[1] - a[1]) * ey) / L2))
          const dd = Math.hypot(a[0] + ex * t - at[0], a[1] + ey * t - at[1])
          if (dd < bd) {
            bd = dd; best = si
            const f = acc > 0 ? (lens[k] + Math.sqrt(L2) * t) / acc : 0
            part = s.closed ? '고리' : f < 0.25 ? '머리' : f > 0.75 ? '맺음' : '허리'
          }
        }
      })
      out.push({ sign, pix: comp, area: comp.length, depth, at, stem: best, part })
    }
  }
  return out.sort((a, b) => b.area - a.area)
}

/** 붓 그림에 장식을 입힌 그림 */
export function withDecos(cell: CellFit, decos: Deco[]): Uint8Array {
  const m = cell.mask()
  for (const d of decos) for (const i of d.pix) m[i] = d.sign > 0 ? 1 : 0
  return m
}

/**
 * 결: 붓 그림의 윤곽을 ±band 칸 안에서 원본 가장자리에 맞춘 그림.
 * (붓 윤곽에서 band보다 멀리 벗어난 곳은 그대로 남는다 → 장식 후보)
 */
export function grainMask(cell: CellFit, band: number): Uint8Array {
  const { grid, ref } = cell
  const ours = cell.mask()
  const inv = new Uint8Array(ours.length)
  for (let i = 0; i < ours.length; i++) inv[i] = ours[i] ? 0 : 1
  const din = distance({ w: grid.w, h: grid.h, d: ours }), dout = distance({ w: grid.w, h: grid.h, d: inv })
  const out = new Uint8Array(ours.length)
  for (let i = 0; i < ours.length; i++) out[i] = (ours[i] ? din[i] : dout[i]) <= band ? ref[i] : ours[i]
  return out
}

/** 그림 base와 원본이 어긋난 덩어리(넓이 minArea 이상) */
export function blobsOf(cell: CellFit, base: Uint8Array, minArea: number): Deco[] {
  const keep = cell.cnt
  const tmp = new Uint8Array(base.length)
  for (let i = 0; i < base.length; i++) tmp[i] = base[i]
  ;(cell as unknown as { cnt: Uint8Array }).cnt = tmp
  const ds = decosOf(cell, 0, minArea)
  ;(cell as unknown as { cnt: Uint8Array }).cnt = keep
  return ds
}
