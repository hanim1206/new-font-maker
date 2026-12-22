/**
 * 레퍼런스 분석기 · 그림 다루기(순수 계산, 브라우저 · node 같이 씀).
 * 회색 그림 → 잉크 판(0/1) → 덩어리 · 거리 지도 · 뼈대.
 */
export interface Gray { w: number; h: number; d: Float32Array }
export interface Mask { w: number; h: number; d: Uint8Array }

export function grayOf(w: number, h: number, bytes: Uint8Array | Uint8ClampedArray, channels: 1 | 4): Gray {
  const d = new Float32Array(w * h)
  if (channels === 1) for (let i = 0; i < w * h; i++) d[i] = bytes[i]
  else for (let i = 0; i < w * h; i++) {
    const a = bytes[i * 4 + 3] / 255
    // 투명한 곳은 흰 종이로 본다
    d[i] = (0.299 * bytes[i * 4] + 0.587 * bytes[i * 4 + 1] + 0.114 * bytes[i * 4 + 2]) * a + 255 * (1 - a)
  }
  return { w, h, d }
}

/** 두 무리(잉크 · 종이)로 가르는 문턱(오츠) 뒤, 두 무리 평균의 한가운데를 문턱으로 쓴다(흐린 가장자리의 50% 자리) */
export function levels(g: Gray): { dark: number; light: number; cut: number } {
  const hist = new Float64Array(256)
  for (let i = 0; i < g.d.length; i++) hist[Math.max(0, Math.min(255, Math.round(g.d[i])))]++
  const total = g.d.length
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0, wB = 0, best = -1, cut = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB, mF = (sum - sumB) / wF
    const v = wB * wF * (mB - mF) ** 2
    if (v > best) { best = v; cut = t }
  }
  let a = 0, na = 0, b = 0, nb = 0
  for (let i = 0; i < 256; i++) if (i <= cut) { a += i * hist[i]; na += hist[i] } else { b += i * hist[i]; nb += hist[i] }
  const dark = na ? a / na : 0, light = nb ? b / nb : 255
  return { dark, light, cut: (dark + light) / 2 }
}

/** 잉크 = 1. 잉크는 그림에서 적은 쪽(글자)이라고 본다: 어두운 쪽이 절반을 넘으면 뒤집는다 */
export function binarize(g: Gray, cut: number, invert: boolean): Mask {
  const d = new Uint8Array(g.w * g.h)
  for (let i = 0; i < d.length; i++) d[i] = (g.d[i] < cut) !== invert ? 1 : 0
  return { w: g.w, h: g.h, d }
}

/** 잘라 내고 크기를 바꾼다(겹선형). 줄일 때는 먼저 상자 평균으로 뭉갠다 */
export function resample(g: Gray, x0: number, y0: number, cw: number, ch: number, k: number): Gray {
  const w = Math.max(1, Math.round(cw * k)), h = Math.max(1, Math.round(ch * k))
  const d = new Float32Array(w * h)
  const at = (x: number, y: number) => g.d[Math.max(0, Math.min(g.h - 1, y)) * g.w + Math.max(0, Math.min(g.w - 1, x))]
  if (k < 1) {
    const r = 1 / k
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x0 + x * r), sx1 = Math.max(sx0 + 1, Math.floor(x0 + (x + 1) * r))
      const sy0 = Math.floor(y0 + y * r), sy1 = Math.max(sy0 + 1, Math.floor(y0 + (y + 1) * r))
      let s = 0, n = 0
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) { s += at(xx, yy); n++ }
      d[y * w + x] = s / n
    }
    return { w, h, d }
  }
  for (let y = 0; y < h; y++) {
    const fy = y0 + (y + 0.5) / k - 0.5, iy = Math.floor(fy), ty = fy - iy
    for (let x = 0; x < w; x++) {
      const fx = x0 + (x + 0.5) / k - 0.5, ix = Math.floor(fx), tx = fx - ix
      d[y * w + x] = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty
    }
  }
  return { w, h, d }
}

/** 가우스 흐림(가로 · 세로 따로) */
export function blur(g: Gray, sigma: number): Gray {
  if (sigma < 0.3) return g
  const r = Math.ceil(sigma * 2.5)
  const k = new Float32Array(2 * r + 1)
  let s = 0
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r] }
  for (let i = 0; i < k.length; i++) k[i] /= s
  const { w, h } = g
  const t = new Float32Array(w * h), o = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0
    for (let i = -r; i <= r; i++) v += k[i + r] * g.d[y * w + Math.max(0, Math.min(w - 1, x + i))]
    t[y * w + x] = v
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0
    for (let i = -r; i <= r; i++) v += k[i + r] * t[Math.max(0, Math.min(h - 1, y + i)) * w + x]
    o[y * w + x] = v
  }
  return { w, h, d: o }
}

export function sample(g: Gray, x: number, y: number): number {
  const fx = x - 0.5, fy = y - 0.5
  const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy
  const at = (xx: number, yy: number) => g.d[Math.max(0, Math.min(g.h - 1, yy)) * g.w + Math.max(0, Math.min(g.w - 1, xx))]
  return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty
}

export interface Blob { id: number; x0: number; y0: number; x1: number; y1: number; area: number }

