import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { GAP_MIN, RECIPE, compose, loadPresetBoard, pushSample, unloadPresetBoard } from './index'
import type { GapMinRow, PresetBoard, Recipe } from './index'
import type { GapPushResult } from './gapPush'

/**
 * W07 밀기 설계(비버 카드 2310)의 시험 T1~T9 가운데 격리 밀기 표본(pushSample, 차림표 밖)으로 지금 돌릴 수 있는 것.
 * 진짜 lrsolo 판의 1,000자 × 400 · 900 기준 상태 + 400 첫닿자 ↓3 em% 조작(keep)으로 본다. 판 파일이 없으면 건너뛴다.
 * T8(㉡ 새로 들어옴)은 조작 전 기준 칸 입력이 없어 못 넣는다. 갈래 가르기(예외 B · C, 따로 검수 D · E)는 엔진 밖 셈 도구(endgap/push_census.ts)와 같은 이름 목록을 이 시험 안에만 둔다.
 */
const CHO = Object.keys(baseJamos.choseong), JUNG = Object.keys(baseJamos.jungseong), JONG = Object.keys(baseJamos.jongseong)
const BELOW = [8, 12, 13, 17, 18]
function syllable(char: string): DecomposedSyllable {
  const order = char.codePointAt(0)! - 0xac00
  const first = Math.floor(order / 588), vowel = Math.floor(order / 28) % 21, final = order % 28
  const jung = (baseJamos.jungseong as unknown as Record<string, JamoData>)[JUNG[vowel]]
  const kind = jung.horizontalStrokes && jung.verticalStrokes ? 'mixed' : BELOW.includes(vowel) ? 'horizontal' : 'vertical'
  return {
    char,
    choseong: (baseJamos.choseong as unknown as Record<string, JamoData>)[CHO[first]],
    jungseong: jung,
    jongseong: final ? (baseJamos.jongseong as unknown as Record<string, JamoData>)[JONG[final - 1]] : null,
    layoutType: `choseong-jungseong-${kind}${final ? '-jongseong' : ''}` as LayoutType,
  }
}
// 갈래 이름 목록(카드 2320 · push_census.ts와 같음). 첫닿자 · 홀자 순서 이름 = 유니코드 순서.
const CHO_NAMES = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG_NAMES = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const cho = (c: string) => CHO_NAMES[Math.floor((c.codePointAt(0)! - 0xac00) / 588)]
const jung = (c: string) => JUNG_NAMES[Math.floor(((c.codePointAt(0)! - 0xac00) % 588) / 28)]
const exemptOf = (c: string, w: number, r: GapMinRow, layout: string) => r.nearLowEnd && (('ㄱㄲㅋ'.includes(cho(c)) && !layout.includes('vertical') && 'ㅜㅝㅞㅟㅠ'.includes(jung(c))) || ('ㅅㅆㅈㅉㅊ'.includes(cho(c)) && w === 900))
const reviewOf = (c: string, w: number, r: GapMinRow, layout: string) => r.nearLowEnd && !exemptOf(c, w, r, layout) && (('ㄱㄲㅋ'.includes(cho(c)) && !layout.includes('vertical')) || 'ㅅㅆㅈㅉㅊ'.includes(cho(c)))

const MULT: Record<number, number> = { 400: 1, 900: 1.9502 }
const CELL = 1 / GAP_MIN.cellsPerEm
/** T2 허용 오차(설계 2310 「최소값 − 0.5px」). */
const TOLERANCE_PX = 0.5
const context = (weightClass: number, keep: Part[] = []) => ({ weight: MULT[weightClass], weightClass, keep: new Set(keep), cap: 'butt' as const, spec: RECIPE.steps.find((step) => step.id === 'gapMin')! })
const on = (ids: string[]): Recipe => ({ ...RECIPE, steps: RECIPE.steps.map((step) => (ids.includes(step.id) ? { ...step, enabled: true } : step)) })
const rowOf = (out: ReturnType<typeof compose>) => (out.trace.find((step) => step.id === 'gapMin')?.detail?.[0] ?? null) as GapMinRow | null

const PRESET = RECIPE.steps.find((step) => step.id === 'presetBoard')!
const BOARD = `/mnt/project-files/${PRESET.data?.file ?? ''}`
const PRINT = !!process.env.GAP_PLAN_PRINT

interface Pushed { char: string; weightClass: number; result: GapPushResult; before: Record<string, unknown> }
interface Data {
  sameOffOn: number; total: number
  below: Record<number, number>; belowNoOverlap: Record<number, number>
  groups: Record<number, { exempt: string[]; review: string[]; violation: string[] }>
  pushed: Pushed[]
  exemptSame: { key: string; same: boolean }[]
  manip: { char: string; same: boolean; note: string }[]
}

