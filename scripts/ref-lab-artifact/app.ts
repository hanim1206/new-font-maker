// 폰트 레퍼런스 분석기 실험판 화면. 계산은 src-next/refLab(순수 계산) + 줄기 엔진(stemEngine/draw.ts)
import { analyze } from '../../src-next/refLab/analyze'
import { nibAt } from '../../src-next/refLab/tool'
import type { Analysis } from '../../src-next/refLab/analyze'
import { grayOf } from '../../src-next/refLab/image'
import { layoutOf, traitsOf } from '../../src-next/refLab/layout'
import type { Layout } from '../../src-next/refLab/layout'
import type { MultiPolygon } from '../../src/services/polygonBoolean'

declare const EXAMPLES: { label: string; text: string; src: string }[]
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const STAGES = [
  { name: '원본', desc: '넣은 그림에서 큰 글줄만 잘라 냄' },
  { name: '흑백', desc: '잉크와 종이로 가름 · 주황 = 지운 실금' },
  { name: '윤곽', desc: '잉크 가장자리' },
  { name: '도구 고르기', desc: '끝 꼴을 보고 촉을 먼저 고름' },
  { name: '뼈대', desc: '가운데 선 · 파란 점 = 촉 가운데가 멈춘 자리(뼈대 끝)' },
  { name: '줄기', desc: '꺾임에서 가른 줄기 · 눈금 = 잰 두께' },
  { name: '기준선 · 초중종', desc: '글줄 선 · 음절 칸 · 기둥과 보 · 자소 색(어림)' },
  { name: '엔진 그림', desc: '줄기 값만으로 줄기 엔진이 다시 그림' },
  { name: '견주기', desc: '누르고 있으면 원본, 떼면 엔진 그림' },
]
const TAG_COLOR: Record<string, string> = { CH: '#1f5fe0', JU: '#e8730c', JO: '#1a9a55', '?': '#7a8291' }
const TAG_NAME: Record<string, string> = { CH: '첫닿자', JU: '홀자', JO: '받침', '?': '안 가름' }
const KIND_COLOR = { straight: '#1f5fe0', curved: '#a23bd6', ring: '#1a9a55' }

const state: { res: Analysis | null; lay: Layout | null; stage: number; mode: 'mark' | 'tool' | 'trim' | 'grain' | 'full' | 'engine'; src: HTMLCanvasElement | null; ex: number; hold: boolean } = { hold: false, res: null, lay: null, stage: 7, mode: 'mark', src: null, ex: -1 }

function inkPath(ink: MultiPolygon, scale: number): Path2D {
  const p = new Path2D()
  for (const poly of ink) for (const ring of poly) { ring.forEach(([x, y], i) => (i ? p.lineTo(x * scale, y * scale) : p.moveTo(x * scale, y * scale))); p.closePath() }
  return p
}

function maskImage(ctx: CanvasRenderingContext2D, W: number, H: number, fn: (i: number) => [number, number, number, number] | null) {
  const img = ctx.createImageData(W, H)
  for (let i = 0; i < W * H; i++) { const c = fn(i); if (!c) continue; img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = c[3] }
  const t = document.createElement('canvas'); t.width = W; t.height = H
  t.getContext('2d')!.putImageData(img, 0, 0)
  ctx.drawImage(t, 0, 0)
}

function drawGray(ctx: CanvasRenderingContext2D, a: Analysis, alpha = 1) {
  const { w, h, d } = a.gray
  maskImage(ctx, w, h, (i) => { const v = d[i]; return [v, v, v, 255 * alpha] })
}
const ghost = (ctx: CanvasRenderingContext2D, a: Analysis, shade = 225) => maskImage(ctx, a.ref.w, a.ref.h, (i) => (a.ref.d[i] ? [shade, shade + 3, shade + 8, 255] : null))

