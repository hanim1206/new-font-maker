// 줄기 시험판 11,172자 데이터(🐢 P1 p27) → 906자 밖 글자만 굵기마다 gzip 한 파일(src-next/stemLab/data/full/avg-<굵기>-rest.bin).
// `node scripts/stem-lab-artifact/restData.mjs <stemlab-11172 폴더> [--base]` (avg-<굵기>.json.gz 아홉 개)
// --base: 화면 906자(data/avg-<굵기>.json)도 새 판으로 바꿈(화면 = 폰트). 없으면 906자는 옛 값 그대로.
// 906자는 화면과 같게 data/avg-<굵기>.json 것을 그대로 쓴다(새 판과 다른 글자는 알리기만, 12-16: 100 화 홥 홰 홴 회 · 300 최 짧은기둥 끝 몇 u). fail = 칸 하나라도 3u 넘는 글자(잰 모양 그대로 넣고 목록만).
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync, constants } from 'node:zlib'
const src = process.argv[2]
const withBase = process.argv.includes('--base')
if (!src) throw new Error('폴더를 주세요')
for (const w of [100, 200, 300, 400, 500, 600, 700, 800, 900]) {
  const full = JSON.parse(gunzipSync(readFileSync(`${src}/avg-${w}.json.gz`)).toString('utf8'))
  const base = JSON.parse(readFileSync(`src-next/stemLab/data/avg-${w}.json`, 'utf8'))
  if (JSON.stringify(full.nm) !== JSON.stringify(base.nm) || JSON.stringify(full.tg) !== JSON.stringify(base.tg)) throw new Error(`${w}: nm · tg 다름`)
  const g = {}
  let changed = 0
  for (const [c, v] of Object.entries(full.g)) {
    if (c in base.g) { if (JSON.stringify(base.g[c]) !== JSON.stringify(v)) { changed++; if (withBase) base.g[c] = v } }
    else g[c] = v
  }
  const out = gzipSync(JSON.stringify({ nm: full.nm, tg: full.tg, fail: full.fail, g }), { level: constants.Z_BEST_COMPRESSION })
  writeFileSync(`src-next/stemLab/data/full/avg-${w}-rest.bin`, out)
  if (withBase && changed) writeFileSync(`src-next/stemLab/data/avg-${w}.json`, JSON.stringify(base))
  console.log(w, '나머지', Object.keys(g).length, out.length, '· 906자 중 새 판과 다름', changed, withBase ? '(바꿈)' : '(옛 값 씀)')
}
