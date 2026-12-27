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
const LEAN = 2.5
/** 세로나 가로에서 벗어난 각도(도) */
const offAxis = (p) => { const x = Math.abs(p[p.length - 2] - p[0]), y = Math.abs(p[p.length - 1] - p[1]); return (Math.atan2(Math.min(x, y), Math.max(x, y)) * 180) / Math.PI }
const isBent = (c) => WEIGHTS.some((w) => {
  const old = now[w].base.g[c] ?? now[w].rest.g[c], list = neu[w].g[c]
  return old && shape(old) === shape(list) && list.some((s, i) => !isRing(s) && (Math.abs(((dir(s[2]) - dir(old[i][2]) + 540) % 360) - 180) > 6 || (offAxis(old[i][2]) < 1 && offAxis(s[2]) > LEAN)))
})
/**
 * 지금 값에서 곧은 세로 · 가로 줄기(1도 안)가 새 값에서 조금(LEAN 안) 기운 것은 가운데를 두고 바로 세운다(「숲」 받침 ㅍ 다리). 폰트마다 다리 자리가 달라 처음과 끝이 따로 평균 난 것.
 * LEAN을 넘으면 길이와 자리까지 섞여 있어(「뾈」 ㅃ 안쪽 두 다리가 붙음, 하니무스 2026-12-28) 펴지 않고 지금 값을 쓴다.
 */
const straighten = (list, old) => (old && shape(old) === shape(list) ? list.map((s, i) => {
  if (isRing(s) || offAxis(old[i][2]) >= 1 || offAxis(s[2]) < 0.3) return s
  const p = s[2], k = Math.abs(p.at(-1) - p[1]) > Math.abs(p.at(-2) - p[0]) ? 0 : 1
  const mid = Math.round((p[k] + p[p.length - 2 + k]) / 2), z = [...s]
  z[2] = p.map((v, j) => (j % 2 === k ? mid : v))
  return z
}) : list)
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

// 납작한 ㅇ ㅎ 고리가 럭비공처럼 뾰족한 것을 둥글린다(하니무스 2026-12-27). 납작한 정도가 다른 폰트를 각도별로 평균 내면 양 끝이 깎이고, 홀자가 닿는 가운데 점은 튀어나온다.
// 실제 고딕(노토 · 고딕 A1 · IBM · 나눔, 400) 고리는 |x|ⁿ + |y|ⁿ = 1 꼴이고 n은 둥글 때 2.17, 납작할 때 2.3 → 높이 절반에서 이보다 좁거나 가운데 점이 튀면 같은 자리 · 너비 · 높이의 그 꼴로 바꾼다.
const roundN = (aspect) => 2.17 + 0.13 * Math.min(1, Math.max(0, (Math.max(aspect, 1 / aspect) - 1) / 1.2))
const superY = (u, n) => (1 - Math.min(1, Math.abs(u)) ** n) ** (1 / n)
let rounded = 0, rings = 0
const roundRing = (s) => {
  if (!isRing(s) || s[2].length !== 32) return s
  rings++
  const p = s[2], X = (i) => p[2 * i], Y = (i) => p[2 * i + 1]
  const cx = (X(0) + X(8)) / 2, cy = (Y(0) + Y(8)) / 2, a = (X(8) - X(0)) / 2
  // 점 차례가 왼쪽 → 위 → 오른쪽 → 아래가 아니면 손대지 않음
  if (!(a > 0) || Math.abs(X(4) - cx) > 0.2 * a || Math.abs(X(12) - cx) > 0.2 * a || !(Y(4) < cy && Y(12) > cy)) return s
  const n = roundN(a / ((Y(12) - Y(4)) / 2))
  // 위 · 아래 높이는 가운데 점 말고 그 양옆 점에서(닿은 자리의 튄 점을 안 믿음)
  const reach = (i, j) => (Math.abs(Y(i) - cy) / superY((X(i) - cx) / a, n) + Math.abs(Y(j) - cy) / superY((X(j) - cx) / a, n)) / 2
  const top = reach(3, 5), bot = reach(11, 13)
  // 끝에 가까운 네 점이 그 꼴보다 안쪽인가(반지름 비, 0보다 작으면 뾰족함)
  const gap = [1, 7, 9, 15].map((i) => { const b = Y(i) < cy ? top : bot; return (Math.abs((X(i) - cx) / a) ** n + Math.abs((Y(i) - cy) / b) ** n) ** (1 / n) - 1 }).reduce((x, y) => x + y) / 4
  const bump = Math.max(Math.abs(cy - Y(4) - top), Math.abs(Y(12) - cy - bot))
  if (gap > -0.006 && bump < 2) return s
  rounded++
  const q = Array.from({ length: 16 }, (_, i) => {
    const dx = X(i) - cx, dy = Y(i) - cy, b = dy < 0 ? top : bot
    const k = (Math.abs(dx / a) ** n + Math.abs(dy / b) ** n) ** (1 / n)
    return i % 8 ? [cx + dx / k, cy + dy / k] : [X(i), Y(i)]
  })
  const x = [...s]
  x[2] = q.flatMap(([u, v]) => [Math.round(u), Math.round(v)])
  return x
}