function drawStage(K: number, cv: HTMLCanvasElement, thumb = false) {
  const a = state.res!
  // 3 = 도구 고르기(따로 그림). 그 뒤 단계는 한 칸씩 밀린 번호
  const k = K === 3 ? -1 : K > 3 ? K - 1 : K
  const W = a.ref.w, H = a.ref.h
  cv.width = W; cv.height = H
  const ctx = cv.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H)
  const lw = Math.max(2, W / 500) * (thumb ? 2.2 : 1)
  const ours = state.mode === 'mark' ? a.oursMark : state.mode === 'tool' ? a.oursTool : state.mode === 'trim' ? a.oursTrim : state.mode === 'grain' ? a.oursGrain : state.mode === 'full' ? a.oursFull : a.oursEngine
  const ink = state.mode === 'mark' ? a.inkMark : state.mode === 'tool' ? a.inkTool : state.mode === 'trim' ? a.inkTrim : state.mode === 'grain' ? a.inkGrain : state.mode === 'full' ? a.inkFull : a.inkEngine
  if (K === 3) {
    ghost(ctx, a, 232)
    ctx.lineCap = 'butt'
    for (const q of a.tool.pick.ends) {
      if (q.kind === 'cut' && q.angle !== null) {
        // 곧게 잘린 끝: 날을 그 끝선 각도로 놓은 자리
        const th = (q.angle * Math.PI) / 180, dx = Math.cos(th), dy = -Math.sin(th)
        const L = q.h / Math.max(0.3, Math.abs(q.u[0] * dy - q.u[1] * dx))
        ctx.strokeStyle = '#1f5fe0'; ctx.lineWidth = lw * (thumb ? 1.6 : 2.4)
        ctx.beginPath(); ctx.moveTo(q.p[0] - dx * L, q.p[1] - dy * L); ctx.lineTo(q.p[0] + dx * L, q.p[1] + dy * L); ctx.stroke()
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q.p[0], q.p[1], lw * 1.6, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = lw * 0.8; ctx.stroke()
      } else {
        ctx.fillStyle = q.kind === 'ang' ? '#e8730c' : '#1a9a55'
        ctx.beginPath(); ctx.arc(q.p[0], q.p[1], lw * 2.6, 0, Math.PI * 2); ctx.fill()
      }
    }
  } else if (k === 0) drawGray(ctx, a)
  else if (k === 1) maskImage(ctx, W, H, (i) => (a.ref.d[i] !== a.raw.d[i] ? [240, 130, 20, 255] : a.ref.d[i] ? [22, 25, 31, 255] : null))
  else if (k === 2) {
    ghost(ctx, a, 238)
    const r = Math.max(1, Math.round(lw / 2))
    ctx.fillStyle = '#1f5fe0'
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (a.ref.d[i] && (!a.ref.d[i - 1] || !a.ref.d[i + 1] || !a.ref.d[i - W] || !a.ref.d[i + W])) ctx.fillRect(x - r + 1, y - r + 1, 2 * r - 1, 2 * r - 1) }
  } else if (k === 3) {
    ghost(ctx, a)
    const r = Math.max(1, Math.round(lw / 2))
    ctx.fillStyle = '#e5484d'
    for (let i = 0; i < W * H; i++) if (a.skeleton.d[i]) ctx.fillRect((i % W) - r + 1, Math.floor(i / W) - r + 1, 2 * r - 1, 2 * r - 1)
    ctx.fillStyle = '#1f5fe0'
    for (const q of a.tool.pick.ends) { ctx.beginPath(); ctx.arc(q.p[0], q.p[1], lw * 2.2, 0, Math.PI * 2); ctx.fill() }
  } else if (k === 4) {
    ghost(ctx, a)
    for (const s of a.stems) {
      const col = s.closed ? KIND_COLOR.ring : s.straight ? KIND_COLOR.straight : KIND_COLOR.curved
      ctx.strokeStyle = col; ctx.lineWidth = lw * 1.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round'
      ctx.beginPath(); s.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); if (s.closed) ctx.closePath(); ctx.stroke()
      if (thumb) continue
      // 두께 눈금
      ctx.lineWidth = Math.max(1, lw * 0.5); ctx.globalAlpha = 0.55
      const n = s.pts.length, step = Math.max(1, Math.round(n / Math.max(2, Math.min(n, 12))))
      for (let i = 0; i < n; i += step) {
        const p = s.pts[i], q = s.pts[Math.min(n - 1, i + 1)], r = s.pts[Math.max(0, i - 1)]
        const dx = q[0] - r[0], dy = q[1] - r[1], l = Math.hypot(dx, dy) || 1, hw = s.widths[i] / 2
        ctx.beginPath(); ctx.moveTo(p[0] - (dy / l) * hw, p[1] + (dx / l) * hw); ctx.lineTo(p[0] + (dy / l) * hw, p[1] - (dx / l) * hw); ctx.stroke()
      }
      ctx.globalAlpha = 1
      // 끝 표시: 열린 끝 = 속 흰 동그라미, 붙은 끝 = 찬 점
      if (!s.closed) s.ends.forEach((e, ei) => {
        const p = ei === 0 ? s.pts[0] : s.pts[n - 1]
        ctx.beginPath(); ctx.arc(p[0], p[1], lw * 2.2, 0, Math.PI * 2)
        ctx.fillStyle = e.kind === 'free' ? '#fff' : col; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.stroke()
      })
    }
  } else if (k === 5) {
    const lay = state.lay!
    for (const s of a.stems) {
      const own = a.perStem.get(s.id)
      if (!own) continue
      ctx.fillStyle = TAG_COLOR[lay.tags.get(s.id) ?? '?']; ctx.globalAlpha = 0.82
      ctx.fill(inkPath(own, a.scale), 'evenodd')
    }
    ctx.globalAlpha = 1
    for (const g of lay.guides) {
      ctx.lineWidth = g.kind === 'box' ? lw * 0.8 : lw * 1.1
      ctx.strokeStyle = g.kind === 'box' ? '#16191f' : g.kind === 'pillar' || g.kind === 'beam' ? '#d6247a' : '#16191f'
      ctx.setLineDash(g.kind === 'box' ? [lw * 2, lw * 3] : g.kind === 'top' || g.kind === 'bottom' ? [] : [lw * 5, lw * 3])
      ctx.beginPath()
      if (g.kind === 'box') ctx.rect(g.x0, g.y0, g.x1 - g.x0, g.y1 - g.y0)
      else if (g.kind === 'top' || g.kind === 'bottom') { ctx.moveTo(0, g.y0); ctx.lineTo(W, g.y1) }
      else { ctx.moveTo(g.x0, g.y0); ctx.lineTo(g.x1, g.y1) }
      ctx.stroke()
    }
    ctx.setLineDash([])
  } else if (k === 6) {
    ctx.fillStyle = '#16191f'; ctx.fill(inkPath(ink, a.scale), 'evenodd')
    if (state.mode === 'trim' || state.mode === 'mark') {
      ctx.lineWidth = Math.max(1, lw * 0.5)
      for (const pt of state.mode === 'mark' ? a.marks : a.patches) {
        ctx.strokeStyle = pt.sign > 0 ? '#2b7fff' : '#e5484d'
        ctx.beginPath(); pt.ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke()
      }
    }
  }
  else {
    if (thumb) maskImage(ctx, W, H, (i) => { const r = a.ref.d[i], o = ours.d[i]; return r && o ? [36, 39, 46, 255] : r ? [43, 127, 255, 255] : o ? [229, 72, 77, 255] : null })
    else { ctx.fillStyle = '#16191f'; ctx.fill(inkPath(ink, a.scale), 'evenodd') }
  }
}

