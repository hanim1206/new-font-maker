// 판 그리기: plate.json(줄기 · 붓 · 숫자)과 겹침 그림(png)을 단계마다 보여 준다
const COLORS = ['#e23a3a', '#2e6cf0', '#16a05a', '#f09614', '#8b3fd9', '#0aa5b5', '#c2188b', '#7a5a12', '#3b4a6b', '#6c9a1f']
const STEPS = [
  { id: 'ref', name: '1 원본', img: 'ref.png', legend: [] },
  { id: 'tool', name: '2 도구 읽기', img: 'ref.png', fade: 0.3, tool: true, legend: 'tool' },
  { id: 'dict', name: '3 뼈대(사전 줄기)', img: 'ref.png', fade: 0.18, lines: true, legend: 'stems' },
  { id: 'nib', name: '4 붓 자국', img: 'ref.png', fade: 0.12, hulls: true, legend: 'stems' },
  { id: 'brush', name: '5 붓만', img: 'brush.png', legend: 'hold' },
  { id: 'grain', name: '6 + 결', img: 'grain.png', legend: 'hold' },
  { id: 'deco', name: '7 + 남은 조각', img: 'fin.png', marks: true, legend: 'deco' },
  { id: 'fin', name: '8 다시 그린 그림', img: 'fin.png', legend: [] },
  { id: 'play', name: '▶ 붓으로 쓰기', img: 'ref.png', fade: 0.12, play: true, legend: 'play' },
]
const NS = 'http://www.w3.org/2000/svg'
const el = (tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e }
const h = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text != null) e.textContent = text; for (const k in attrs) e.setAttribute(k, attrs[k]); return e }
let P, step = 8, glyph = -1, raf = 0
// 뼈대 = 기준선만. 들어가는 길(찍고 옆으로 옮기기)은 붓 쪽 값이라 뼈대에서 뺀다
const led = (st) => st.lead && (st.lead[0] || st.lead[1])
const bone = (st) => (led(st) ? st.line.slice(1) : st.line)

// 볼록 껍질(점 몇 개짜리)
function hullOf(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo = [], up = []
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q) }
  return lo.slice(0, -1).concat(up.slice(0, -1))
}
const dOf = (polys) => polys.map((p) => 'M' + p.map((q) => q.join(' ')).join('L') + 'Z').join('')