// 굵은 「홀」이 「흘」로 읽히는 것을 막는다(하니무스 2026-12-28 「황흘한 이라고 되는데」). ㅇ ㅎ 밑과 ㅗ 보 사이, ㅜ 보와 받침 사이가 자소 사이 흰 띠보다 좁으면 짧은기둥이 띠에 다 지워진다.
// 짧은기둥이 띠 밖으로 STEM_SEEN만큼 보이게, 모자란 만큼을 고리 속공간(35%까지)과 보 두께(8%까지)에서 같은 몫으로 뺀다. 고리 위쪽과 보의 반대쪽 끝은 그대로.
// 실제 900(노토 · 고딕 A1) 「홀」의 짧은기둥은 31~36u → 띠 18u + 16u
const STEM_SEEN = 16, GAP_PCT = 0.2, RING_GIVE = 0.35, BEAM_GIVE = 0.08
const RING_CHO = [11, 18], UP = [8, 9, 10, 11, 12], DOWN = [13, 17]
const seen = {}
const showShortStem = (c, list, nm, tg, w, gap) => {
  const code = c.charCodeAt(0) - 0xac00
  if (code < 0 || code >= 11172) return list
  const cho = Math.floor(code / 588), ju = Math.floor((code % 588) / 28)
  const up = UP.includes(ju), ringAt = RING_CHO.includes(cho) ? list.findIndex((s) => isRing(s) && s[2].length === 32 && tg[s[5]].startsWith('CH')) : -1
  if (!(up ? ringAt >= 0 : DOWN.includes(ju) && code % 28)) return list
  const ofJu = (s) => !isRing(s) && tg[s[8]].startsWith('JU')
  const shorts = list.filter((s) => ofJu(s) && nm[s[1]] === '짧은기둥')
  const beam = list.find((s) => ofJu(s) && nm[s[1]] !== '짧은기둥' && Math.abs(s[2].at(-2) - s[2][0]) > 3 * Math.abs(s[2].at(-1) - s[2][1]))
  if (!shorts.length || !beam) return list
  const x = shorts.reduce((m, s) => m + s[2][0], 0) / shorts.length
  const yAt = (p) => { let k = 0; for (let i = 0; i < p.length; i += 2) if (Math.abs(p[i] - x) < Math.abs(p[k] - x)) k = i; return p[k + 1] }
  const ring = list[ringAt], y = yAt(beam[2]), t = beam[3]
  let room
  if (up) room = y - t / 2 - (ring[2][25] + ring[3][12] / 2)
  else {
    const tops = list.filter((s) => tg[s[isRing(s) ? 5 : 8]].startsWith('JO')).flatMap((s) => {
      if (isRing(s)) return [s[2][9] - s[3][4] / 2]
      const xs = s[2].filter((_, i) => i % 2 === 0)
      return Math.min(...xs) < x && Math.max(...xs) > x ? [yAt(s[2]) - s[3] / 2] : []
    })
    if (!tops.length) return list
    room = Math.min(...tops) - y - t / 2
  }
  const need = gap + STEM_SEEN - room
  if (need <= 0) return list
  const ringGive = ring ? RING_GIVE * Math.max(0, ring[2][25] - ring[2][9] - (ring[3][4] + ring[3][12]) / 2) : 0
  const f = Math.min(1, need / (ringGive + BEAM_GIVE * t))
  const dRing = f * ringGive, dBeam = f * BEAM_GIVE * t
  // ㅗ: 보 밑 고정(가운데가 dBeam/2 내려감). ㅜ: 고리가 줄어든 만큼 보가 올라가고 보 위쪽 고정
  const dy = up ? dBeam / 2 : -dRing - dBeam / 2
  ;(seen[w] ??= []).push(c)
  return list.map((s) => {
    const z = [...s]
    if (s === ring) {
      const top = s[2][9], k = 1 - dRing / (s[2][25] - top)
      z[2] = s[2].map((v, i) => (i % 2 ? Math.round(top + (v - top) * k) : v))
    } else if (s === beam) {
      z[2] = s[2].map((v, i) => (i % 2 ? Math.round(v + dy) : v)); z[3] = Math.round(t - dBeam)
    } else if (shorts.includes(s)) {
      // 보에 붙은 끝은 보를 따라가고, ㅗ의 위 끝은 올라간 고리 밑까지 닿게
      const p = s[2], a = p[1], b = p.at(-1), a2 = up ? Math.min(a, ring[2][25] - dRing) : a + dy, b2 = up ? b + dy : b
      z[2] = p.map((v, i) => (i % 2 ? Math.round(a2 + ((v - a) * (b2 - a2)) / (b - a || 1)) : v))
    }
    return z
  })
}