function legend(K: number): string {
  const it = (c: string, t: string) => `<span><i style="background:${c}"></i>${t}</span>`
  if (K === 3) return it('#1f5fe0', '곧게 잘린 끝(날 각도)') + it('#e8730c', '각진 끝(꺾인 자리 하나)') + it('#1a9a55', '둥근 끝')
  const k = K > 3 ? K - 1 : K
  if (k === 3) return it('#e5484d', '가운데 선') + it('#1f5fe0', '촉이 멈춘 자리')
  if (k === 1) return it('#16191f', '잉크') + it('#f08214', '지운 실금')
  if (k === 4) return it(KIND_COLOR.straight, '곧은 줄기') + it(KIND_COLOR.curved, '휜 줄기') + it(KIND_COLOR.ring, '고리') + '<span>○ 열린 끝 ● 붙은 끝</span>'
  if (k === 5) return it(TAG_COLOR.CH, '첫닿자') + it(TAG_COLOR.JU, '홀자') + it(TAG_COLOR.JO, '받침') + it(TAG_COLOR['?'], '안 가름') + it('#d6247a', '기둥 · 보 선')
  if (k === 6 && (state.mode === 'trim' || state.mode === 'mark')) return it('#2b7fff', state.mode === 'mark' ? '자국(더함)' : '덧줄기(더함)') + it('#e5484d', state.mode === 'mark' ? '자국(뺌)' : '깎는 줄기(뺌)')
  return ''
}

let motionRaf = 0
function stopMotion() {
  if (motionRaf) { cancelAnimationFrame(motionRaf); motionRaf = 0 }
  const b = document.getElementById('play'); if (b) b.textContent = '▶ 붓으로 쓰기'
}
/** 읽어 낸 붓 촉을 중심선 따라 밀어 획을 써 나가는 모습. 획 방향마다의 폭이 도구 두께와 같다. 끝 꼴 · 꺾임 다듬기는 다 쓴 뒤의 엔진 그림에서 보인다 */
function playBrush() {
  const a = state.res, lay = state.lay
  if (!a) return
  stopMotion()
  const cv = $<HTMLCanvasElement>('main'), W = a.ref.w, H = a.ref.h
  cv.width = W; cv.height = H
  const ctx = cv.getContext('2d')!
  const inkCv = document.createElement('canvas'); inkCv.width = W; inkCv.height = H
  const ink = inkCv.getContext('2d')!
  ink.fillStyle = '#16191f'
  // 쓰는 차례: 글자 차례(왼쪽 → 오른쪽), 글자 안에서는 읽어 낸 차례. 줄기는 위에서 아래로, 가로는 왼쪽에서 오른쪽으로
  const order: number[] = []
  if (lay) for (const sy of lay.syllables) for (const id of sy.stems) if (!order.includes(id)) order.push(id)
  for (const s of a.toolStems) if (!order.includes(s.id)) order.push(s.id)
  const strokes = order.map((id) => {
    const s = a.toolStems.find((x) => x.id === id), st = a.tool.per.get(id), o = a.stems.find((x) => x.id === id)
    if (!s || !st || !o || s.pts.length < 2) return null
    let pts = s.pts, ws = s.widths
    // 뼈대 끝 = 고른 촉의 가운데가 멈춘 자리까지 잇는다
    if (!s.closed) for (const e of [0, 1] as const) {
      const pe = a.tool.pick.ends.find((x) => x.id === s.id && x.e === e)
      if (!pe) continue
      pts = e === 0 ? [pe.p, ...pts] : [...pts, pe.p]; ws = e === 0 ? [ws[0], ...ws] : [...ws, ws[ws.length - 1]]
    }
    const dr = (p: number[], q: number[]): [number, number] => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l] }
    const nP = pts.length, ue: [[number, number], [number, number]] = [dr(pts[0], pts[Math.min(nP - 1, 6)]), dr(pts[Math.max(0, nP - 7)], pts[nP - 1])]
    const p0 = pts[0], p1 = pts[pts.length - 1]
    const flip = !o.closed && (Math.abs(p1[1] - p0[1]) > Math.abs(p1[0] - p0[0]) ? p1[1] < p0[1] : p1[0] < p0[0])
    if (flip) { pts = [...pts].reverse(); ws = [...ws].reverse() }
    const acc = [0]
    for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    return { pts, ws, acc, tot: acc[acc.length - 1] || 1, st, flip, ue, chord: !s.closed && (s.straight || acc[acc.length - 1] < 3 * Math.max(...ws)) ? (flip ? dr(pts[pts.length - 1], pts[0]) : dr(pts[0], pts[pts.length - 1])) : null }
  }).filter((x): x is NonNullable<typeof x> => !!x)
  const total = strokes.reduce((x, s) => x + s.tot, 0)
  const speed = total / (60 * Math.max(4, Math.min(12, strokes.length * 0.35)))
  let si = 0, pos = 0
  $('play').textContent = '■ 멈춤'
  let lastTheta = 0, lastFlat = false
  const stamp = (c: CanvasRenderingContext2D, s: (typeof strokes)[number], d: number, fill: boolean) => {
    let k = 0
    while (k < s.pts.length - 2 && s.acc[k + 1] < d) k++
    const f = Math.max(0, Math.min(1, (d - s.acc[k]) / (s.acc[k + 1] - s.acc[k] || 1)))
    const x = s.pts[k][0] + (s.pts[k + 1][0] - s.pts[k][0]) * f, y = s.pts[k][1] + (s.pts[k + 1][1] - s.pts[k][1]) * f
    const t = d / s.tot
    // 획 방향은 조금 떨어진 두 점으로(잔떨림을 타지 않게)
    const p = s.pts[Math.max(0, k - 4)], q = s.pts[Math.min(s.pts.length - 1, k + 5)]
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    const w = s.ws[k] + (s.ws[k + 1] - s.ws[k]) * f
    // 곧은 줄기는 획 방향을 처음부터 끝까지 한 방향으로(끝 가까이 가운데 선의 잔떨림에 날이 돌지 않게)
    const nb = nibAt(a.tool, s.st, s.flip ? 1 - t : t, s.chord ?? [(q[0] - p[0]) / l, (q[1] - p[1]) / l], w, s.chord ? [s.chord, s.chord] : s.ue)
    lastTheta = nb.theta; lastFlat = nb.flat
    c.beginPath(); nb.outline.forEach(([px, py], i) => (i ? c.lineTo(x + px, y + py) : c.moveTo(x + px, y + py))); c.closePath()
    if (fill) c.fill(); else c.stroke()
  }
  const frame = () => {
    let left = speed
    while (left > 0 && si < strokes.length) {
      const s = strokes[si]
      const step = Math.min(left, s.tot - pos)
      for (let d = pos; d <= pos + step; d += 1.2) stamp(ink, s, d, true)
      pos += step; left -= step
      if (pos >= s.tot - 1e-6) { stamp(ink, s, s.tot, true); si++; pos = 0; break }
    }
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H)
    ghost(ctx, a, 232)
    ctx.drawImage(inkCv, 0, 0)
    if (si < strokes.length) {
      const s = strokes[si]
      // 앞으로 갈 길(중심선)과 지금 붓 촉
      ctx.strokeStyle = '#e5484d'; ctx.lineWidth = Math.max(1.5, W / 700); ctx.setLineDash([6, 6])
      ctx.beginPath(); s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.setLineDash([])
      ctx.strokeStyle = '#2b7fff'; ctx.lineWidth = Math.max(2.5, W / 400); ctx.fillStyle = 'rgba(43,127,255,0.35)'
      stamp(ctx, s, pos, true); stamp(ctx, s, pos, false)
      $('play-note').textContent = `${si + 1} / ${strokes.length} 줄기 · ${a.tool.pick.cls === 'chisel' ? '끌' : '둥근 촉'} ${Math.round(lastTheta)}°`
      motionRaf = requestAnimationFrame(frame)
    } else {
      motionRaf = 0
      $('play').textContent = '▶ 다시 쓰기'
      $('play-note').textContent = '다 썼다 · 끝 꼴 · 꺾임 다듬은 그림은 「도구만」'
    }
  }
  motionRaf = requestAnimationFrame(frame)
}

