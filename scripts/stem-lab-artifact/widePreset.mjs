// 넓힌 프리셋(카카오 작은글씨 · 라인 시드 · IBM 플렉스까지 섞은 평균) → 시험판 자료. 지금 프리셋(data/avg-* · data/full)은 읽기만 하고 고치지 않는다.
// `node scripts/stem-lab-artifact/widePreset.mjs <avg-<굵기>.json[.gz] 폴더> [--out src-next/stemLab/data/wide]`
// 일부 글자만 와도 된다. 새 값을 쓰는 글자 = 아홉 굵기에 모두 있고 · fail이 아니고 · 꼴이 성한 글자. 나머지는 지금 값을 아홉 굵기 통째로 쓴다(한 글자가 굵기 사이에서 두 평균을 오가지 않게).
// 나온 것: avg-<굵기>.json(화면 906자) · full/avg-<굵기>-rest.bin(나머지) · meta.json(지금 값을 쓴 글자와 까닭 · 굵기별 줄기 두께).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'

const src = process.argv[2]
if (!src) throw new Error('avg-<굵기>.json[.gz]가 있는 폴더를 주세요')
const outAt = process.argv.indexOf('--out')
const out = outAt > 0 ? process.argv[outAt + 1] : 'src-next/stemLab/data/wide'
const NOW = 'src-next/stemLab/data'
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900]
const t0 = Date.now()

const readNew = (w) => {
  const p = `${src}/avg-${w}.json`
  if (existsSync(`${p}.gz`)) return JSON.parse(gunzipSync(readFileSync(`${p}.gz`)).toString('utf8'))
  if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
  throw new Error(`${w}: avg-${w}.json(.gz)이 없음`)
}
const isRing = (s) => Array.isArray(s[3])
const num = (v) => typeof v === 'number' && Number.isFinite(v)
/** 줄기 하나가 성한가: 점 둘 넘게 · 숫자 · 글자틀 안(−200~1200u) · 두께 0 넘음 */
const sane = (s) => Array.isArray(s) && Array.isArray(s[2]) && s[2].length >= 4 && s[2].length % 2 === 0 && s[2].every((v) => num(v) && v > -200 && v < 1200)
  && (isRing(s) ? s[3].length === s[2].length / 2 && s[3].every((v) => num(v) && v > 0) : num(s[3]) && s[3] > 0 && num(s[4]) && num(s[5]))
const shape = (list) => JSON.stringify(list.map((s) => [s[0], s[1], s[2].length, isRing(s)]))

const now = {}, neu = {}
for (const w of WEIGHTS) {
  const base = JSON.parse(readFileSync(`${NOW}/avg-${w}.json`, 'utf8'))
  const rest = JSON.parse(gunzipSync(readFileSync(`${NOW}/full/avg-${w}-rest.bin`)).toString('utf8'))
  now[w] = { base, rest }
  const f = readNew(w)
  // 이름 · 자리 번호를 지금 파일의 차례로 바꿈
  const mapOf = (from, to) => from.map((x) => to.indexOf(x))
  const nm = mapOf(f.nm, base.nm), tg = mapOf(f.tg, base.tg)
  const g = {}
  for (const [c, list] of Object.entries(f.g)) g[c] = list.map((s) => { const x = [...s], k = isRing(s) ? 5 : 8; x[1] = nm[s[1]]; x[k] = tg[s[k]]; return x })
  neu[w] = { g, fail: new Set(f.fail ?? []) }
}

// ㅎ ㅊ 꼭지는 눕힌다(하니무스 2026-12-27). 선 꼭지를 가진 폰트가 섞인 평균은 비스듬히 남는 글자가 있어(흏 흖 휓 …) 가운데 높이와 너비는 두고 수평으로 편다.
const TILT = Math.tan((1 * Math.PI) / 180)
const leveled = new Set()
for (const w of WEIGHTS) {
  const tick = now[w].base.nm.indexOf('꼭지')
  for (const [c, list] of Object.entries(neu[w].g)) for (const s of list) {
    if (s[1] !== tick || isRing(s)) continue
    const p = s[2], n = p.length
    if (Math.abs(p[n - 1] - p[1]) <= TILT * Math.abs(p[n - 2] - p[0])) continue
    // 아예 선 꼭지(세로가 더 긺)는 편다고 될 일이 아님 → 지금 값을 쓰게 fail로
    if (Math.abs(p[n - 1] - p[1]) > Math.abs(p[n - 2] - p[0])) { neu[w].fail.add(c); continue }
    const y = Math.round((p[1] + p[n - 1]) / 2)
    s[2] = p.map((v, i) => (i % 2 ? y : v))
    leveled.add(c)
  }
}