// ㅎ의 가로줄기와 고리가 겹쳐 잉크가 뭉치는 것을 푼다(하니무스 2026-12-28 「ㅎ 부분 잉크 뭉침 너무 크다」). 새 폰트 셋은 고리를 가로줄기에 붙여 그려서, 떨어뜨린 폰트와 평균 내면 어중간하게 겹친다(900에서 30u).
// 꼭지 위 ~ 고리 밑은 그대로 두고 그 안을 다시 나눈다: 두께는 새 값과 지금 값 중 가는 쪽, 틈과 속공간은 지금 값의 비율(모자라면 아래 최소값). 그래도 모자라면 세 줄기를 같은 비율로 가늘게.
// 최소값은 고딕 A1 900 「홀」(98 · 24 · 97 · 19 · 84 · 43 · 84)보다 조금 넉넉한 비율(두께의 몇 배).
// 꼭지는 가로줄기보다 두꺼우면 위가 무거워 400에서 900으로 갈수록 가로줄기 두께에 맞춘다(고딕 A1 900은 꼭지 = 가로줄기)
const HIEUT_MIN = [0.28, 0.23, 0.6]
let hieut = 0
const openHieut = (list, old, nm, tg, w) => {
  if (!old || shape(old) !== shape(list)) return list
  const res = [...list]
  for (const r of list.keys()) {
    const ring = list[r]
    if (!isRing(ring) || ring[2].length !== 32) continue
    const key = tg[ring[5]]
    const same = [...list.keys()].filter((i) => !isRing(list[i]) && tg[list[i][8]] === key)
    const ti = same.find((i) => nm[list[i][1]] === '꼭지'), bi = same.find((i) => nm[list[i][1]] === '가로줄기')
    if (ti === undefined || bi === undefined || same.length !== 2) continue
    const y = (s) => (s[2][1] + s[2].at(-1)) / 2
    const parts = (l) => {
      const [a, b, c] = [l[ti], l[bi], l[r]], t = [a[3], b[3], c[3][4], c[3][12]]
      return { t, top: y(a) - t[0] / 2, bot: c[2][25] + t[3] / 2, gaps: [y(b) - y(a) - (t[0] + t[1]) / 2, c[2][9] - y(b) - (t[1] + t[2]) / 2, c[2][25] - c[2][9] - (t[2] + t[3]) / 2] }
    }
    const v = parts(list), o = parts(old)
    let t = v.t.map((x, i) => Math.min(x, o.t[i]))
    t[0] -= Math.max(0, t[0] - t[1]) * Math.min(1, Math.max(0, (w - 400) / 500))
    let floor = [HIEUT_MIN[0] * t[1], HIEUT_MIN[1] * t[1], HIEUT_MIN[2] * t[2]]
    if (list === old && o.gaps.every((g, i) => g >= floor[i])) continue // 지금 값 그대로인 글자는 붙은 것만 푼다
    const H = v.bot - v.top, sum = (a) => a.reduce((x, z) => x + z, 0)
    // 두께는 7할까지만 줄이고, 그래도 모자라면 틈 최소값을 같은 비율로 줄인다
    const k = Math.min(1, Math.max(0.7, (H - sum(floor)) / sum(t)))
    t = t.map((x) => x * k)
    const f = Math.min(1, (H - sum(t)) / sum(floor))
    if (f <= 0.3) continue
    floor = floor.map((x) => x * f)
    // 최소값을 먼저 주고, 남는 자리는 지금 값에서 최소값을 넘는 몫대로
    const extra = o.gaps.map((g, i) => Math.max(0, g - floor[i])), left = H - sum(t) - sum(floor)
    const gaps = floor.map((f, i) => f + (sum(extra) > 0 ? (left * extra[i]) / sum(extra) : left / 3))
    const yt = v.top + t[0] / 2, yb = v.top + t[0] + gaps[0] + t[1] / 2, y1 = v.top + t[0] + gaps[0] + t[1] + gaps[1] + t[2] / 2, y2 = v.bot - t[3] / 2
    const move = (s, dy, th) => { const z = [...s]; z[2] = s[2].map((n, i) => (i % 2 ? Math.round(n + dy) : n)); z[3] = Math.round(th); return z }
    res[ti] = move(list[ti], yt - y(list[ti]), t[0])
    res[bi] = move(list[bi], yb - y(list[bi]), t[1])
    const z = [...ring], a = ring[2][9], q = (y2 - y1) / (ring[2][25] - a), rt = t[2] / v.t[2]
    z[2] = ring[2].map((n, i) => (i % 2 ? Math.round(y1 + (n - a) * q) : n))
    // 옆 두께는 위 · 아래가 준 비율의 절반만
    z[3] = ring[3].map((n, i) => Math.round(n * (i % 8 ? rt : (1 + rt) / 2)))
    res[r] = z
    hieut++
  }
  return res
}