function renderMain() {
  stopMotion()
  if (!state.res) return
  drawStage(state.stage, $<HTMLCanvasElement>('main'))
}
function renderThumbs() {
  const strip = $('strip')
  strip.innerHTML = ''
  STAGES.forEach((st, k) => {
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'thumb' + (k === state.stage ? ' on' : ''); b.setAttribute('role', 'tab'); b.dataset.k = String(k)
    const c = document.createElement('canvas')
    if (state.res) { const big = document.createElement('canvas'); drawStage(k, big, true); c.width = 240; c.height = Math.max(20, Math.round((240 * big.height) / big.width)); c.getContext('2d')!.drawImage(big, 0, 0, c.width, c.height) }
    const s = document.createElement('span'); s.textContent = `${k + 1} ${st.name}`
    b.append(c, s)
    b.addEventListener('click', () => setStage(k))
    strip.append(b)
  })
}
function setStage(k: number) {
  state.stage = (k + STAGES.length) % STAGES.length
  $('stage-no').textContent = `${state.stage + 1}/${STAGES.length}`
  $('stage-name').textContent = STAGES[state.stage].name
  const pk = state.res?.tool.pick
  $('stage-desc').textContent = state.stage === 3 && pk ? `각진 끝 ${pk.angular} / 열린 끝 ${pk.of} → ${pk.cls === 'chisel' ? '끌(곧은 날 · 각진 모서리)' : '둥근 촉'}` : STAGES[state.stage].desc
  $('ctrl-overlap').classList.toggle('show', state.stage === 8)
  $('ctrl-motion').classList.toggle('show', state.stage === 7)
  $('legend').innerHTML = legend(state.stage)
  document.querySelectorAll('.thumb').forEach((t) => t.classList.toggle('on', (t as HTMLElement).dataset.k === String(state.stage)))
  const on = document.querySelector('.thumb.on')
  if (on && state.res) on.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  renderMain()
}