describe.skipIf(!existsSync(BOARD))('W07 밀기 설계 시험(2310 T1~T9, lrsolo 판 1,000자)', () => {
  let data: Data
  beforeAll(() => {
    const bytes = readFileSync(BOARD)
    const board = JSON.parse(bytes.toString('utf8')) as PresetBoard
    loadPresetBoard(board, PRESET.data!, createHash('sha256').update(bytes).digest('hex'))
    const BOARD_ONLY = on(['presetBoard']), BASE = on(['presetBoard', 'gapMin']), MANIP = on(['presetBoard', 'visCenter', 'gapMin'])
    data = { sameOffOn: 0, total: 0, below: { 400: 0, 900: 0 }, belowNoOverlap: { 400: 0, 900: 0 }, groups: { 400: { exempt: [], review: [], violation: [] }, 900: { exempt: [], review: [], violation: [] } }, pushed: [], exemptSame: [], manip: [] }
    try {
      for (const char of Object.keys(board.glyphs)) {
        const syl = syllable(char)
        for (const weightClass of [400, 900]) {
          const input = { syllable: syl, weight: MULT[weightClass], weightClass }
          const off = compose(input, BOARD_ONLY), base = compose(input, BASE)
          data.total += 1
          if (JSON.stringify([off.boxes, off.seats]) === JSON.stringify([base.boxes, base.seats])) data.sameOffOn += 1
          const row = rowOf(base)
          if (!row || !row.below || row.noStem) continue
          data.below[weightClass] += 1
          if (row.contact !== 'overlap') data.belowNoOverlap[weightClass] += 1
          const state = { syllable: syl, boxes: base.boxes, seats: null }
          if (exemptOf(char, weightClass, row, syl.layoutType)) {
            data.groups[weightClass].exempt.push(char)
            const out = pushSample(state, context(weightClass), true)
            data.exemptSame.push({ key: `${char}|${weightClass}`, same: JSON.stringify(out.state) === JSON.stringify(state) && out.moved.x === 0 && out.moved.y === 0 })
            continue
          }
          if (reviewOf(char, weightClass, row, syl.layoutType)) { data.groups[weightClass].review.push(char); continue }
          data.groups[weightClass].violation.push(char)
          data.pushed.push({ char, weightClass, result: pushSample(state, context(weightClass)), before: JSON.parse(JSON.stringify(base.boxes)) })
        }
        // T6: 400 첫닿자 ↓3 em%, keep 첫닿자. 조작으로 새로 생긴 접촉만 센다(push_census.ts와 같음).
        const m = MULT[400]
        const before = compose({ syllable: syl, weight: m, weightClass: 400 }, MANIP)
        const user = { ...before.boxes, CH: { ...before.boxes!.CH!, y: before.boxes!.CH!.y + 0.03 } }
        const after = compose({ syllable: syl, boxes: user, weight: m, weightClass: 400, off: new Set(['startBoard', 'presetBoard']), keep: new Set<Part>(['CH']) }, MANIP)
        const b = rowOf(before), a = rowOf(after)
        if (!a || a.noStem || a.minimumPx === null || !a.contact || (b && b.contact)) continue
        const state = { syllable: syl, boxes: after.boxes, seats: null }
        const kept = pushSample(state, context(400, ['CH']))
        data.manip.push({ char, same: JSON.stringify(kept.state) === JSON.stringify(state), note: kept.note })
      }
    } finally { unloadPresetBoard() }
    if (PRINT) {
      const g = (w: number) => Object.fromEntries(Object.entries(data.groups[w]).map(([k, v]) => [k, `${v.length} ${v.join('')}`]))
      console.log('plan', JSON.stringify({ sameOffOn: data.sameOffOn, total: data.total, below: data.below, g400: g(400), g900: g(900), manip: data.manip.length, manipSame: data.manip.filter((x) => x.same).length }))
      for (const p of data.pushed) {
        const r = p.result
        console.log('push', p.char, p.weightClass, JSON.stringify({ gap0: r.before?.gapPx, min: r.before?.minimumPx, contact: r.before?.contact, gap1: r.after?.gapPx, moved: r.moved, shrunk: r.shrunk, note: r.note }))
      }
    }
  }, 600_000)

  it('T1 꺼 두면 그대로: gapMin을 켜도(재기만) 판 칸 · 자리가 판만 켠 것과 바이트 같다', () => {
    expect(data.total).toBe(2000)
    expect(data.sameOffOn).toBe(data.total)
  })

  it('T7 견적: 최소값 밑 · 갈래 수가 셈 도구(summary-endgap · summary-push)와 같다', () => {
    // 2310 카드의 46 · 69는 겹친 칸(overlap)을 뺀 옛 셈(R46 전 「맞닿음 = 최소값 안 걺」). 겹침 400 36 · 900 78을 더하면 82 · 147.
    expect(data.below).toEqual({ 400: 82, 900: 147 })
    expect(data.belowNoOverlap).toEqual({ 400: 46, 900: 69 })
    expect([400, 900].map((w) => [data.groups[w].exempt.length, data.groups[w].review.length, data.groups[w].violation.length])).toEqual([[43, 37, 2], [105, 14, 28]])
    expect(data.groups[400].violation.join('')).toBe('퍠홽')
    expect(data.pushed.filter((p) => !p.result.after!.below).length).toBe(30)
    expect(data.pushed.filter((p) => p.result.shrunk.width || p.result.shrunk.height).map((p) => p.char).join('')).toBe('짢짣짧짮쨘쨰쫴쬇헹혜활홥홬홽횔훤휨')
  })

  it('T2 민 뒤 틈: 민 칸 모두 틈 ≥ 최소값 − 0.5px', () => {
    const bad = data.pushed.filter((p) => p.result.after!.gapPx < p.result.after!.minimumPx! - TOLERANCE_PX).map((p) => `${p.char}|${p.weightClass}`)
    expect(bad).toEqual([])
  })

  it('T3 예외 그대로: exempt로 준 칸은 상태 바이트 같고 옮긴 양 0', () => {
    expect(data.exemptSame.length).toBeGreaterThan(0)
    expect(data.exemptSame.filter((x) => !x.same).map((x) => x.key)).toEqual([])
  })

  it('T4 민 양: 첫닿자 말고는 안 옮긴다(홀자 · 받침 이동 0)', () => {
    for (const p of data.pushed) {
      for (const part of Object.keys(p.before) as Part[]) if (part !== 'CH') expect(p.result.state.boxes![part], `${p.char}|${p.weightClass} ${part}`).toEqual(p.before[part])
    }
  })

  it('T4 민 양: 떨어진 칸(접촉 없음)은 (최소값 − 틈 + 1칸) 안쪽만 옮긴다', () => {
    const over = data.pushed.filter((p) => !p.result.before!.contact).filter((p) => {
      const r = p.result, moved = Math.abs(r.moved.x) + Math.abs(r.moved.y)
      return moved > (r.before!.minimumPx! - r.before!.gapPx) * CELL + CELL + 1e-9
    }).map((p) => `${p.char}|${p.weightClass}`)
    expect(over).toEqual([])
  })

  it('T4 민 양: 접촉 칸에서 한계를 넘는 것은 여러 번 민 9칸(겹친 깊이는 틈 0으로만 재져 한계 식에 안 들어감)', () => {
    const over = data.pushed.filter((p) => p.result.before!.contact).filter((p) => {
      const r = p.result, moved = Math.abs(r.moved.x) + Math.abs(r.moved.y)
      return moved > (r.before!.minimumPx! - r.before!.gapPx) * CELL + CELL + 1e-9
    }).map((p) => `${p.char}|${p.weightClass}`)
    expect(over).toEqual(['쨰|900', '쫴|900', '쬇|900', '텍|900', '헹|900', '혜|900', '훤|900', '휨|900', '흖|900'])
  })

  it('T5 넘침: 민 첫닿자 칸은 em 상자 0~1 안, 줄였으면 자취에 적힌다', () => {
    for (const p of data.pushed) {
      const ch = p.result.state.boxes!.CH!, key = `${p.char}|${p.weightClass}`
      expect(ch.x, key).toBeGreaterThanOrEqual(0); expect(ch.y, key).toBeGreaterThanOrEqual(0)
      expect(ch.x + ch.width, key).toBeLessThanOrEqual(1 + 1e-12); expect(ch.y + ch.height, key).toBeLessThanOrEqual(1 + 1e-12)
      if (p.result.shrunk.width || p.result.shrunk.height) expect(p.result.note, key).toContain('overflow')
    }
  })

  it('T6 keep: 400 첫닿자 ↓3 새 접촉 77칸 모두 바이트 같고 자취에 사용자 값', () => {
    expect(data.manip.length).toBe(77)
    expect(data.manip.filter((x) => !x.same).map((x) => x.char)).toEqual([])
    for (const x of data.manip) expect(x.note, x.char).toContain('kept by user')
  })
})

describe('T9 울타리: 밀기 표본에 이름 없는 숫자가 없다', () => {
  it('gapPush.ts의 0 · 1 밖 숫자는 맨 위 이름 붙은 상수 줄에만 있다', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const text = readFileSync(join(here, 'gapPush.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
      .replace(/`[^`]*`/g, '``').replace(/'[^'\n]*'/g, "''")
    const bad: string[] = []
    for (const line of text.split('\n')) {
      if (/^const [A-Z_]+ = [\d.]+$/.test(line.trim())) continue
      for (const hit of line.matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(?![\w.])/g)) if (hit[1] !== '0' && hit[1] !== '1') bad.push(line.trim())
    }
    expect(bad).toEqual([])
  })
})
