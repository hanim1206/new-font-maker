// 시험: node로 그림 하나를 돌려 일치율과 겹침 그림(ppm)을 낸다
//   node run.cjs <그림.gray> <글자> <출력 폴더>
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { grayOf } from '../../src-next/refDict/image'
import { Dict } from '../../src-next/refDict/dict'
import type { AvgFile } from '../../src-next/refDict/dict'
import { analyzeText, cellMask, guessNib, prepare, totalIou } from '../../src-next/refDict/analyze'
import { cellsOf } from '../../src-next/refDict/cells'
import { recognize } from '../../src-next/refDict/recognize'
import { centerline } from '../../src-next/refDict/model'
import { recurDecos } from '../../src-next/refDict/recur'

const [, , file, text, outDir] = process.argv
if (process.env.BF) (globalThis as Record<string, unknown>).__bladeForce = true
if (process.env.BD) (globalThis as Record<string, unknown>).__bladeDbg = true
const W = process.env.WEIGHT ?? '900'
const root = new URL('../../src-next/stemLab/data/', `file://${process.env.NFM ?? process.cwd()}/scripts/ref-dict/`).pathname
const base = JSON.parse(readFileSync(`${root}avg-${W}.json`, 'utf8')) as AvgFile
const rest = JSON.parse(gunzipSync(readFileSync(`${root}full/avg-${W}-rest.bin`)).toString('utf8')) as AvgFile
const dict = new Dict([base, rest])

const buf = readFileSync(file)
const w = buf.readUInt32LE(0), h = buf.readUInt32LE(4)
const g = grayOf(w, h, new Uint8Array(buf.buffer, buf.byteOffset + 8, w * h), 1)
if (process.env.RECOG) {
  const prep = prepare(g)
  const { cells, labels } = cellsOf(prep.ref)
  const tools = { nib: guessNib(prep.ref), dyn: { flare: 0.1, flareLen: 1, flareJoin: 0 }, kinds: {} }
  const t1 = Date.now()
  for (const c of cells) console.log(recognize(dict, c, cellMask(prep.ref, labels, c, Math.round(tools.nib.w)), tools).map((x) => `${x.ch} ${(x.iou * 100).toFixed(1)}`).join('  '))
  console.log(`${Date.now() - t1}ms`)
  process.exit(0)
}
const t0 = Date.now()
const a = analyzeText(g, dict, text, { trace: (s) => console.log(s), stop: process.env.STOP })
const pct = (v: number) => (v * 100).toFixed(2)
for (const c of a.cells) console.log(c.ch, c.log.map(([n, v]) => `${n} ${pct(v)}`).join(' → '))
console.log('전체', pct(totalIou(a.cells)), `${Date.now() - t0}ms`, JSON.stringify(a.tools))
for (const c of a.cells) for (const s of c.fit.stems) console.log(c.ch, s.n, s.tag, s.name, s.closed ? `c ${s.c.map(Math.round)} r ${Math.round(s.rx)} ${Math.round(s.ry)} sq ${s.sq.toFixed(1)}` : `${s.a.map(Math.round)} → ${s.b.map(Math.round)} 휨 ${s.bend.map(Math.round)}`, 'k', s.k.toFixed(2), 'rel', s.rel.head, s.rel.tail)

const { ref } = a.prep
const rgb = Buffer.alloc(ref.w * ref.h * 3, 255)
const put = (x: number, y: number, c: number[]) => { if (x < 0 || y < 0 || x >= ref.w || y >= ref.h) return; const i = (y * ref.w + x) * 3; rgb[i] = c[0]; rgb[i + 1] = c[1]; rgb[i + 2] = c[2] }
for (const c of a.cells) {
  const f = c.fit, gr = f.grid
  for (let y = 0; y < gr.h; y++) for (let x = 0; x < gr.w; x++) {
    const r = f.ref[y * gr.w + x], o = f.cnt[y * gr.w + x] > 0
    if (!r && !o) continue
    const c = r && o ? [205, 205, 210] : r ? [230, 60, 60] : [50, 110, 240]
    const zf = Math.round(1 / gr.scale)
    for (let dy = 0; dy < zf; dy++) for (let dx = 0; dx < zf; dx++) put(x * zf + dx + gr.x0, y * zf + dy + gr.y0, c)
  }
  const cols = [[0, 0, 0], [200, 0, 120], [0, 140, 60], [200, 120, 0], [0, 90, 200], [120, 0, 200], [0, 160, 160], [140, 70, 0]]
  f.stems.forEach((s, si) => {
    const line = centerline(s)
    const n = line.length
    for (let i = 0; i < (s.closed ? n : n - 1); i++) {
      const p = line[i], q = line[(i + 1) % n], L = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]))
      for (let k = 0; k <= L; k++) { const x = Math.round(p[0] + ((q[0] - p[0]) * k) / L), y = Math.round(p[1] + ((q[1] - p[1]) * k) / L); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(x + dx, y + dy, cols[si % cols.length]) }
    }
  })
}
writeFileSync(`${outDir}/overlay.ppm`, Buffer.concat([Buffer.from(`P6 ${ref.w} ${ref.h} 255\n`), rgb]))