const pct = (v: number) => (v * 100).toFixed(1)
function showTool() {
  const a = state.res!, t = a.tool
  const esc = (x: number) => x.toFixed(1)
  // 붓 촉 그림: (|x|^p + |y/ρ|^p) = 1 꼴을 붓 각도만큼 돌림
  const pts: string[] = []
  const pw = t.shape === 1 ? 1 : t.shape
  for (let i = 0; i < 72; i++) {
    const an = (i / 72) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an)
    // 두께 식의 쌍대 꼴: 네모 촉(p=1)은 네모, 둥근 촉(p=2)은 타원
    const q = pw === 1 ? 40 : pw / (pw - 1)
    const r = 1 / Math.pow(Math.pow(Math.abs(c), q) + Math.pow(Math.abs(s), q), 1 / q)
    const x = r * c * 30, y = r * s * 30 * Math.max(0.12, t.rho)
    const th = (-t.theta * Math.PI) / 180
    pts.push(`${esc(42 + x * Math.cos(th) - y * Math.sin(th))},${esc(42 + x * Math.sin(th) + y * Math.cos(th))}`)
  }
  const isFlat = t.pick.cls === 'chisel'
  const shapeName = isFlat ? '끌(곧은 날 · 각진 모서리)' : '둥근 촉'
  if (isFlat && t.flat.n > 0) {
    // 끝이 곧게 잘린 폰트: 촉은 모서리가 선 얇은 네모, 각도는 끝선 각도의 가운데값
    const th = (-t.flat.angle * Math.PI) / 180
    pts.length = 0
    for (const [x, y] of [[30, 3], [30, -3], [-30, -3], [-30, 3]]) pts.push(`${esc(42 + x * Math.cos(th) - y * Math.sin(th))},${esc(42 + x * Math.sin(th) + y * Math.cos(th))}`)
  }
  const own = [...t.per.values()].filter((x) => x.nib).length
  const ends = t.ends.map((e, i) => {
    const n = e.shape.length
    const d = e.shape.map((v, k) => `${esc(4 + (k / (n - 1)) * 36)},${esc(26 - v * 18)}`).join(' ')
    return `<div class="endc"><svg viewBox="0 0 44 40"><polygon points="4,40 ${d} 40,40" fill="#16191f"/></svg>본 ${i + 1} · ${e.uses}곳</div>`
  }).join('')
  let nibEnds = 0, cutEnds = 0, ownEnds = 0
  for (const st of t.per.values()) for (const e of st.ends) { if (e === 'nib') nibEnds++; else if (e === 'own') ownEnds++; else if (e && typeof e === 'object') cutEnds++ }
  const mk = (pl: string) => a.marks.filter((m) => m.place === pl).length
  const c = t.counts, mx = Math.max(1, c.raw)
  const row = (lab: string, v: number, cls = '') => `<div class="row ${cls}"><span>${lab}</span><i style="width:${Math.max(1, (v / mx) * 100)}%"></i><span>${v}</span></div>`
  $('tool').innerHTML =
    `<svg class="nib" viewBox="0 0 84 84" role="img" aria-label="붓 촉 꼴"><line x1="6" y1="42" x2="78" y2="42" stroke="#d5d9e0"/><polygon points="${pts.join(' ')}" fill="#16191f"/></svg>` +
    `<div class="tv"><b>${isFlat ? shapeName : `${shapeName} · ${t.theta}°`}</b><span>각진 끝 ${t.pick.angular} / 열린 끝 ${t.pick.of}${isFlat ? ` · 곧게 잘린 끝 ${t.flat.n}(끝마다 날 각도)` : ` · 납작함 ${((1 - t.rho) * 100).toFixed(0)}%`} · 긴 변 ${((t.L / a.scale) * 1000).toFixed(0)}(글자 키 1000)</span><span>제 붓을 따로 쓴 줄기 ${own} / ${t.per.size} · 두께 어긋남 ${(t.err * 100).toFixed(1)}%</span><span>끝: 붓 각도 ${nibEnds} · 제 각도 ${cutEnds} · 본 ${t.ends.reduce((x, e) => x + e.uses, 0)} · 잰 대로 ${ownEnds}</span><span>자국 ${a.marks.length}: 끝 ${mk('end')} · 꺾임 ${mk('corner')} · 이음 ${mk('join')} · 몸통 ${mk('body')}</span></div>` +
    (ends ? `<div class="ends">${ends}</div>` : '') +
    `<div class="cnt">${row('폰트 도구 값', c.font)}${row('줄기별 도구 값', c.stem)}${row('잰 대로 둔 값', c.own)}${row('점마다 잰 값', c.raw, 'raw')}</div>`
}