// 붓이 필순대로 그려 가는 움직임: 줄기마다 붓 자리(stamps)를 따라 붓 자국을 차례로 채운다
function play(svg, cells) {
  const SPEED = 1500, REST = 140 // 1초에 가는 칸 수 · 줄기 사이 쉼(ms)
  const seq = []
  for (const c of cells) for (const st of c.stems) {
    const n = st.stamps.length, loop = st.closed ? n : n - 1
    const len = []
    let acc = 0
    for (let i = 0; i < loop; i++) { const a = st.stamps[i], b = st.stamps[(i + 1) % n]; acc += Math.hypot(b[0] - a[0], b[1] - a[1]); len.push(acc) }
    seq.push({ st, len, total: acc, w: st.nib[0] / st.k, hh: st.nib[1] / st.k })
  }
  const done = el('path', { fill: '#14161a' }), cur = el('path', { fill: '#14161a' })
  const nib = el('rect', { fill: '#2e6cf0', 'fill-opacity': 0.9, stroke: '#fff', 'stroke-width': 3 })
  svg.append(done, cur, nib)
  let k = 0, t0 = performance.now(), doneD = ''
  const corners = (x, y, w, hh) => [[x - w / 2, y - hh / 2], [x + w / 2, y - hh / 2], [x + w / 2, y + hh / 2], [x - w / 2, y + hh / 2]]
  // 끌: 붓 자리에 날 각도 · 날 길이가 있으면 얇은 날을 놓는다
  const bladeAt = (x, y, ang, len, t) => { const c = Math.cos(ang) * len / 2, s2 = Math.sin(ang) * len / 2, nx = -Math.sin(ang) * t, ny = Math.cos(ang) * t; return [[x + c + nx, y + s2 + ny], [x + c - nx, y + s2 - ny], [x - c - nx, y - s2 - ny], [x - c + nx, y - s2 + ny]] }
  const bladeEl = el('polygon', { fill: '#2e6cf0', stroke: '#fff', 'stroke-width': 2, opacity: 0 })
  svg.append(bladeEl)
  const tick = (now) => {
    if (k >= seq.length) { nib.setAttribute('opacity', 0); bladeEl.setAttribute('opacity', 0); return }
    const q = seq[k], st = q.st, n = st.stamps.length
    const dist = Math.max(0, ((now - t0) / 1000) * SPEED)
    if (dist >= q.total) {
      doneD += dOf(st.hulls); done.setAttribute('d', doneD); cur.setAttribute('d', '')
      k++; t0 = now + REST; raf = requestAnimationFrame(tick); return
    }
    let i = 0
    while (i < q.len.length - 1 && q.len[i] < dist) i++
    const a = st.stamps[i], b = st.stamps[(i + 1) % n], l0 = i ? q.len[i - 1] : 0, f = (dist - l0) / Math.max(1e-6, q.len[i] - l0)
    const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, m = a[2] + (b[2] - a[2]) * f
    const isBlade = a.length > 3 && b.length > 3
    let dA = isBlade ? b[3] - a[3] : 0
    while (dA > Math.PI / 2) dA -= Math.PI
    while (dA < -Math.PI / 2) dA += Math.PI
    const ang = isBlade ? a[3] + dA * f : 0, bl = isBlade ? (a[4] + (b[4] - a[4]) * f) * m : 0
    const part = isBlade ? hullOf(bladeAt(a[0], a[1], a[3], a[4] * a[2], ((a[5] || (st.closed ? st.nib[1] / (st.k || 1) : 0)) * a[2]) / 2 || 0.6).concat(bladeAt(x, y, ang, bl, ((a[5] || (st.closed ? st.nib[1] / (st.k || 1) : 0)) * m) / 2 || 0.6))) : hullOf(corners(a[0], a[1], q.w * a[2], q.hh * a[2]).concat(corners(x, y, q.w * m, q.hh * m)))
    bladeEl.setAttribute('opacity', isBlade ? 1 : 0); nib.setAttribute('opacity', isBlade ? 0 : 1)
    if (isBlade) bladeEl.setAttribute('points', bladeAt(x, y, ang, bl, Math.max(4, ((a[5] || (st.closed ? st.nib[1] / (st.k || 1) : 0)) * m) / 2)).map((p) => p.join(',')).join(' '))
    cur.setAttribute('d', dOf(st.hulls.slice(0, i)) + dOf([part]))
    const w = q.w * m, hh = q.hh * m
    for (const [key, v] of [['x', x - w / 2], ['y', y - hh / 2], ['width', w], ['height', hh], ['rx', st.nib[2] ? Math.min(w, hh) / 2 : P.tools.nib.r * m]]) nib.setAttribute(key, v)
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}

const z0 = () => (glyph < 0 ? 2.2 : 1.2)

function chips(box, items, cur, pick) {
  box.replaceChildren(...items.map((t, i) => { const b = h('button', t.name, { class: 'chip', 'aria-pressed': String(t.v === cur) }); b.addEventListener('click', () => pick(t.v)); return b }))
}

function draw() {
  cancelAnimationFrame(raf)
  const s = STEPS[step], svg = document.getElementById('svg')
  chips(document.getElementById('steps'), STEPS.map((t, i) => ({ name: t.name, v: i })), step, (v) => { step = v; draw() })
  chips(document.getElementById('glyphs'), [{ name: '전체', v: -1 }, ...P.cells.map((c, i) => ({ name: c.ch, v: i }))], glyph, (v) => { glyph = v; draw() })
  const cells = glyph < 0 ? P.cells : [P.cells[glyph]]
  let vb = [0, 0, P.w, P.h]
  if (glyph >= 0) { const b = P.cells[glyph].box, pad = 70; vb = [b[0] - pad, b[1] - pad, b[2] - b[0] + pad * 2, b[3] - b[1] + pad * 2] }
  svg.setAttribute('viewBox', vb.join(' '))
  svg.replaceChildren()
  svg.append(el('image', { href: s.img, x: 0, y: 0, width: P.w, height: P.h, opacity: s.fade ?? 1 }))
  const fs = glyph < 0 ? 30 : 22
  for (const c of cells) c.stems.forEach((st, i) => {
    const col = COLORS[i % COLORS.length]
    if (s.hulls) svg.append(el('path', { d: st.hulls.map((p) => 'M' + p.map((q) => q.join(' ')).join('L') + 'Z').join(''), fill: col, 'fill-opacity': 0.55, stroke: col, 'stroke-width': 1.5, 'stroke-opacity': 0.9 }))
    if (s.lines || s.hulls) {
      const bl = bone(st)
      if (s.hulls && led(st)) svg.append(el('path', { d: `M${st.line[0].join(' ')}L${st.line[1].join(' ')}`, fill: 'none', stroke: '#fff', 'stroke-width': 5, 'stroke-dasharray': '6 7', 'stroke-linecap': 'round' }))
      svg.append(el('path', { d: 'M' + bl.map((q) => q.join(' ')).join('L') + (st.closed ? 'Z' : ''), fill: 'none', stroke: s.hulls ? '#14161a' : col, 'stroke-width': s.hulls ? 2.5 : 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))
      const a = bl[0]
      svg.append(el('circle', { cx: a[0], cy: a[1], r: fs * 0.62, fill: '#fff', stroke: col, 'stroke-width': 3 }))
      svg.append(el('text', { x: a[0], y: a[1] + fs * 0.34, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 700, fill: col }, String(i + 1)))
    }
  })
  if (s.tool && P.blade) {
    // 잰 끝 단면: 파랑 = 곧게 잘린 끝(선 = 읽은 날 각도), 주황 = 곧지 않은 끝
    for (const e of P.blade.ends) {
      if (glyph >= 0 && P.cells[glyph].ch !== e.ch) continue
      const th = (e.deg * Math.PI) / 180, dx = Math.cos(th) * 46, dy = -Math.sin(th) * 46
      if (e.straight) svg.append(el('path', { d: `M${e.at[0] - dx} ${e.at[1] - dy}L${e.at[0] + dx} ${e.at[1] + dy}`, stroke: '#1f5fe0', 'stroke-width': 7, 'stroke-linecap': 'butt', fill: 'none' }))
      svg.append(el('circle', { cx: e.at[0], cy: e.at[1], r: 9, fill: e.straight ? '#fff' : '#e8730c', stroke: e.straight ? '#1f5fe0' : '#fff', 'stroke-width': 3 }))
    }
  }
  if (s.tool) {
    // 뼈대를 잡기 전에 윤곽의 굵기에서 읽은 붓(가로로 긴 잉크의 세로 폭 · 세로로 긴 잉크의 가로 폭의 가운데값)
    const n = P.nib0, z = glyph < 0 ? 2.2 : 1.2, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2
    const chisel = P.blade && P.blade.kind === '끌', bh = chisel ? 12 : n.h * z
    svg.append(el('rect', { x: cx - (n.w * z) / 2, y: cy - bh / 2, width: n.w * z, height: bh, rx: chisel ? 0 : n.r * z, fill: '#2e6cf0', 'fill-opacity': 0.85, stroke: '#fff', 'stroke-width': 4 }))
    svg.append(el('text', { x: cx, y: cy + (n.h * z) / 2 + 46, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 700, fill: '#2e6cf0', stroke: '#fff', 'stroke-width': 6, 'paint-order': 'stroke' }, chisel ? `끌(납작한 날) · 날 길이 ${Math.max(n.w, n.h)} 고정 · 굵기는 날을 돌려 만듦` : `${P.blade ? P.blade.kind : '붓'} 가로 ${n.w} · 세로 ${n.h} · 귀 굴림 ${P.blade && P.blade.round ? '약 ' + P.blade.round : n.r}`))
    for (const c of cells) { const b = c.box; svg.append(el('rect', { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], fill: 'none', stroke: '#9aa1ad', 'stroke-width': 2, 'stroke-dasharray': '10 8' })) }
  }
  if (s.marks) for (const c of cells) for (const d of c.decos) svg.append(el('circle', { cx: d.at[0], cy: d.at[1], r: Math.max(26, Math.sqrt(d.area) * 2.2), fill: 'none', stroke: d.sign > 0 ? '#16a05a' : '#f09614', 'stroke-width': 4 }))

  if (s.play) play(svg, cells)

  const lg = document.getElementById('legend')
  const item = (col, text) => { const sp = h('span'); const i = h('i'); i.style.background = col; sp.append(i, text); return sp }
  if (s.legend === 'ov') lg.replaceChildren(item('#ceced4', '맞음'), item('#e23a3a', '원본에만'), item('#2e6cf0', '붓 그림에만'))
  else if (s.legend === 'deco') lg.replaceChildren(item('#ceced4', '맞음'), item('#16a05a', '장식 더함'), item('#f09614', '장식 뺌'), item('#e23a3a', '남은 어긋남'))
  else if (s.legend === 'stems') lg.replaceChildren(h('span', '번호 = 필순(첫닿자 → 홀자 → 받침, 자소 안은 줄기 사전 차례). 뼈대는 기준선만 둔다. 흰 점선 = 붓이 들어가는 길(찍고 옆으로 옮긴 뒤 긋기, 붓 쪽 값).'))
  else if (s.legend === 'play') lg.replaceChildren(h('span', '첫닿자 → 홀자 → 받침, 자소 안은 줄기 사전 필순대로, 읽어 낸 붓 하나로 긋는다(결 · 장식 없이 붓만). 단추를 다시 누르면 처음부터.'))
  else if (s.legend === 'stems' && false) lg.replaceChildren()
  else if (s.legend === 'hold') lg.replaceChildren(h('span', '그림을 누르고 있는 동안 원본이 보인다. 떼면 다시 그린 그림.'))
  else if (s.legend === 'tool') lg.replaceChildren(h('span', (P.blade ? `도구 종류 = ${P.blade.kind}: 열린 끝 ${P.blade.of}곳의 단면(끝선)을 재니 ${P.blade.straight}곳이 곧게 잘려 있고, 그 끝의 귀는 끝선보다 ${P.blade.short ?? 0}칸 짧다(곧게 잘리고 귀가 각지면 끌, 곧게 잘리고 귀가 둥글면 납작붓, 곧지 않으면 둥근 붓). 파란 선 = 그 끝에서 읽은 날 각도, 주황 점 = 곧지 않은 끝. ` : '') + `굵기는 윤곽에서 먼저 읽는다(붓 그림은 ${z0()}배). 점선 = 글자 칸.`))
  else lg.replaceChildren()

  document.getElementById('stemTitle').textContent = glyph < 0 ? '줄기 (글자를 고르면 그 글자만)' : `「${P.cells[glyph].ch}」 줄기 ${P.cells[glyph].stems.length}개` + (P.cells[glyph].variant ? ` · 다른 꼴: ${P.cells[glyph].variant}` : '')
  const tb = document.getElementById('stems')
  const head = h('tr'); for (const t of ['글자', '필순', '자소', '줄기', '붓', '일치(붓/결/장식)']) head.append(h('th', t))
  tb.replaceChildren(head)
  for (const c of cells) c.stems.forEach((st, i) => {
    const tr = h('tr')
    const n = h('td'); const dot = h('i'); dot.style.background = COLORS[i % COLORS.length]; n.append(dot, String(i + 1))
    tr.append(h('td', i === 0 ? c.ch : ''), n, h('td', st.jamo), h('td', st.name), h('td', `${Math.round(st.nib[0])} × ${Math.round(st.nib[1])}${st.nib[2] ? ' 둥근 붓' : ''}`), h('td', i === 0 ? c.iou.map((v) => v.toFixed(1)).join(' / ') : ''))
    tb.append(tr)
  })
  const dt = document.getElementById('decos')
  const nd = cells.reduce((a, c) => a + c.decos.length, 0)
  document.getElementById('decoTitle').textContent = `장식 ${nd}개 (붓으로 설명 안 되는 덩어리, 넓이 ${P.area}칸 이상)`
  const dh = h('tr'); for (const t of ['글자', '자소', '줄기', '어디', '더함/뺌', '넓이']) dh.append(h('th', t))
  dt.replaceChildren(dh)
  for (const c of cells) for (const d of c.decos) { const tr = h('tr'); tr.append(h('td', c.ch), h('td', d.jamo), h('td', d.stem), h('td', d.part), h('td', d.sign > 0 ? '더함' : '뺌'), h('td', String(d.area))); dt.append(tr) }
}

fetch('plate.json').then((r) => r.json()).then((p) => {
  // 필순: 첫닿자 → 홀자 → 받침, 자소 안은 줄기 사전 차례(n). 꾸러미는 첫닿자 · 받침 · 홀자 차례로 들어 있어 여기서 다시 세운다
  for (const c of p.cells) c.stems.sort((a, b) => a.n - b.n)
  // 고리는 꼭대기에서 시작해 왼쪽으로 돈다(붓글씨 ㅇ). 꾸러미는 오른쪽에서 시작해 아래로 도는 차례라 돌려 놓는다
  for (const c of p.cells) for (const st of c.stems) if (st.closed) {
    const turn = (arr, shift) => { const n = arr.length, s0 = Math.round((n * 3) / 4); return arr.map((_, j) => arr[(((s0 - j - shift) % n) + n) % n]) }
    st.stamps = turn(st.stamps, 0); st.hulls = turn(st.hulls, 1); st.line = turn(st.line, 0)
  }
  P = p
  const rows = [['붓만', p.total[0]], ['+ 결', p.total[1]], [`+ 남은 조각 ${p.nDeco}개(믿을 값 아님)`, p.total[2]]]
  const lo = 90
  document.getElementById('bars').replaceChildren(...rows.map(([name, v]) => {
    const row = h('div', null, { class: 'bar' }), tr = h('div', null, { class: 'track' }), f = h('div', null, { class: 'fill' }), g = h('div', null, { class: 'goal' })
    f.style.width = ((v - lo) / (100 - lo)) * 100 + '%'; g.style.left = ((99.5 - lo) / (100 - lo)) * 100 + '%'
    tr.append(f, g); row.append(h('span', name), tr, h('b', v.toFixed(1) + '%')); return row
  }))
  document.getElementById('barNote').textContent = `막대는 90%에서 시작. 결 = 붓 윤곽 ±${p.band}칸(원본 그림 한 칸쯤) 안에서 가장자리 맞춤.`
  const n = p.tools.nib
  document.getElementById('nib').replaceChildren(...[['가로', n.w], ['세로', n.h], ['모서리 굴림', n.r], ['각도°', n.ang]].map(([k, v]) => { const d = h('div'); d.append(h('b', String(v)), h('span', k)); return d }))
  const owns = p.cells.flatMap((c) => c.stems.filter((q) => q.own).map((q) => `${c.ch} ${q.name}: ${q.own}`))
  document.getElementById('kinds').textContent = (owns.length ? `사전과 다르게 쓴 획 ${owns.length}곳 — ${owns.join(' / ')}. ` : '') + (p.blade ? `도구 종류: ${p.blade.kind}(곧게 잘린 끝 ${p.blade.straight} / 열린 끝 ${p.blade.of}, 날 각도는 끝마다 읽음). ` : '') + `뼈대 전 첫 읽기 ${p.nib0.w} × ${p.nib0.h} · 굴림 ${p.nib0.r} → 줄기를 맞춘 뒤 위 값. ` + '줄기 종류별 붓 배수(가로 · 세로): ' + Object.entries(p.tools.kinds).map(([k, v]) => `${k} ${v[0].toFixed(2)} · ${v[1].toFixed(2)}`).join(' / ') + (p.tools.ringEll ? ' / 고리는 둥근 붓' : '')
  draw()
})

// 그림을 누르고 있는 동안만 원본(하니무스 12-22: 슬라이더 · 차이 색 대신)
{
  const fig = document.querySelector('.fig'), svgEl = document.getElementById('svg')
  let holdEl = null
  const off = () => { if (holdEl) { holdEl.remove(); holdEl = null } }
  fig.addEventListener('pointerdown', () => {
    if (!P || holdEl) return
    holdEl = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    const vb = svgEl.viewBox.baseVal
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.setAttribute('x', vb.x); r.setAttribute('y', vb.y); r.setAttribute('width', vb.width); r.setAttribute('height', vb.height); r.setAttribute('fill', '#fff')
    const im = document.createElementNS('http://www.w3.org/2000/svg', 'image'); im.setAttribute('href', (typeof BASE === 'string' ? BASE : '') + 'ref.png'); im.setAttribute('x', 0); im.setAttribute('y', 0); im.setAttribute('width', P.w); im.setAttribute('height', P.h)
    holdEl.append(r, im); svgEl.append(holdEl)
  })
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) fig.addEventListener(ev, off)
  document.addEventListener('dragstart', (e) => e.preventDefault())
}
