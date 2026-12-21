// 시험: node로 예시 그림을 돌려 일치율과 견줌 그림(ppm)을 낸다
import { readFileSync, writeFileSync } from 'node:fs'
import { analyze } from '../../src-next/refLab/analyze'
import { grayOf } from '../../src-next/refLab/image'

const [, , outDir, ...files] = process.argv
for (const f of files) {
  const buf = readFileSync(f)
  const w = buf.readUInt32LE(0), h = buf.readUInt32LE(4)
  const g = grayOf(w, h, new Uint8Array(buf.buffer, buf.byteOffset + 8, w * h), 1)
  const t = Date.now()
  const a = analyze(g)
  const name = f.split('/').pop()!.replace('.gray', '')
  const pct = (v: number) => (v * 100).toFixed(1)
  console.log(name, `${a.ref.w}x${a.ref.h}`, 'stems', a.stems.length, 'IoU 엔진', pct(a.matchEngine.iou), '덧그림', pct(a.matchFull.iou), 'F1', pct(a.matchFull.f1), `${Date.now() - t}ms`, JSON.stringify(a.ms))
  const { w: W, h: H } = a.ref
  if (process.env.DUMP) for (const s of a.stems) console.log(s.id, s.closed ? 'ring' : s.straight ? 'st' : 'cv', s.pts.length, s.pts[0].map(Math.round), s.pts[s.pts.length - 1].map(Math.round), 'w', Math.round(Math.min(...s.widths)), Math.round(Math.max(...s.widths)), s.ends.map((e) => `${e.kind}${e.to ?? ''}:${Math.round(e.dL)},${Math.round(e.dR)},r${Math.round(e.round)}`).join(' '))
  const rgb = Buffer.alloc(W * H * 3)
  for (let i = 0; i < W * H; i++) {
    const r = a.ref.d[i], o = a.oursFull.d[i]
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