function showNumbers() {
  const a = state.res!
  const m = state.mode === 'mark' ? a.matchMark : state.mode === 'tool' ? a.matchTool : state.mode === 'trim' ? a.matchTrim : state.mode === 'grain' ? a.matchGrain : state.mode === 'full' ? a.matchFull : a.matchEngine
  $('num').textContent = pct(m.iou)
  const ok = m.iou >= 0.95
  $('num').parentElement!.classList.toggle('low', !ok)
  $('pass').textContent = ok ? '통과선 95% 넘음' : '통과선 95% 아래'
  $('pass').classList.toggle('low', !ok)
  const bar = (lab: string, v: number, sub = false, old = -1) => `<div class="bar${sub ? ' sub' : ''}"><span class="lab">${lab}</span><span class="track"><span class="fill" style="width:${Math.max(0, (v - 0.8) / 0.2) * 100}%"></span><span class="line95" style="left:75%"></span><span class="line95 l99" style="left:95%"></span></span><span class="val">${pct(v)}${old >= 0 ? `<small>${pct(old)}</small>` : ''}</span></div>`
  $('bars').innerHTML = bar('도구 + 자국', a.matchMark.iou, false, a.strict.mark) + bar('도구만', a.matchTool.iou, true, a.strict.tool) + bar('다듬기(앞 판)', a.matchTrim.iou, true, a.strict.trim) + bar('끝 꼴', a.matchFull.iou, true, a.strict.full) + bar('엔진만', a.matchEngine.iou, true, a.strict.engine)
  showTool()
  const lay = state.lay!
  const t = traitsOf(a.stems, lay)
  const cell = (k: string, v: string, unit = '', frac = -1) => `<div class="tcell"><span class="k">${k}</span><span class="v">${v}<small>${unit}</small></span>${frac >= 0 ? `<span class="mini"><i style="width:${Math.min(100, frac * 100)}%"></i></span>` : ''}</div>`
  $('traits').innerHTML =
    cell('세로줄기 두께', t.vert.toFixed(0), '글자 키 1000', t.vert / 300) +
    cell('가로줄기 두께', t.horz.toFixed(0), '글자 키 1000', t.horz / 300) +
    cell('획 대비(가로 ÷ 세로)', t.contrast.toFixed(2), '', t.contrast) +
    cell('굵기 눈금 어림', String(t.weight), '100~900', t.weight / 900) +
    cell('줄기', String(t.stems), `곧은 ${t.straight} · 휜 ${t.curved} · 고리 ${t.rings}`) +
    cell('각진 꺾임', String(t.corners), '곳') +
    cell('둥근 끝', `${t.roundEnds}`, `/ 열린 끝 ${t.ends}`, t.ends ? t.roundEnds / t.ends : 0) +
    (() => { const nb = a.stems.filter((x) => x.nib !== undefined); return cell('붓 각도 읽힌 줄기', `${nb.length}`, nb.length ? nb.slice(0, 3).map((x) => `${(Math.round(x.nib!) % 180)}°`).join(" · ") + (nb.length > 3 ? ' …' : '') : `/ 줄기 ${a.stems.length}`, a.stems.length ? nb.length / a.stems.length : 0) })()
  const hasText = lay.syllables.some((s) => s.char)
  $('syl').innerHTML = hasText ? lay.syllables.map((s) => {
    const c = { CH: 0, JU: 0, JO: 0, '?': 0 } as Record<string, number>
    for (const id of s.stems) c[lay.tags.get(id) ?? '?']++
    return `<span class="sy"><b>${s.char ?? '·'}</b>${(['CH', 'JU', 'JO'] as const).filter((k) => c[k]).map((k) => `<span><i class="dot" style="background:${TAG_COLOR[k]}"></i>${TAG_NAME[k]} ${c[k]}</span>`).join('')}</span>`
  }).join('') : '<span class="sy">그림 속 글자를 적으면 음절마다 첫닿자 · 홀자 · 받침 줄기를 가른다</span>'
}

function relayout() {
  if (!state.res) return
  state.lay = layoutOf(state.res.ref, state.res.stems, $<HTMLInputElement>('text').value)
  showNumbers(); renderThumbs(); setStage(state.stage)
}

function run() {
  const src = state.src!
  const ctx = src.getContext('2d', { willReadFrequently: true })!
  const img = ctx.getImageData(0, 0, src.width, src.height)
  const g = grayOf(src.width, src.height, img.data, 4)
  try {
    state.res = analyze(g)
  } catch (e) {
    state.res = null
    $('busy').hidden = true
    $('empty').hidden = false
    $('empty').textContent = '이 그림은 재지 못했다. 글자가 또렷한 그림으로 다시 넣어 주세요.'
    console.error(e)
    return
  }
  $('busy').hidden = true
  relayout()
}

async function loadImage(src: Blob | string, ex = -1, text?: string) {
  $('busy').hidden = false; $('empty').hidden = true
  state.ex = ex
  document.querySelectorAll('.ex').forEach((e, i) => e.classList.toggle('on', i === ex))
  if (text !== undefined) $<HTMLInputElement>('text').value = text
  const url = typeof src === 'string' ? src : URL.createObjectURL(src)
  const im = new Image()
  im.onload = () => {
    // 너무 큰 그림은 긴 변 2400으로 줄여 읽는다
    const k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k))
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height)
    state.src = c
    if (typeof src !== 'string') URL.revokeObjectURL(url)
    setTimeout(run, 30)
  }
  im.onerror = () => { $('busy').hidden = true; $('empty').hidden = false; $('empty').textContent = '그림을 열지 못했다. PNG나 JPG로 넣어 주세요.' }
  im.src = url
}