const nowFail = new Set(now[400].rest.fail)
const all = [...new Set([...Object.keys(now[400].base.g), ...Object.keys(now[400].rest.g), ...Object.keys(neu[400].g)])]
const why = { missing: [], fail: [], broken: [], bent: [] }
/** 줄기 처음 → 끝 방향(도) */
const dir = (p) => (Math.atan2(p[p.length - 1] - p[1], p[p.length - 2] - p[0]) * 180) / Math.PI
/** 지금 값과 줄기 구조가 같은데 어느 곧은 줄기 방향이 6도 넘게 틀어짐 = 폰트마다 꺾인 자리가 섞인 평균(돰 쾀 받침 ㅁ 왼쪽 아래가 꺾임) */
const isBent = (c) => WEIGHTS.some((w) => {
  const old = now[w].base.g[c] ?? now[w].rest.g[c], list = neu[w].g[c]
  return old && shape(old) === shape(list) && list.some((s, i) => !isRing(s) && Math.abs(((dir(s[2]) - dir(old[i][2]) + 540) % 360) - 180) > 6)
})
const useNew = new Set(), restructured = []
for (const c of all) {
  const lists = WEIGHTS.map((w) => neu[w].g[c])
  if (lists.some((l) => !l?.length)) { why.missing.push(c); continue }
  if (WEIGHTS.some((w) => neu[w].fail.has(c))) { why.fail.push(c); continue }
  if (lists.some((l) => l.some((s) => !sane(s) || !(s[1] >= 0) || !(s[isRing(s) ? 5 : 8] >= 0))) || lists.some((l) => shape(l) !== shape(lists[0]))) { why.broken.push(c); continue }
  if (isBent(c)) { why.bent.push(c); continue }
  useNew.add(c)
  const old = now[400].base.g[c] ?? now[400].rest.g[c]
  if (old && shape(old) !== shape(lists[3])) restructured.push(c)
}
if (!useNew.size) throw new Error('새 값을 쓸 수 있는 글자가 없음')

mkdirSync(`${out}/full`, { recursive: true })
const stemT = {}
const fail = [...nowFail].filter((c) => !useNew.has(c))
for (const w of WEIGHTS) {
  const { base, rest } = now[w]
  const g906 = {}, gRest = {}
  for (const c of all) {
    const v = useNew.has(c) ? neu[w].g[c] : base.g[c] ?? rest.g[c]
    if (!v) continue
    if (c in base.g) g906[c] = v
    else gRest[c] = v
  }
  writeFileSync(`${out}/avg-${w}.json`, JSON.stringify({ nm: base.nm, tg: base.tg, g: g906 }))
  writeFileSync(`${out}/full/avg-${w}-rest.bin`, gzipSync(JSON.stringify({ nm: base.nm, tg: base.tg, fail, g: gRest }), { level: 6 }))
  // STEM_T와 같은 셈: 906자 열린 줄기 두께의 가운데 · 가장 얇은 · 가장 두꺼운
  const t = Object.values(g906).flat().filter((s) => !isRing(s)).map((s) => s[3]).sort((a, b) => a - b)
  stemT[w] = [t[Math.floor((t.length - 1) / 2)], t[0], t[t.length - 1]]
}
const syl = (c) => c >= '가' && c <= '힣'
const kept = Object.fromEntries(Object.entries(why).map(([k, v]) => [k, v.filter((c) => syl(c) && !nowFail.has(c)).sort().join('')]))
const drawable = all.filter((c) => !fail.includes(c)).filter(syl).length
const meta = { newChars: [...useNew].filter(syl).length, drawable, kept, fail: fail.filter(syl).length, jamoKept: all.filter((c) => !syl(c) && !useNew.has(c)).length, restructured: restructured.sort().join(''), stemT }
writeFileSync(`${out}/meta.json`, JSON.stringify(meta))
console.log(`새 값 ${meta.newChars}자 · 지금 값 ${drawable - meta.newChars}자 · 폰트에 들어갈 글자 ${drawable}자(지금 ${all.filter((c) => syl(c) && !nowFail.has(c)).length}자)`)
for (const [k, label] of [['missing', '새 파일에 없음'], ['fail', '새 값이 통과 못 함'], ['broken', '꼴이 깨짐 · 굵기마다 줄기 다름'], ['bent', '줄기 방향이 틀어짐']]) console.log(`  지금 값 까닭 · ${label}: ${[...kept[k]].length}자 ${kept[k].slice(0, 20)}`)
console.log(`  낱자(ㄱ ㅏ …) 지금 값 ${meta.jamoKept}자`)
console.log(`  지금과 줄기 구조가 다른 새 글자 ${restructured.length}자 ${meta.restructured.slice(0, 20)}`)
console.log('  줄기 두께', JSON.stringify(stemT), `· ${((Date.now() - t0) / 1000).toFixed(1)}초`)
if (leveled.size) console.log(`  수평으로 편 꼭지 ${leveled.size}자: ${[...leveled].sort().join('')}`)