import { blobsOf, grainMask } from '../../src-next/refDict/deco'
const iouOf = (ms: Uint8Array[]) => { let both = 0, uni = 0; a.cells.forEach((c, k) => { const m = ms[k]; for (let i = 0; i < m.length; i++) { const r = c.fit.ref[i] > 0, o = m[i] > 0; if (r && o) both++; if (r || o) uni++ } }); return both / uni }
for (const band of [2, 3, 4, 5, 6, 8]) {
  const g1 = a.cells.map((c) => grainMask(c.fit, band))
  const line = [`결 ±${band}칸 → ${pct(iouOf(g1))}`]
  for (const area of [150, 80, 40]) {
    let nd = 0
    const g2 = a.cells.map((c, k) => { const ds = blobsOf(c.fit, g1[k], area); nd += ds.length; const m = g1[k].slice(); for (const d of ds) for (const i of d.pix) m[i] = d.sign > 0 ? 1 : 0; return m })
    line.push(`장식(넓이 ≥ ${area}) ${nd}개 → ${pct(iouOf(g2))}`)
  }
  console.log(line.join(' · '))
}

// 보는 판 재료: plate.json(줄기 · 붓 · 숫자) + layers.bin(칸마다 비트: 1 원본 · 2 붓 · 4 결 · 8 결+장식 · 16 장식 더함 · 32 장식 뺌)
import { nibFor } from '../../src-next/refDict/fit'
import { stampsOf } from '../../src-next/refDict/model'
import { strokeHulls } from '../../src-next/refDict/nib'
import { jamoOfTag } from '../../src-next/refDict/dict'
{
  const BAND = Number(process.env.BAND ?? 3), AREA = Number(process.env.AREA ?? 80)
  const lay = Buffer.alloc(ref.w * ref.h)
  const r1 = (v: number) => Math.round(v * 10) / 10
  let nDeco = 0
  const sums = { ref: 0, b: [0, 0], g: [0, 0], d: [0, 0] }
  const cellsOut = a.cells.map((c) => {
    const f = c.fit, gr = f.grid, zf = Math.round(1 / gr.scale)
    const brush = f.mask(), grain = grainMask(f, BAND)
    const decos = blobsOf(f, grain, AREA)
    const fin = grain.slice()
    const dm = new Uint8Array(fin.length)
    for (const d of decos) for (const i of d.pix) { fin[i] = d.sign > 0 ? 1 : 0; dm[i] = d.sign > 0 ? 16 : 32 }
    nDeco += decos.length
    const per = [[0, 0], [0, 0], [0, 0]]
    for (let y = 0; y < gr.h; y++) for (let x = 0; x < gr.w; x++) {
      const i = y * gr.w + x
      const rr = f.ref[i] > 0
      ;[brush, grain, fin].forEach((m, k) => { const o = m[i] > 0; if (rr && o) per[k][0]++; if (rr || o) per[k][1]++ })
      const v = (rr ? 1 : 0) | (brush[i] ? 2 : 0) | (grain[i] ? 4 : 0) | (fin[i] ? 8 : 0) | dm[i]
      if (!v) continue
      for (let dy = 0; dy < zf; dy++) for (let dx = 0; dx < zf; dx++) { const X = x * zf + dx + gr.x0, Y = y * zf + dy + gr.y0; if (X >= 0 && Y >= 0 && X < ref.w && Y < ref.h) lay[Y * ref.w + X] |= v }
    }
    per.forEach((p, k) => { const t = [sums.b, sums.g, sums.d][k]; t[0] += p[0]; t[1] += p[1] })
    return {
      ch: c.ch, variant: c.variant, box: [c.cell.x0, c.cell.y0, c.cell.x1, c.cell.y1],
      iou: per.map((p) => Math.round((p[0] / p[1]) * 10000) / 100),
      stems: f.stems.filter((s) => !s.parked).map((s) => {
        const nib = nibFor(f.tools, s.name)
        return {
          n: s.n, own: s.own ?? null, turn: s.turn ? s.turn.map((v) => Math.round((v * 180) / Math.PI)) : null, name: s.name, jamo: jamoOfTag(c.ch, s.tag), closed: s.closed, lead: s.lead.map(Math.round), k: Math.round(s.k * 100) / 100,
          nib: [r1(nib.w * s.k), r1(nib.h * s.k), nib.ell ? 1 : 0], press: s.press.map((v) => Math.round(v * 100) / 100),
          line: centerline(s).map((p) => [Math.round(p[0]), Math.round(p[1])]),
          stamps: stampsOf(s, f.tools.dyn, nib.w, nib.h).map((q) => [Math.round(q.x), Math.round(q.y), Math.round(q.m * s.k * 100) / 100, ...(q.blade ? [Math.round(q.blade[0] * 1000) / 1000, r1(q.blade[1]), ...(q.blade[2] ? [r1(q.blade[2])] : [])] : [])]),
          blade: s.blade ? s.blade.map((b) => (b === null ? null : Math.round((((Math.atan2(-Math.sin(b), Math.cos(b)) * 180) / Math.PI) % 180 + 180) % 180))) : null,
          hulls: strokeHulls(nib, stampsOf(s, f.tools.dyn, nib.w, nib.h), s.k, s.closed).map((h) => h.map((p) => [Math.round(p[0]), Math.round(p[1])])),
        }
      }),
      decos: decos.map((d) => ({ sign: d.sign, area: d.area, at: [Math.round(d.at[0]), Math.round(d.at[1])], stem: f.stems[d.stem].name, jamo: jamoOfTag(c.ch, f.stems[d.stem].tag), part: d.part })),
    }
  })
  const p2 = (t: number[]) => Math.round((t[0] / t[1]) * 10000) / 100
  writeFileSync(`${outDir}/plate.json`, JSON.stringify({ blade: { apart: a.blade.apart, kind: a.blade.kind, short: r1(a.blade.short), round: r1(a.blade.round), straight: a.blade.straight, of: a.blade.of, ends: a.blade.ends.map((e) => ({ ch: a.cells[e.cell].ch, name: e.name, end: e.end, straight: e.straight, joined: !!e.joined, deg: Math.round(e.deg), at: e.at.map(Math.round) })) }, w: ref.w, h: ref.h, band: BAND, area: AREA, tools: a.tools, total: [p2(sums.b), p2(sums.g), p2(sums.d)], nDeco, cells: cellsOut, ms: Date.now() - t0 }))
  writeFileSync(`${outDir}/layers.bin`, lay)
  console.log('판 재료', p2(sums.b), p2(sums.g), p2(sums.d), '장식', nDeco)
}

// 장식 / 결 가르기: 남은 조각이 여러 글자의 같은 자리에서 같은 꼴로 되풀이되나
{
  const rc = recurDecos(a.cells, a.tools.nib.w, Number(process.env.BAND ?? 3), Number(process.env.AREA ?? 80))
  const dn = rc.pieces.filter((q) => q.verdict === '장식').length
  console.log(`되풀이 가르기: 조각 ${rc.pieces.length} → 장식 ${dn} · 결 ${rc.pieces.length - dn} (끝 ${rc.anchors.length}곳)`)
  for (const k of rc.kinds.filter((x) => x.uses >= 2).sort((x, y) => y.uses - x.uses)) console.log(` ${k.verdict} ${k.spot} ${k.name} ${k.sign > 0 ? '더함' : '깎임'} ${k.uses}곳 / 자리 ${k.chances} · 글자 ${k.glyphs}`)
  console.log(` 한 번뿐인 꼴 ${rc.kinds.filter((x) => x.uses < 2).length} · 몸통 조각 ${rc.pieces.filter((q) => q.spot === '몸통').length}`)
}