const INFO: Record<string, string> = {
  iou: `<h3>일치율 재는 법</h3><p>원본 잉크와 엔진 그림을 같은 칸 판에 놓고 <mark>둘 다 잉크인 칸 ÷ 둘 중 하나라도 잉크인 칸</mark>(IoU)으로 잰다. 종이(빈 칸)는 세지 않아서 흰 바탕이 넓어도 숫자가 부풀지 않는다.</p><p><mark>엔진만</mark> = 지금 줄기 엔진이 받는 값(중심선 · 점마다 두께 · 반듯한 끝 · 고리)만으로 그린 것.<br><mark>+ 끝 꼴</mark> = 엔진에 아직 없는 붓 끝 꼴(끝 윤곽) · 굴린 꺾임을 덧그린 것.<br><mark>+ 가장자리 결</mark> = 거기에, 중심선을 1.5칸마다 걸으며 양옆 가장자리를 다시 재 그림의 한 칸짜리 거칠기까지 점마다의 자리 · 두께로 옮긴 것. 줄기 수 · 이음은 같다. 고리는 엔진의 매끈한 고리 대신 한 바퀴 도는 열린 줄기로 그린다.<br><mark>도구만 · 도구 + 자국</mark> = 뼈대와 살을 갈라, 폰트 도구 하나와 줄기별 도구 값으로 그린 것(「읽어 낸 도구」의 i).<br><mark>다듬기</mark> = 결까지 입히고도 남은 틀린 덩어리(20칸 이상)를 작은 줄기 꼴 조각으로 고친 것. 모자란 곳은 <mark>덧줄기</mark>(더함), 넘친 곳은 <mark>깎는 줄기</mark>(뺌, 엔진의 흰 선과 같은 일). 조각 하나 = 가운데 선 + 마디 여섯까지의 두께라서 점을 그대로 베끼지 않는다. 조각 수는 「뽑은 특성」에 나온다. 조각이 많을수록 줄기만으로는 덜 설명된 그림이다.</p><p><mark>견주는 자</mark>: 원본 흑백 그림의 가장자리는 픽셀 때문에 한 칸씩 우글우글하다. 그 거칠기를 맞히려 들지 않게, 원본과 우리 그림을 <mark>똑같이 2.5칸 흐려 다시 흑백으로 만든 뒤</mark> 견준다. 막대 오른쪽 작은 숫자는 고르지 않고 칸 그대로 견준 옛 자의 값이다.</p><p><mark>한 칸 봐줌</mark> = 틀린 칸 가운데 원본 가장자리에 바로 붙은 칸(가장자리가 한 칸 어긋난 것)은 맞은 것으로 친 값. 한 칸은 그림 긴 변의 1/1500이다. 인쇄 · JPG 그림은 가장자리가 한 칸씩 거칠어서, 매끈한 줄기로는 이만큼이 늘 틀린다. 큰 숫자는 봐주지 않은 값이다.</p><p>굵은 검은 선 = 통과선 95%, 가는 선 = 99%. 막대는 80%에서 시작한다.</p>`,
  traits: `<h3>특성 값</h3><dl><dt>두께</dt><dd>곧은 세로 · 가로줄기 두께를 길이로 무게 준 평균. 단위는 <mark>글자 키(글줄 잉크 높이) = 1000</mark>.</dd><dt>굵기 눈금 어림</dt><dd>세로줄기 두께를 본문 고딕 평균 글자의 기둥 두께 표(100~900)에 견준 값. 디스플레이 글자는 900을 넘으면 900으로 적힌다. [어림]</dd><dt>붓 끝 꼴</dt><dd>열린 끝 단면 폭 전체에 자를 촘촘히 쏴 끝 윤곽을 그대로 읽는다. 비스듬히 잘린 끝 · 뾰족한 끝은 줄기나 꺾임으로 세지 않고 <mark>그 줄기의 끝 꼴</mark>로 둔다. 둥근 끝 · 기운 끝 개수는 이 끝을 「곧은 끝선 + 굴림」 본에 맞춰 센 것.</dd><dt>붓 각도</dt><dd>열린 끝 윤곽이 <mark>곧은 한 줄로 비스듬히</mark> 잘려 있으면 그 끝선의 방향을 그 줄기의 붓 각도로 적는다(화면 가로가 0°). 반대쪽 끝이 다른 줄기에 붙어 있으면 그 끝도 같은 각도로 잘린 것으로 그린다(납작붓 한 획).</dd><dt>초중종</dt><dd>그림 속 글자를 적어 주면, 기둥 · 보를 먼저 찾고 거기 붙은 줄기는 홀자, 나머지는 위(첫닿자) · 아래(받침)로 가른다. 자리로 하는 <mark>어림</mark>이라 틀릴 수 있다.</dd></dl>`,
  tool: `<h3>읽어 낸 도구</h3><p>글자를 <mark>뼈대</mark>(중심선 · 이음)와 <mark>살</mark>(도구)로 갈라 읽는다. 도구는 폰트 하나에 하나다.</p><dl><dt>붓 촉</dt><dd>촉은 뼈대보다 먼저 <mark>획 끝의 꼴</mark>로 고른다. 열린 끝의 절반 넘게가 곧은 선 한두 토막(각진 끝)이면 <mark>끌</mark>(곧은 날 · 각진 모서리), 아니면 둥근 촉. 끌의 날 각도는 끝마다 그 끝선의 각도이고, 뼈대 끝은 날 가운데가 멈춘 자리다. 휜 줄기 · 고리의 두께가 방향 따라 변하는 꼴은 따로 맞춘 각도 · 납작함으로 읽는다. 획이 가는 방향에 따라 두께가 정해진다(납작한 붓을 눕혀 쓰면 가로가 가늘고 세로가 굵다). 그림은 읽어 낸 촉의 꼴.</dd><dt>줄기별 값</dt><dd>붓 크기 배수와 압력 마디(줄기 반 두께마다 하나). 폰트 붓으로 두께 변화가 설명 안 되는 휜 줄기 · 고리는 제 붓(각도 · 납작함)을 따로 읽는다.</dd><dt>끝</dt><dd>폰트 붓 각도로 잘린 끝 / 그 끝만의 각도로 곧게 잘린 끝 / 여러 끝이 같이 쓰는 끝 꼴 본 / 어디에도 안 맞아 잰 대로 둔 끝.</dd><dt>자국</dt><dd>뼈대 + 도구로 그리고 남은 조각. 생긴 자리(끝 · 꺾임 · 이음 · 몸통)로 가르고, 같은 꼴이 되풀이되면 본 하나로 그린다. 자국은 매끈하게 고른 그림끼리 견줘 남은 조각(20칸 이상)에서만 찾는다. 픽셀 거칠기는 자국으로 세지 않는다.</dd><dt>값 막대</dt><dd>이 그림을 그리는 데 쓴 값의 개수. 회색 = 도구 없이 점마다 두께 · 끝 윤곽을 잰 값이었다면.</dd></dl><p><mark>도구만</mark> = 자국 · 거칠기 없이 뼈대와 도구 값만으로 그린 것.</p>`,
  all: `<h3>이 판이 하는 일</h3><p>그림 → 흑백 → 윤곽 → 뼈대 → <mark>줄기(중심선 + 두께 + 끝 꼴)</mark> → 줄기 엔진으로 다시 그림 → 원본과 겹쳐 일치율.</p><dl><dt>줄기</dt><dd>꺾임에서 꺾임까지 한 조각. 두께는 중심선에서 양옆으로 자를 쏴 잉크 가장자리까지 잰다.</dd><dt>실금</dt><dd>가운데 획 반 두께의 4.5%보다 가는 흰 틈 · 검은 선. 잡티로 보고 지운다(흑백 단계에 주황으로 보임).</dd><dt>남은 곳 보태기</dt><dd>한 번 그려 보고, 원본에만 있는 덩어리는 가까운 줄기에서 뻗은 짧은 줄기로 보탠다.</dd></dl><p>그림은 이 기기 안에서만 잰다. 어디에도 보내지 않는다.</p>`,
}
function info(key: string) { $('pop-body').innerHTML = INFO[key] ?? ''; $('pop').hidden = false }

