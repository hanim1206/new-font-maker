// 줄기 시험판 11,172자 데이터(🐢 P1 p27) → 906자 밖 글자만 굵기마다 gzip 한 파일(src-next/stemLab/data/full/avg-<굵기>-rest.bin).
// `node scripts/stem-lab-artifact/restData.mjs <stemlab-11172 폴더> [--base] [--jamo <jamo-standalone 폴더>]` (avg-<굵기>.json.gz 아홉 개)
// --base: 화면 906자(data/avg-<굵기>.json)도 새 판으로 바꿈(화면 = 폰트). 없으면 906자는 옛 값 그대로.
// 906자는 화면과 같게 data/avg-<굵기>.json 것을 그대로 쓴다(새 판과 다른 글자는 알리기만, 12-16: 100 화 홥 홰 홴 회 · 300 최 짧은기둥 끝 몇 u). fail = 칸 하나라도 3u 넘는 글자(잰 모양 그대로 넣고 목록만).
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync, constants } from 'node:zlib'
const src = process.argv[2]
const withBase = process.argv.includes('--base')
// --jamo <폴더>: 🐢가 잰 낱자 51자(U+3131~3163, avg-jamo-<굵기>.json.gz)도 나머지 파일에 넣음. fail 낱자는 넣지 않고 fail에 더함(화면 · 폰트는 빌린 모양으로 채움)
const jamoAt = process.argv.indexOf('--jamo'), jamoDir = jamoAt > 0 ? process.argv[jamoAt + 1] : null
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
  let fail = full.fail, jamoN = 0
  if (jamoDir) {
    const jf = JSON.parse(gunzipSync(readFileSync(`${jamoDir}/avg-jamo-${w}.json.gz`)).toString('utf8'))
    if (JSON.stringify(jf.nm) !== JSON.stringify(full.nm)) throw new Error(`${w}: 낱자 nm 다름`)
    // 자소 자리 번호를 음절 tg 차례로 바꿈(열린 줄기 9번째 · 고리 6번째 칸)
    const map = jf.tg.map((t) => { const i = full.tg.indexOf(t); if (i < 0) throw new Error(`${w}: 낱자 tg ${t} 없음`); return i })
    for (const [c, list] of Object.entries(jf.g)) {
      if (jf.fail.includes(c)) continue
      g[c] = list.map((st) => { const x = [...st]; const k = Array.isArray(x[3]) ? 5 : 8; x[k] = map[x[k]]; return x })
      jamoN++
    }
    fail = [...fail, ...jf.fail]
  }
  const out = gzipSync(JSON.stringify({ nm: full.nm, tg: full.tg, fail, g }), { level: constants.Z_BEST_COMPRESSION })
  writeFileSync(`src-next/stemLab/data/full/avg-${w}-rest.bin`, out)
  if (withBase && changed) writeFileSync(`src-next/stemLab/data/avg-${w}.json`, JSON.stringify(base))
  console.log(w, '나머지', Object.keys(g).length, '(낱자', jamoN, ')', out.length, '· 906자 중 새 판과 다름', changed, withBase ? '(바꿈)' : '(옛 값 씀)')
}
