// 프리셋 비교 판(지금 ↔ 새) 빌드: `node scripts/preset-compare-artifact/build.mjs [출력 폴더]`. 먼저 scripts/stem-lab-artifact/widePreset.mjs로 새 프리셋 자료를 만든다.
// 글자 = 자주 쓰는 2,350자(KS X 1001) 가운데 폰트에 들어가는 것 + 화면 906자. 굵기마다 data/now-<굵기>.json · data/wide-<굵기>.json, 견줌 표 data/info.json.
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
const repo = process.cwd()
const out = process.argv[2] ?? '/home/user/pc-dist'
// 시험판 코드가 끌고 오는 글자 자료 조각은 안 쓰니 뺀다(여기서는 data/를 읽음)
const dropData = { name: 'drop-data', generateBundle(_, bundle) { for (const f of Object.keys(bundle)) if (/avg-\d+/.test(f)) delete bundle[f] } }
await build({
  configFile: false, root: repo + '/scripts/preset-compare-artifact', base: './',
  plugins: [react(), dropData],
  resolve: { alias: { '@': repo + '/src-next' } },
  worker: { format: 'es' },
  build: { outDir: out, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  logLevel: 'warn',
})

const D = 'src-next/stemLab/data'
const euc = new TextDecoder('euc-kr')
const ks = new Set()
for (let a = 0xb0; a <= 0xc8; a++) for (let b = 0xa1; b <= 0xfe; b++) ks.add(euc.decode(new Uint8Array([a, b])))
const read = (dir, w) => {
  const base = JSON.parse(readFileSync(`${dir}/avg-${w}.json`, 'utf8'))
  const rest = JSON.parse(gunzipSync(readFileSync(`${dir}/full/avg-${w}-rest.bin`)).toString('utf8'))
  return { base, g: { ...rest.g, ...base.g }, fail: new Set(rest.fail), first: new Set(Object.keys(base.g)) }
}
const meta = JSON.parse(readFileSync(`${D}/wide/meta.json`, 'utf8'))
const kept = new Set([...meta.kept.missing, ...meta.kept.fail, ...meta.kept.broken])
const isSyl = (c) => c >= '가' && c <= '힣'
/** 두 줄기 목록이 얼마나 다른가(u): 줄기마다 점 사이 거리 평균 + 두께 차이 반. 구조가 다르면 가장 가까운 점까지 */
const pts = (list) => list.flatMap((s) => { const o = []; for (let i = 0; i < s[2].length; i += 2) o.push([s[2][i], s[2][i + 1], Array.isArray(s[3]) ? s[3][i / 2] : s[3]]); return o })
const near = (A, B) => A.reduce((t, p) => t + Math.min(...B.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) + Math.abs(p[2] - q[2]) / 2)), 0) / A.length
const diffOf = (a, b) => {
  const A = pts(a), B = pts(b)
  const same = a.length === b.length && a.every((s, i) => s[1] === b[i][1] && s[2].length === b[i][2].length)
  return same ? A.reduce((t, p, i) => t + Math.hypot(p[0] - B[i][0], p[1] - B[i][1]) + Math.abs(p[2] - B[i][2]) / 2, 0) / A.length : (near(A, B) + near(B, A)) / 2
}
mkdirSync(`${out}/data`, { recursive: true })
const top = {}
for (const w of [100, 200, 300, 400, 500, 600, 700, 800, 900]) {
  const now = read(D, w), wide = read(`${D}/wide`, w)
  const chars = Object.keys(wide.g).filter((c) => isSyl(c) && (ks.has(c) || now.first.has(c)) && !wide.fail.has(c))
  for (const [name, set] of [['now', now], ['wide', wide]]) {
    writeFileSync(`${out}/data/${name}-${w}.json`, JSON.stringify({ nm: set.base.nm, tg: set.base.tg, g: Object.fromEntries(chars.filter((c) => set.g[c]).map((c) => [c, set.g[c]])) }))
  }
  top[w] = chars.filter((c) => !kept.has(c) && now.g[c]).map((c) => [c, +diffOf(now.g[c], wide.g[c]).toFixed(1)]).sort((a, b) => b[1] - a[1]).slice(0, 60)
}
const shown = Object.keys(JSON.parse(readFileSync(`${out}/data/wide-400.json`, 'utf8')).g)
writeFileSync(`${out}/data/info.json`, JSON.stringify({ newChars: meta.newChars, drawable: meta.drawable, stemT: meta.stemT, kept: shown.filter((c) => kept.has(c)).join(''), top }))
console.log(`built · 판에 든 글자 ${shown.length}자 · 그중 지금 값 ${shown.filter((c) => kept.has(c)).length}자`)