function init() {
  const ex = $('examples')
  EXAMPLES.forEach((e, i) => {
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'ex'
    const im = document.createElement('img'); im.src = e.src; im.alt = e.text
    const s = document.createElement('span'); s.textContent = e.label
    b.append(im, s)
    b.addEventListener('click', () => loadImage(e.src, i, e.text))
    ex.append(b)
  })
  $<HTMLInputElement>('file').addEventListener('change', (ev) => { const f = (ev.target as HTMLInputElement).files?.[0]; if (f) loadImage(f, -1, '') })
  const app = $('app')
  for (const t of ['dragenter', 'dragover']) addEventListener(t, (e) => { e.preventDefault(); app.classList.add('drag') })
  for (const t of ['dragleave', 'drop']) addEventListener(t, (e) => { e.preventDefault(); app.classList.remove('drag') })
  addEventListener('drop', (e) => { const f = (e as DragEvent).dataTransfer?.files?.[0]; if (f && f.type.startsWith('image/')) loadImage(f, -1, '') })
  addEventListener('paste', (e) => { const it = Array.from((e as ClipboardEvent).clipboardData?.items ?? []).find((x) => x.type.startsWith('image/')); const f = it?.getAsFile(); if (f) loadImage(f, -1, '') })
  let timer = 0
  $('text').addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(relayout, 350) })
  $('prev').addEventListener('click', () => setStage(state.stage - 1))
  $('next').addEventListener('click', () => setStage(state.stage + 1))
  addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.key === 'ArrowLeft') setStage(state.stage - 1); if (e.key === 'ArrowRight') setStage(state.stage + 1) })
  // 그림을 누르고 있는 동안은 원본, 떼면 엔진 그림
  {
    const cv = $<HTMLCanvasElement>('main')
    const hold = (on: boolean) => { if (!state.res || state.hold === on) return; state.hold = on; if (on) stopMotion(); const c = cv.getContext('2d')!; if (on) { cv.width = state.res.ref.w; cv.height = state.res.ref.h; drawGray(c, state.res) } else renderMain() }
    cv.addEventListener('pointerdown', () => hold(true))
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) cv.addEventListener(ev, () => hold(false))
    cv.addEventListener('contextmenu', (e) => e.preventDefault())
    document.addEventListener('dragstart', (e) => e.preventDefault())
  }
  const setMode = (m: 'mark' | 'tool' | 'trim' | 'grain' | 'full' | 'engine') => {
    state.mode = m
    for (const k of ['mark', 'tool', 'trim', 'full', 'engine'] as const) { $('mode-' + k).classList.toggle('on', m === k); $('mode-' + k).setAttribute('aria-pressed', String(m === k)) }
    if (state.res) { showNumbers(); renderThumbs(); setStage(state.stage) }
  }
  $('play').addEventListener('click', () => { if (motionRaf) { stopMotion(); renderMain() } else playBrush() })
  $('mode-mark').addEventListener('click', () => setMode('mark'))
  $('mode-tool').addEventListener('click', () => setMode('tool'))
  $('mode-trim').addEventListener('click', () => setMode('trim'))
  $('mode-full').addEventListener('click', () => setMode('full'))
  $('mode-engine').addEventListener('click', () => setMode('engine'))
  $('btn-info').addEventListener('click', () => info('all'))
  document.querySelectorAll<HTMLElement>('[data-info]').forEach((b) => b.addEventListener('click', () => info(b.dataset.info!)))
  $('pop-x').addEventListener('click', () => { $('pop').hidden = true })
  $('pop').addEventListener('click', (e) => { if (e.target === $('pop')) $('pop').hidden = true })
  renderThumbs(); setStage(8)
  // 처음엔 첫 예시를 바로 재서 보여 준다
  if (EXAMPLES.length) loadImage(EXAMPLES[0].src, 0, EXAMPLES[0].text)
}
init()
