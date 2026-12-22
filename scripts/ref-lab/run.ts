// 시험: node로 예시 그림을 돌려 일치율과 견줌 그림(ppm)을 낸다
import { readFileSync, writeFileSync } from 'node:fs'
import { analyze } from '../../src-next/refLab/analyze'
import { grayOf } from '../../src-next/refLab/image'
import { layoutOf, traitsOf } from '../../src-next/refLab/layout'
import { rasterize, match } from '../../src-next/refLab/raster'
if (process.env.TD) (globalThis as Record<string, unknown>).__toolDbg = { w: process.env.TD.includes('w'), e: process.env.TD.includes('e') }
if (process.env.PK) (globalThis as Record<string, unknown>).__pickDbg = true
const TEXT: Record<string, string> = { a: '선인장', b: '좋은안녕굿굿바이', c: '모닝스페셜', d: '야르쿄겹파산타', e: '해외두자는쿨하잖아요' }

const [, , outDir, ...files] = process.argv
for (const f of files) {
  const buf = readFileSync(f)
  const w = buf.readUInt32LE(0), h = buf.readUInt32LE(4)
  const g = grayOf(w, h, new Uint8Array(buf.buffer, buf.byteOffset + 8, w * h), 1)
  const t = Date.now()
  const a = analyze(g, process.env.SIG ? { sigma: Number(process.env.SIG) } : {})
  const name = f.split('/').pop()!.replace('.gray', '')
  const pct = (v: number) => (v * 100).toFixed(1)
  console.log(name, `${a.ref.w}x${a.ref.h}`, 'stems', a.stems.length, 'IoU 엔진', pct(a.matchEngine.iou), '덧그림', pct(a.matchFull.iou), '결', pct(a.matchGrain.iou), '도구', pct(a.matchTool.iou), `p${a.tool.shape} 제붓${[...a.tool.per.values()].filter((x) => x.nib).length} 꼴${a.tool.pick.cls} 각진${a.tool.pick.angular}/${a.tool.pick.of} 곧은${a.tool.flat.n} θ${a.tool.theta} ρ${a.tool.rho.toFixed(2)} L${a.tool.L.toFixed(0)} 본${a.tool.ends.length} 값 ${a.tool.counts.font}+${a.tool.counts.stem}+제${a.tool.counts.own}/${a.tool.counts.raw} err${(a.tool.err * 100).toFixed(1)}`, '도구+자국', pct(a.matchMark.iou), (a.matchMark.iou * 100).toFixed(2), `자국${a.marks.length}(본${a.markKinds.length}종 ${a.marks.filter((m) => m.kind >= 0).length}곳 · 끝${a.marks.filter((m) => m.place === 'end').length} 꺾임${a.marks.filter((m) => m.place === 'corner').length} 이음${a.marks.filter((m) => m.place === 'join').length} 몸통${a.marks.filter((m) => m.place === 'body').length})`, '다듬', pct(a.matchTrim.iou), `옛자 도구${pct(a.strict.tool)} 자국${pct(a.strict.mark)}`, `조각${a.patches.length}(+${a.patches.filter((p) => p.sign > 0).length})`, '한칸봐줌', pct(a.matchFull.iouEdge), `${Date.now() - t}ms`, process.env.ERR ? `원본만 ${a.matchFull.onlyRef} 엔진만 ${a.matchFull.onlyOurs} 둘다 ${a.matchFull.both} 가장자리1px ${edgeErr(a)}` : JSON.stringify(a.ms))
  if (process.env.SHIFT) console.log(shiftTest(a, rasterize, match))
  const { w: W, h: H } = a.ref
  const lay = layoutOf(a.ref, a.stems, TEXT[name] ?? '')
  if (process.env.LAY) { console.log(lay.syllables.map((s) => `${s.char}[${s.x0}-${s.x1}] ` + s.stems.map((id) => `${lay.tags.get(id)}:${lay.names.get(id)}`).join(',')).join('\n')); console.log(JSON.stringify(traitsOf(a.stems, lay))) }
  if (process.env.TERR) for (const [id, t] of a.tool.per) console.log(id, 'k', t.k.toFixed(2), 'err', (t.err * 100).toFixed(1), 'p', t.p.map((x) => x.toFixed(2)).join(' '), t.nib ? JSON.stringify(t.nib) : '', JSON.stringify(t.ends))
  if (process.env.DUMP) for (const s of a.stems) console.log(s.id, s.closed ? 'ring' : s.straight ? 'st' : 'cv', s.pts.length, s.pts[0].map(Math.round), s.pts[s.pts.length - 1].map(Math.round), 'w', Math.round(Math.min(...s.widths)), Math.round(Math.max(...s.widths)), s.ends.map((e) => `${e.kind}${e.to ?? ''}:${Math.round(e.dL)},${Math.round(e.dR)},r${Math.round(e.round)}`).join(' '))
  const rgb = Buffer.alloc(W * H * 3)
  for (let i = 0; i < W * H; i++) {
    const r = a.ref.d[i], o = (process.env.MK ? a.oursMark : process.env.TL ? a.oursTool : process.env.NB ? a.oursTrim : process.env.GR ? a.oursGrain : a.oursFull).d[i]
    const c = r && o ? [40, 40, 40] : r ? [230, 60, 60] : o ? [50, 110, 240] : [255, 255, 255]
    rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2]
  }
  // 중심선
  for (const s of a.stems) for (const [x, y] of s.pts) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const xx = Math.round(x) + dx, yy = Math.round(y) + dy
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue
    const i = (yy * W + xx) * 3
    const col = s.closed ? [0, 200, 120] : s.straight ? [255, 200, 0] : [255, 120, 255]
    rgb[i] = col[0]; rgb[i + 1] = col[1]; rgb[i + 2] = col[2]
  }
  writeFileSync(`${outDir}/${name}.ppm`, Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), rgb]))
}

function edgeErr(a: any): number {
  const { w, h, d } = a.ref, o = a.oursFull.d
  let n = 0
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x
    if (!!d[i] === !!o[i]) continue
    const v = d[i]
    if (d[i - 1] !== v || d[i + 1] !== v || d[i - w] !== v || d[i + w] !== v) n++
  }
  return n
}
export function shiftTest(a: any, rasterize: any, match: any): string {
  const out: string[] = []
  for (const dy of [-0.5, -0.25, 0, 0.25, 0.5]) for (const dx of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const ink = a.inkFull.map((p: any) => p.map((r: any) => r.map(([x, y]: number[]) => [x + dx / a.scale, y + dy / a.scale])))
    out.push(`${dx},${dy}:${(match(a.ref, rasterize(ink, a.scale, a.ref.w, a.ref.h)).iou * 100).toFixed(2)}`)
  }
  return out.join(' ')
}
