import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * 줄기 엔진(줄기 시험판 값)으로 OTF · TTF를 만든다. 브라우저 없이 크기 · 시간 · 화면 = 파일 대조 · fontTools 검사용.
 *
 *     npx vite-node scripts/font-check/exportStemFont.ts <출력 폴더> [--weight 400] [--preset now|wide] [--values 값복사.json] [--name 줄기체] [--ascii Julgi]
 *
 * `--values`는 줄기 시험판 「값 복사」 JSON. 끝에 보고 JSON(report.json)을 같은 폴더에 쓴다. 폰트 파일은 저장소에 넣지 않는다.
 */
function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag)
  return index >= 0 ? process.argv[index + 1] : undefined
}
const memory = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
  removeItem: (key: string) => memory.delete(key),
}

const outDir = path.resolve(process.argv[2] ?? '/tmp/stem-font')
const [{ exportStemFont }, glyphs, { DEFAULT_PRESET, loadAvg, mergeRest }, { inkToFontContours }, opentype] = await Promise.all([
  import('../../src-next/stemExport/exportFont'),
  import('../../src-next/stemExport/glyphs'),
  import('../../src-next/stemLab/data'),
  import('../../src-next/stemExport/contours'),
  import('opentype.js'),
])
const valuesPath = argValue('--values')
const parsed = valuesPath ? glyphs.settingsFromSnapshot(await readFile(valuesPath, 'utf8')) : { settings: { ...glyphs.DEFAULT_STEM_FONT_SETTINGS }, ignored: [] as string[] }
const settings = parsed.settings
if (argValue('--weight')) settings.weight = Number(argValue('--weight')) as typeof settings.weight
const preset = argValue('--preset') === 'wide' ? 'wide' : argValue('--preset') === 'now' ? 'now' : DEFAULT_PRESET
settings.preset = preset
const familyName = argValue('--name') ?? '줄기체'
const asciiFamilyName = argValue('--ascii') ?? 'Julgi'

const avg906 = await loadAvg(settings.weight, preset)
// 11,172자(G2): 906자 밖 글자는 data/full/avg-<굵기>-rest.bin(gzip). --906 이면 906자만
const only906 = process.argv.includes('--906')
const { gunzipSync } = await import('node:zlib')
const avg = only906 ? avg906 : mergeRest(avg906, JSON.parse(gunzipSync(await readFile(new URL(`../../src-next/stemLab/data/${preset === 'wide' ? 'wide/' : ''}full/avg-${settings.weight}-rest.bin`, import.meta.url))).toString('utf8'))).stems
// 그린 잉크를 모아 두었다가 아래 대조에 그대로 쓴다(두 번 그리지 않게)
const inks = new Map<string, ReturnType<typeof glyphs.stemGlyphInk>>()
const r = await exportStemFont(avg, settings, {
  familyName, asciiFamilyName, ttf: true,
  inkFor: (ch, stems) => { const ink = glyphs.stemGlyphInk(stems, settings); inks.set(ch, ink); return ink },
})
await mkdir(outDir, { recursive: true })
const base = `${asciiFamilyName}-${settings.weight}`
await writeFile(path.join(outDir, `${base}.otf`), new Uint8Array(r.otf.bytes!))
await writeFile(path.join(outDir, `${base}.ttf`), new Uint8Array(r.ttf!))

// 화면 = 파일: 다시 읽은 윤곽 ↔ 줄이기 전 화면 잉크, 양쪽 점에서 가장 가까운 변까지 거리
type P = { x: number; y: number }
const dist = (p: P, rings: P[][]) => {
  let best = Infinity
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy))
  }
  return best
}
const rings = (g: { path: { commands: Array<{ type: string; x?: number; y?: number }> } }) => {
  const out: P[][] = []
  for (const c of g.path.commands) {
    if (c.type === 'M') out.push([{ x: c.x!, y: c.y! }])
    else if (c.type === 'L') out[out.length - 1].push({ x: c.x!, y: c.y! })
  }
  return out
}
const otf = opentype.parse(r.otf.bytes!), ttf = opentype.parse(r.ttf!)
const shift = glyphs.inkShiftOf(settings)
const worst: Record<string, number> = {}
for (const [ch, ink] of inks) {
  if (!ink) continue
  const screen = inkToFontContours(ink, { shift, epsilon: 0 })
  let w = 0
  for (const font of [otf, ttf]) {
    const file = rings(font.charToGlyph(ch))
    for (const ring of file) for (const p of ring) w = Math.max(w, dist(p, screen))
    for (const ring of screen) for (const p of ring) w = Math.max(w, dist(p, file))
  }
  worst[ch] = +w.toFixed(2)
}
const ws = Object.values(worst).sort((a, b) => a - b)
const report = {
  settings, ignored: parsed.ignored, made: r.made, missing: r.missing, failed: r.failed, pointsPerGlyph: r.pointsPerGlyph, ms: r.ms,
  otfBytes: r.otf.bytes!.byteLength, ttfBytes: r.ttf!.byteLength,
  iosValidation: { ok: r.otf.validation?.ok, errors: r.otf.validation?.issues.filter((i) => i.severity === 'error').length, warnings: r.otf.validation?.issues.filter((i) => i.severity === 'warning').map((i) => i.message) },
  parity: { median: ws[ws.length >> 1], p99: ws[Math.floor(ws.length * 0.99)], max: ws[ws.length - 1], worstChars: Object.entries(worst).sort((a, b) => b[1] - a[1]).slice(0, 5) },
}
await writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1))
console.log(JSON.stringify(report, null, 1))