mkdirSync(`${out}/full`, { recursive: true })
const stemT = {}
const fail = [...nowFail].filter((c) => !useNew.has(c))
for (const w of WEIGHTS) {
  const { base, rest } = now[w]
  const g906 = {}, gRest = {}
  for (const c of all) {
    const v = useNew.has(c) ? neu[w].g[c] : base.g[c] ?? rest.g[c]
    if (!v) continue
    ;(c in base.g ? g906 : gRest)[c] = (useNew.has(c) ? straighten(v, base.g[c] ?? rest.g[c]) : v).map(roundRing)
  }
  const gap = GAP_PCT * Math.min(...Object.values(g906).flat().filter((s) => !isRing(s)).map((s) => s[3]))
  for (const g of [g906, gRest]) for (const c in g) {
    g[c] = showShortStem(c, g[c], base.nm, base.tg, w, gap)
    g[c] = openHieut(g[c], useNew.has(c) ? base.g[c] ?? rest.g[c] : g[c], base.nm, base.tg, w)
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
console.log(`  둥글린 고리 ${rounded} / ${rings}(글자 × 굵기)`)
console.log(`  짧은기둥이 보이게 고친 글자 ${WEIGHTS.map((w) => `${w}: ${seen[w]?.length ?? 0}`).join(' · ')}`)
console.log(`  가로줄기와 고리 사이를 벌린 ㅎ ${hieut}(글자 × 굵기)`)
