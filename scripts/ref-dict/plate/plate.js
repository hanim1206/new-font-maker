// 판 그리기: plate.json(줄기 · 붓 · 숫자)과 겹침 그림(png)을 단계마다 보여 준다
const COLORS = ['#e23a3a', '#2e6cf0', '#16a05a', '#f09614', '#8b3fd9', '#0aa5b5', '#c2188b', '#7a5a12', '#3b4a6b', '#6c9a1f']
const STEPS = [
  { id: 'ref', name: '1 원본', img: 'ref.png', legend: [] },
  { id: 'tool', name: '2 도구 읽기', img: 'ref.png', fade: 0.3, tool: true, legend: 'tool' },
  { id: 'dict', name: '3 사전 줄기', img: 'ref.png', fade: 0.18, lines: true, legend: 'stems' },
  { id: 'nib', name: '4 붓 자국', img: 'ref.png', fade: 0.12, hulls: true, legend: 'stems' },
  { id: 'brush', name: '5 붓만', img: 'ov_brush.png', legend: 'ov' },
  { id: 'grain', name: '6 + 결', img: 'ov_grain.png', legend: 'ov' },
  { id: 'deco', name: '7 + 장식', img: 'ov_fin.png', marks: true, legend: 'deco' },
  { id: 'fin', name: '8 다시 그린 그림', img: 'fin.png', legend: [] },
]
const NS = 'http://www.w3.org/2000/svg'
const el = (tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e }
const h = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text != null) e.textContent = text; for (const k in attrs) e.setAttribute(k, attrs[k]); return e }
let P, step = 3, glyph = -1

const z0 = () => (glyph < 0 ? 2.2 : 1.2)

function chips(box, items, cur, pick) {
  box.replaceChildren(...items.map((t, i) => { const b = h('button', t.name, { class: 'chip', 'aria-pressed': String(t.v === cur) }); b.addEventListener('click', () => pick(t.v)); return b }))
}

function draw() {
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
      svg.append(el('path', { d: 'M' + st.line.map((q) => q.join(' ')).join('L') + (st.closed ? 'Z' : ''), fill: 'none', stroke: s.hulls ? '#14161a' : col, 'stroke-width': s.hulls ? 2.5 : 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))
      const a = st.line[0]
      svg.append(el('circle', { cx: a[0], cy: a[1], r: fs * 0.62, fill: '#fff', stroke: col, 'stroke-width': 3 }))
      svg.append(el('text', { x: a[0], y: a[1] + fs * 0.34, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 700, fill: col }, String(i + 1)))
    }
  })
  if (s.tool) {
    // 뼈대를 잡기 전에 윤곽의 굵기에서 읽은 붓(가로로 긴 잉크의 세로 폭 · 세로로 긴 잉크의 가로 폭의 가운데값)
    const n = P.nib0, z = glyph < 0 ? 2.2 : 1.2, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2
    svg.append(el('rect', { x: cx - (n.w * z) / 2, y: cy - (n.h * z) / 2, width: n.w * z, height: n.h * z, rx: n.r * z, fill: '#2e6cf0', 'fill-opacity': 0.85, stroke: '#fff', 'stroke-width': 4 }))
    svg.append(el('text', { x: cx, y: cy + (n.h * z) / 2 + 46, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 700, fill: '#2e6cf0', stroke: '#fff', 'stroke-width': 6, 'paint-order': 'stroke' }, `납작붓 가로 ${n.w} · 세로 ${n.h} · 굴림 ${n.r}`))
    for (const c of cells) { const b = c.box; svg.append(el('rect', { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], fill: 'none', stroke: '#9aa1ad', 'stroke-width': 2, 'stroke-dasharray': '10 8' })) }
  }
  if (s.marks) for (const c of cells) for (const d of c.decos) svg.append(el('circle', { cx: d.at[0], cy: d.at[1], r: Math.max(26, Math.sqrt(d.area) * 2.2), fill: 'none', stroke: d.sign > 0 ? '#16a05a' : '#f09614', 'stroke-width': 4 }))

  const lg = document.getElementById('legend')
  const item = (col, text) => { const sp = h('span'); const i = h('i'); i.style.background = col; sp.append(i, text); return sp }
  if (s.legend === 'ov') lg.replaceChildren(item('#ceced4', '맞음'), item('#e23a3a', '원본에만'), item('#2e6cf0', '붓 그림에만'))
  else if (s.legend === 'deco') lg.replaceChildren(item('#ceced4', '맞음'), item('#16a05a', '장식 더함'), item('#f09614', '장식 뺌'), item('#e23a3a', '남은 어긋남'))
  else if (s.legend === 'stems') lg.replaceChildren(h('span', '번호 = 필순(줄기 머리 자리). 아래 줄기 표와 같은 색 · 번호.'))
  else if (s.legend === 'tool') lg.replaceChildren(h('span', `뼈대를 잡기 전에 윤곽의 굵기만으로 읽은 붓(${z0()}배로 키워 그림). 점선 = 글자 칸. 이 붓으로 사전 줄기를 그어 가며 자리를 맞춘다.`))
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
  P = p
  const rows = [['붓만', p.total[0]], ['+ 결', p.total[1]], [`+ 장식 ${p.nDeco}개`, p.total[2]]]
  const lo = 90
  document.getElementById('bars').replaceChildren(...rows.map(([name, v]) => {
    const row = h('div', null, { class: 'bar' }), tr = h('div', null, { class: 'track' }), f = h('div', null, { class: 'fill' }), g = h('div', null, { class: 'goal' })
    f.style.width = ((v - lo) / (100 - lo)) * 100 + '%'; g.style.left = ((99.5 - lo) / (100 - lo)) * 100 + '%'
    tr.append(f, g); row.append(h('span', name), tr, h('b', v.toFixed(1) + '%')); return row
  }))
  document.getElementById('barNote').textContent = `막대는 90%에서 시작. 결 = 붓 윤곽 ±${p.band}칸(원본 그림 한 칸쯤) 안에서 가장자리 맞춤.`
  const n = p.tools.nib
  document.getElementById('nib').replaceChildren(...[['가로', n.w], ['세로', n.h], ['모서리 굴림', n.r], ['각도°', n.ang]].map(([k, v]) => { const d = h('div'); d.append(h('b', String(v)), h('span', k)); return d }))
  document.getElementById('kinds').textContent = `뼈대 전 첫 읽기 ${p.nib0.w} × ${p.nib0.h} · 굴림 ${p.nib0.r} → 줄기를 맞춘 뒤 위 값. ` + '줄기 종류별 붓 배수(가로 · 세로): ' + Object.entries(p.tools.kinds).map(([k, v]) => `${k} ${v[0].toFixed(2)} · ${v[1].toFixed(2)}`).join(' / ') + (p.tools.ringEll ? ' / 고리는 둥근 붓' : '')
  draw()
})
