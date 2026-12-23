import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Stem } from '../../src-next/stemEngine/types'

/**
 * 세우기 꼴로 시험 폰트(OTF · TTF, 11,172자)를 뽑는다. 폰트 파일은 저장소에 넣지 않는다.
 *
 *     npx vite-node scripts/stem-compose/exportFont.ts <출력 폴더> [이름] [영문 이름] [arko | seoul | morning | annyeong]
 */
const memory = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k) }
const [{ exportStemFont }, { DEFAULT_STEM_FONT_SETTINGS }, { ARKO }, { compose }, { FRAME, toStems }, { drawStems }, { composeSeoul }, { SEOUL_VALUES }, { composeMorning }, { MORNING_VALUES }, { composeAnnyeong }, { ANNYEONG_VALUES }] = await Promise.all([
  import('../../src-next/stemExport/exportFont'), import('../../src-next/stemExport/glyphs'), import('../../src-next/stemCompose/arko'),
  import('../../src-next/stemCompose/rules'), import('../../src-next/stemCompose/toStems'), import('../../src-next/stemEngine/draw'), import('../../src-next/stemCompose/roomRules'), import('../../src-next/stemCompose/seoul'),
  import('../../src-next/stemCompose/hangRules'), import('../../src-next/stemCompose/morning'), import('../../src-next/stemCompose/loopRules'), import('../../src-next/stemCompose/annyeong'),
])
const kind = process.argv[5] ?? 'arko'
const HEIGHT = kind === 'seoul' ? SEOUL_VALUES.height : kind === 'morning' ? MORNING_VALUES.heightFinal : kind === 'annyeong' ? ANNYEONG_VALUES.heightFinal : ARKO.values.height
const build = (c: string) => (kind === 'seoul' ? composeSeoul(c) : kind === 'morning' ? composeMorning(c) : kind === 'annyeong' ? composeAnnyeong(c) : compose(c, ARKO))
/** 양옆 여백(꼴 칸): 아르코는 낱말 그림 글자 사이 24칸의 절반 [임시], 서울력 · 모닝스페셜 · 좋은안녕은 원본 글자 사이의 절반 */
const SIDE = kind === 'seoul' ? SEOUL_VALUES.between / 2 : kind === 'morning' ? MORNING_VALUES.between / 2 : kind === 'annyeong' ? ANNYEONG_VALUES.between / 2 : 12
const out = path.resolve(process.argv[2] ?? '/tmp/stem-compose'), familyName = process.argv[3] ?? '세우기시험', asciiFamilyName = process.argv[4] ?? 'SeugiTest'
const u = (1000 * FRAME.height) / HEIGHT, stems = new Map<string, Stem[]>(), width = new Map<string, number>()
for (let i = 0; i < 11172; i++) {
  const c = String.fromCharCode(0xac00 + i), g = build(c)
  stems.set(g.char, toStems(g, HEIGHT)); width.set(g.char, g.width)
}
const r = await exportStemFont(stems, { ...DEFAULT_STEM_FONT_SETTINGS, weight: 900 }, {
  familyName, asciiFamilyName, ttf: true, epsilon: 0.5,
  inkFor: (_, s) => drawStems(s).ink,
  metricsFor: (ch) => ({ advance: (width.get(ch)! + 2 * SIDE) * u, shift: -SIDE * u }),
})
await mkdir(out, { recursive: true })
await writeFile(path.join(out, `${asciiFamilyName}.otf`), new Uint8Array(r.otf.bytes!))
await writeFile(path.join(out, `${asciiFamilyName}.ttf`), new Uint8Array(r.ttf!))
const issues = r.otf.validation?.issues ?? []
console.log(JSON.stringify({ made: r.made, failed: r.failed, points: r.pointsPerGlyph, ms: r.ms, otf: r.otf.bytes!.byteLength, ttf: r.ttf!.byteLength, errors: issues.filter((i) => i.severity === 'error'), warnings: issues.filter((i) => i.severity === 'warning').map((i) => i.message) }))
