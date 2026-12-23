import { writeFile } from 'node:fs/promises'
import { ARKO } from '../../src-next/stemCompose/arko'
import { compose } from '../../src-next/stemCompose/rules'
import { toStems } from '../../src-next/stemCompose/toStems'
import { drawStems } from '../../src-next/stemEngine/draw'

/** 세우기 → 줄기 엔진 잉크를 폰트 꼴 칸으로 적는다(파이썬 식과 대조용). npx vite-node scripts/stem-compose/inkDump.ts <출력.json> <나머지> <나눔> */
const [out, part, parts] = [process.argv[2], Number(process.argv[3] ?? 0), Number(process.argv[4] ?? 1)]
const H = ARKO.values.height, res: Record<string, unknown> = {}
let ms = 0
for (let i = part; i < 11172; i += parts) {
  const ch = String.fromCharCode(0xac00 + i)
  try {
    const t0 = performance.now(), g = compose(ch, ARKO), ink = drawStems(toStems(g, H, { height: 1, top: 0 })).ink
    ms += performance.now() - t0
    res[ch] = [+g.t.toFixed(3), g.width, ink.map((p) => p.map((r) => r.map(([x, y]) => [+(x * H).toFixed(2), +(y * H).toFixed(2)]))), g.strokes.length]
  } catch (e) { res[ch] = ['ERR', String(e)] }
}
await writeFile(out, JSON.stringify(res))
console.log(part, Object.keys(res).length, Object.values(res).filter((v) => (v as unknown[])[0] === 'ERR').length, 'ms/자', (ms / Object.keys(res).length).toFixed(2))