/** 이어진 덩어리(8방향). labels: 0 = 종이, 1.. = 덩어리 번호 */
export function blobs(m: Mask, eight = true): { labels: Int32Array; list: Blob[] } {
  const { w, h } = m
  const labels = new Int32Array(w * h)
  const list: Blob[] = []
  const stack = new Int32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (!m.d[i] || labels[i]) continue
    const id = list.length + 1
    const b: Blob = { id, x0: w, y0: h, x1: 0, y1: 0, area: 0 }
    let sp = 0
    stack[sp++] = i
    labels[i] = id
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p - x) / w
      b.area++
      if (x < b.x0) b.x0 = x
      if (x > b.x1) b.x1 = x
      if (y < b.y0) b.y0 = y
      if (y > b.y1) b.y1 = y
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        if (!eight && dx && dy) continue
        const xx = x + dx, yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        const q = yy * w + xx
        if (m.d[q] && !labels[q]) { labels[q] = id; stack[sp++] = q }
      }
    }
    list.push(b)
  }
  return { labels, list }
}

/** 가장 가까운 종이까지 거리(정확한 유클리드 거리, Felzenszwalb). 잉크 안에서만 뜻이 있다 */
export function distance(m: Mask): Float32Array {
  const { w, h } = m
  const INF = 1e20
  const f = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) f[i] = m.d[i] ? INF : 0
  const n = Math.max(w, h)
  const v = new Int32Array(n), z = new Float64Array(n + 1), t = new Float64Array(n), out = new Float64Array(n)
  const pass = (len: number, get: (i: number) => number, set: (i: number, val: number) => void) => {
    for (let i = 0; i < len; i++) t[i] = get(i)
    let k = 0
    v[0] = 0; z[0] = -INF; z[1] = INF
    for (let q = 1; q < len; q++) {
      let s: number
      for (;;) {
        const p = v[k]
        s = (t[q] + q * q - (t[p] + p * p)) / (2 * q - 2 * p)
        if (s <= z[k] && k > 0) k--
        else break
      }
      k++
      v[k] = q; z[k] = s; z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++
      const p = v[k]
      out[q] = (q - p) * (q - p) + t[p]
    }
    for (let i = 0; i < len; i++) set(i, out[i])
  }
  for (let x = 0; x < w; x++) pass(h, (i) => f[i * w + x], (i, val) => { f[i * w + x] = val })
  for (let y = 0; y < h; y++) pass(w, (i) => f[y * w + i], (i, val) => { f[y * w + i] = val })
  const d = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) d[i] = Math.sqrt(f[i])
  return d
}

/** 가늘게 깎기(Zhang–Suen). 가장자리 목록만 돌아 굵은 글자도 빠르다. 끝난 뒤 계단을 한 줄로 다듬는다 */
export function thin(m: Mask): Mask {
  const { w, h } = m
  const d = new Uint8Array(m.d)
  // 테두리 한 줄은 비운다(이웃 읽기 쉽게)
  for (let x = 0; x < w; x++) { d[x] = 0; d[(h - 1) * w + x] = 0 }
  for (let y = 0; y < h; y++) { d[y * w] = 0; d[y * w + w - 1] = 0 }
  let active: number[] = []
  for (let i = 0; i < w * h; i++) if (d[i]) active.push(i)
  const kill: number[] = []
  let changed = true
  while (changed) {
    changed = false
    for (let step = 0; step < 2; step++) {
      kill.length = 0
      for (const i of active) {
        if (!d[i]) continue
        const p2 = d[i - w], p3 = d[i - w + 1], p4 = d[i + 1], p5 = d[i + w + 1], p6 = d[i + w], p7 = d[i + w - 1], p8 = d[i - 1], p9 = d[i - w - 1]
        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
        if (b < 2 || b > 6) continue
        const a = (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) + (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0)
        if (a !== 1) continue
        if (step === 0 ? (p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0) : (p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0)) kill.push(i)
      }
      if (kill.length) changed = true
      for (const i of kill) d[i] = 0
    }
    if (changed) active = active.filter((i) => d[i])
  }
  // 계단 다듬기: 대각선으로 이어지는데 직각 이웃이 하나 더 붙은 점을 뺀다
  for (let pass = 0; pass < 2; pass++) for (const i of active) {
    if (!d[i]) continue
    const n = d[i - w], e = d[i + 1], s = d[i + w], wv = d[i - 1]
    const ne = d[i - w + 1], se = d[i + w + 1], sw = d[i + w - 1], nw = d[i - w - 1]
    if (pass === 0 ? ((n && e && !sw && !s && !wv) || (n && wv && !se && !s && !e)) : ((s && e && !nw && !n && !wv) || (s && wv && !ne && !n && !e))) d[i] = 0
  }
  return { w, h, d }
}

/** 가는 선 지우기: 폭 2r보다 가는 흰 틈을 메우고(닫기), 폭 2r보다 가는 검은 선을 지운다(열기) */
export function cleanThin(m: Mask, r: number): Mask {
  if (r < 0.5) return m
  const inv = (a: Mask): Mask => { const d = new Uint8Array(a.d.length); for (let i = 0; i < d.length; i++) d[i] = a.d[i] ? 0 : 1; return { w: a.w, h: a.h, d } }
  const grow = (a: Mask, k: number): Mask => { const dist = distance(inv(a)); const d = new Uint8Array(a.d.length); for (let i = 0; i < d.length; i++) d[i] = dist[i] <= k ? 1 : 0; return { w: a.w, h: a.h, d } }
  const shrink = (a: Mask, k: number): Mask => { const dist = distance(a); const d = new Uint8Array(a.d.length); for (let i = 0; i < d.length; i++) d[i] = dist[i] > k ? 1 : 0; return { w: a.w, h: a.h, d } }
  const closed = shrink(grow(m, r), r)
  return grow(shrink(closed, r), r)
}
