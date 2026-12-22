// 장식 가르기 시험: 뼈대를 아는 글자(줄기 자료)에 장식 셋과 결(무작위 조각)을 일부러 얹고, 가른 결과를 정답과 견준다
import { readFileSync, writeFileSync } from 'node:fs'
import { drawStems } from '../../src-next/stemEngine/draw'
import type { Stem } from '../../src-next/stemEngine/types'
import type { Mask } from '../../src-next/refLab/image'
import { rasterize } from '../../src-next/refLab/raster'
import { anchorsOf, sortDeco, type DecoGlyph } from '../../src-next/refLab/deco'

const [, , dataPath, outDir, charsArg] = process.argv
const file = JSON.parse(readFileSync(dataPath, 'utf8')) as { nm: string[]; tg: string[]; g: Record<string, unknown[][]> }
const U = 1000
const unpack = (s: unknown[]): Stem => {
  const [n, name, flat, t] = s as [number, number, number[], number | number[]]
  const points: [number, number][] = []
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i] / U, flat[i + 1] / U])
  if (Array.isArray(t)) { const tt = s[4] as [number, number] | 0; return { closed: true, n, tag: file.tg[s[5] as number] ?? '', name: file.nm[name], points, thickness: t.map((v) => v / U), ring: tt ? { tx: tt[0] / U, ty: tt[1] / U } : undefined } }
  const [capH, capT, head, tail, tag] = s.slice(4) as [number, number, number | null, number | null, number]
  return { closed: false, n, tag: file.tg[tag] ?? '', name: file.nm[name], points, thickness: t / U, cap: [capH / U, capT / U], rel: { head, tail } }
}
let seed = Number(process.env.SEED ?? 7)
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
const S = 480, N = 520, OFF = 20 / S
const chars = [...(charsArg ?? '가너도루므비새여죠휴강넌돌룸믑빗생영좆훟')].filter((c) => file.g[c])
type Tri = [number, number][]
// 장식 셋(틀 안 좌표, 반 두께의 배수: 첫 값 = 획이 나가는 쪽, 둘째 = 옆)
const DECO: { spot: string; name: string; sign: 1 | -1; tri: Tri }[] = [
  { spot: '머리', name: '세로줄기', sign: 1, tri: [[0, -0.9], [-1.6, -0.9], [0, -2.2]] },
  { spot: '끝', name: '가로줄기', sign: 1, tri: [[-1.5, 0.9], [0.5, 1.9], [0.1, 0.5]] },
  { spot: '끝', name: '세로줄기', sign: -1, tri: [[0.1, 1.1], [0.1, -0.1], [-1.0, 1.1]] },
]
const NOISE = Number(process.env.NOISE ?? 3)
const glyphs: DecoGlyph[] = [], truth: { deco: Mask; noise: Mask }[] = []
const shift = (m: Stem[]): Stem[] => m.map((s) => ({ ...s, points: s.points.map(([x, y]) => [x + OFF, y + OFF] as [number, number]) })) as Stem[]
for (const c of chars) {
  const stems = shift(file.g[c].map(unpack))
  const plain = rasterize(drawStems(stems).ink, S, N, N)
  const ref: Mask = { w: N, h: N, d: Uint8Array.from(plain.d) }
  const deco: Mask = { w: N, h: N, d: new Uint8Array(N * N) }, noise: Mask = { w: N, h: N, d: new Uint8Array(N * N) }
  const put = (a: { p: [number, number]; u: [number, number]; h: number }, tri: Tri, sign: 1 | -1, into: Mask, k = 1, jit = 0) => {
    const ring = tri.map(([x, y]) => { const X = (x * k + (rnd() - 0.5) * jit) * a.h, Y = (y * k + (rnd() - 0.5) * jit) * a.h; return [(a.p[0] + a.u[0] * X - a.u[1] * Y) / S, (a.p[1] + a.u[1] * X + a.u[0] * Y) / S] as [number, number] })
    const m = rasterize([[[...ring, ring[0]]]], S, N, N)
    for (let i = 0; i < N * N; i++) if (m.d[i] && (sign === 1 ? !ref.d[i] : ref.d[i])) { ref.d[i] = sign === 1 ? 1 : 0; into.d[i] = 1 }
  }
  const an = anchorsOf(c, stems, S)
  for (const a of an) for (const d of DECO) if (a.spot === d.spot && a.name === d.name) put(a, d.tri, d.sign, deco, 0.92 + rnd() * 0.16, 0.12)
  // 결: 아무 끝에나 아무 꼴 · 몸통 옆에 아무 혹
  for (let k = 0; k < NOISE; k++) {
    const a = an[Math.floor(rnd() * an.length)]
    if (!a) break
    const c0: [number, number] = [(rnd() - 0.5) * 2.4, (rnd() - 0.5) * 3]
    put(a, [0, 1, 2].map(() => [c0[0] + (rnd() - 0.5) * 2.2, c0[1] + (rnd() - 0.5) * 2.2] as [number, number]), rnd() < 0.5 ? 1 : -1, noise)
  }
  for (let k = 0; k < NOISE - 1; k++) {
    const open = stems.filter((s) => !s.closed)
    const s = open[Math.floor(rnd() * open.length)]
    if (!s) break
    const q = s.points[Math.floor(rnd() * s.points.length)], h = ((s.closed ? 0 : s.thickness) * S) / 2
    put({ p: [q[0] * S, q[1] * S], u: [1, 0], h }, [0, 1, 2].map(() => [(rnd() - 0.5) * 3.4, (rnd() - 0.5) * 3.4] as [number, number]), rnd() < 0.5 ? 1 : -1, noise)
  }
  glyphs.push({ key: c, stems, ref, plain, scale: S }); truth.push({ deco, noise })
}
const t0 = Date.now()
const { pieces, kinds, anchors } = sortDeco(glyphs)
const ms = Date.now() - t0
// 정답: 조각 칸의 절반 넘게가 장식으로 얹은 칸이면 장식
const tab = { dd: 0, dn: 0, nd: 0, nn: 0 }
const wrong = new Set<number>()
pieces.forEach((q, qi) => {
  const gi = glyphs.findIndex((g) => g.key === q.glyph)
  let d = 0
  for (const i of q.px) if (truth[gi].deco.d[i]) d++
  const isDeco = d > q.px.length / 2
  if (isDeco && q.verdict === '장식') tab.dd++; else if (isDeco) { tab.dn++; wrong.add(qi) } else if (q.verdict === '장식') { tab.nd++; wrong.add(qi) } else tab.nn++
})
console.log(`글자 ${glyphs.length} · 끝 ${anchors.length} · 조각 ${pieces.length} · ${ms}ms`)
console.log(`정답 장식 → 장식 ${tab.dd} · 결 ${tab.dn} | 정답 결 → 장식 ${tab.nd} · 결 ${tab.nn}`)
for (const k of kinds.filter((x) => x.uses >= 2).sort((a, b) => b.uses - a.uses)) console.log(` ${k.verdict} ${k.spot} ${k.name} ${k.sign > 0 ? '더함' : '깎임'} ${k.uses}곳 / 자리 ${k.chances} · 글자 ${k.glyphs}`)
console.log(` 한 번뿐인 꼴 ${kinds.filter((x) => x.uses < 2).length} · 몸통 조각 ${pieces.filter((q) => q.spot === '몸통').length}`)
// 그림: 글자마다 한 칸. 회색 = 붓 그림, 파랑 = 장식, 주황 = 결, 자주 = 틀리게 가른 조각
const COLS = Math.min(5, glyphs.length), ROWS = Math.ceil(glyphs.length / COLS)
const img = new Uint8Array(COLS * N * ROWS * N * 3).fill(255)
glyphs.forEach((g, gi) => {
  const ox = (gi % COLS) * N, oy = Math.floor(gi / COLS) * N
  const set = (i: number, c: [number, number, number]) => { const x = ox + (i % N), y = oy + Math.floor(i / N), o = (y * COLS * N + x) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2] }
  for (let i = 0; i < N * N; i++) { const x = i % N, y = Math.floor(i / N); if (x < 2 || y < 2) set(i, [150, 156, 168]); else if (g.plain.d[i] && g.ref.d[i]) set(i, [205, 209, 217]) }
  pieces.forEach((q, qi) => { if (q.glyph === g.key) for (const i of q.px) set(i, wrong.has(qi) ? [214, 36, 122] : q.verdict === '장식' ? [31, 95, 224] : [240, 130, 20]) })
})
writeFileSync(`${outDir}/deco.ppm`, Buffer.concat([Buffer.from(`P6\n${COLS * N} ${ROWS * N}\n255\n`), Buffer.from(img)]))
writeFileSync(`${outDir}/deco.json`, JSON.stringify({ glyphs: chars.join(''), anchors: anchors.length, pieces: pieces.length, table: tab, kinds: kinds.filter((x) => x.uses >= 2).map((k) => ({ ...k, cell: undefined })) }, null, 1))
