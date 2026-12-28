import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'

/**
 * 새 프리셋 잉크 흠 찾기: 새 값을 쓰는 글자를 화면과 같은 길로 그려 ① 뾰족한 가시(안쪽 각 40° 아래 · 두 변 25u 넘음)가 지금 프리셋보다 늘었나 ② 비었나 ③ 잉크 넓이가 15% 넘게 달라졌나.
 *
 *     npx vite-node scripts/font-check/presetInkCheck.ts <굵기> [나눔 번호/나눔 수]
 */
;(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
const weight = Number(process.argv[2] ?? 400) as 400
const [part, parts] = (process.argv[3] ?? '0/1').split('/').map(Number)
const [{ loadAvg, mergeRest, WIDE_META }, glyphs] = await Promise.all([import('../../src-next/stemLab/data'), import('../../src-next/stemExport/glyphs')])
const load = async (preset: 'now' | 'wide') => mergeRest(await loadAvg(weight, preset), JSON.parse(gunzipSync(readFileSync(new URL(`../../src-next/stemLab/data/${preset === 'wide' ? 'wide/' : ''}full/avg-${weight}-rest.bin`, import.meta.url))).toString('utf8'))).stems
const [now, wide] = [await load('now'), await load('wide')]
const kept = new Set(Object.values(WIDE_META!.kept).join(''))
type Pt = readonly number[]
const look = (stems: Parameters<typeof glyphs.stemGlyphInk>[0], preset: 'now' | 'wide') => {
  const ink = glyphs.stemGlyphInk(stems, { ...glyphs.DEFAULT_STEM_FONT_SETTINGS, weight, preset })
  let spikes = 0, area = 0
  for (const poly of ink ?? []) for (const ring of poly) {
    const r: Pt[] = ring.map(([x, y]) => [x * 1000, y * 1000])
    if (r.length > 1 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) < 1e-6) r.pop()
    let a = 0
    for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1] }
    area += a / 2
    for (let i = 0; i < r.length; i++) {
      const p = r[(i + r.length - 1) % r.length], c = r[i], q = r[(i + 1) % r.length]
      const u = [p[0] - c[0], p[1] - c[1]], v = [q[0] - c[0], q[1] - c[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1])
      if (lu < 25 || lv < 25) continue
      const turn = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0])
      if (turn * a > 0 && (u[0] * v[0] + u[1] * v[1]) / (lu * lv) > Math.cos((40 * Math.PI) / 180)) spikes++
    }
  }
  return { spikes, area: Math.abs(area) }
}
const chars = [...wide.keys()].filter((c) => c >= '가' && c <= '힣' && !kept.has(c)).filter((_, i) => i % parts === part)
const out = { weight, checked: 0, spiky: [] as string[], empty: [] as string[], area: [] as string[], error: [] as string[] }
for (const c of chars) {
  try {
    const b = look(wide.get(c), 'wide'), a = now.has(c) ? look(now.get(c), 'now') : null
    out.checked++
    if (!b.area) out.empty.push(c)
    if (b.spikes > (a?.spikes ?? 0)) out.spiky.push(c)
    if (a && Math.abs(b.area / a.area - 1) > 0.15) out.area.push(c)
  } catch { out.error.push(c) }
}
console.log(JSON.stringify(out))
