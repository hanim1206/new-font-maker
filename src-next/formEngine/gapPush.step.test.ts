import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { GAP_PUSH_RULES_DATA, PUSH_RULES_R83, RECIPE, STEPS, compose, gapPushStep, loadPresetBoard, measureGap, pushSample, unloadPresetBoard } from './index'
import type { GapMinRow, GapTag, PresetBoard, Recipe, StepSpec } from './index'
import type { Boxes } from './index'

/**
 * 틈 밀기 단계 계산(#83 추천안 판, 비버 카드 0400: ⓑ 재료 파일 한 장 · ⓒ 입력 칸 gapTag · ⓓ 따로 검수 안 밂 · ⓔ ㉠만).
 * 차림표의 gapPush는 미정 · 꺼짐 그대로다. 켠 길은 이 시험 안 차림표 사본(ready · enabled · 근거 · 재료)과 steps 인자로만 돈다.
 * 갈래 이름 목록(C049)은 엔진 밖, 이 시험 안에만 있다(부르는 쪽 몫).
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
const context = (weightClass: number, keep: Part[] = []) => ({ weight: MULT[weightClass], weightClass, keep: new Set(keep), cap: 'butt' as const, spec: RECIPE.steps.find((step) => step.id === 'gapMin')! })
const PRESET = RECIPE.steps.find((step) => step.id === 'presetBoard')!
const BOARD = `/mnt/project-files/${PRESET.data?.file ?? ''}`
const POLICY = '/mnt/project-files/study/form-engine-gap/rb/step-policy.json'
const RULES_FILE = fileURLToPath(new URL('./data/gapPush-rules-r83.json', import.meta.url))
const RULES_SHA = '2661c88a1d37cf49f2e1fd755ac2edf5cacb870b45758b3a18d0033d3cd40e04'
const VOWEL: Part[] = ['JU', 'JU_V', 'JU_H']
const OPS: Record<string, [Part[], number, number]> = { '받침↑': [['JO'], 0, -0.03], '받침↓': [['JO'], 0, 0.03], '홀자←': [VOWEL, -0.03, 0], '홀자→': [VOWEL, 0.03, 0], '홀자↑': [VOWEL, 0, -0.03], '홀자↓': [VOWEL, 0, 0.03] }
/** 시험 안에서만 켠 틈 밀기(근거 · 재료는 이 시험의 사본 값, 차림표 파일은 그대로). */
const PUSH_ON: Partial<StepSpec> = {
  status: 'ready', enabled: true, basis: '시험 사본만(#83 판단 전, 비버 카드 0400 추천안 판)',
  data: { file: 'src-next/formEngine/data/gapPush-rules-r83.json', version: GAP_PUSH_RULES_DATA.version, sha256: RULES_SHA, source: GAP_PUSH_RULES_DATA.source, label: 'provisional', unit: '걸음 규칙(칸)' } as never,
}
const withSteps = (ids: string[], push: boolean): Recipe => ({ ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'gapPush' ? (push ? { ...step, ...PUSH_ON } : step) : ids.includes(step.id) ? { ...step, enabled: true } : step)) })
/** 다람쥐 0430 기록 값: 꼬리표 없이 민 칸 중 민 뒤 줄로 가르면 꼬리표가 붙는 칸. */
const BECAME = ['쨘|900|기준|exempt', '쨰|900|기준|exempt', '짣|900|홀자←|exempt']
const STEPS_ON = { ...STEPS, gapPush: gapPushStep }

interface Case { set: string; w: number; char: string; op: string; input: Parameters<typeof compose>[0]; ids: string[]; state: { syllable: DecomposedSyllable; boxes: Boxes; seats: null }; keep: Part[]; tag: GapTag | undefined; maxC: Record<string, number> }

describe.skipIf(!existsSync(BOARD) || !existsSync(POLICY))('틈 밀기 단계 계산(#83 추천안 판, 시험에서만 켬)', () => {
  const cases: Case[] = []
  beforeAll(() => {
    const bytes = readFileSync(BOARD)
    loadPresetBoard(JSON.parse(bytes.toString('utf8')) as PresetBoard, PRESET.data!, createHash('sha256').update(bytes).digest('hex'))
    const BASE = ['presetBoard', 'gapMin'], MANIP = ['presetBoard', 'visCenter', 'gapMin']
    const rows = JSON.parse(readFileSync(POLICY, 'utf8')) as { set: string; w: number; char: string; op: string; 'max-C': { box: Record<string, number> } }[]
    for (const r of rows) {
      const syl = syllable(r.char), m = MULT[r.w]
      let input: Case['input'], ids: string[], keep: Part[] = []
      if (r.op === '기준') { input = { syllable: syl, weight: m, weightClass: r.w }; ids = BASE }
      else {
        const before = compose({ syllable: syl, weight: m, weightClass: r.w }, withSteps(MANIP, false))
        const [parts, dx, dy] = OPS[r.op]; keep = parts.filter((p) => before.boxes![p])
        const user: Boxes = { ...before.boxes }
        for (const p of keep) user[p] = { ...user[p]!, x: user[p]!.x + dx, y: user[p]!.y + dy }
        input = { syllable: syl, boxes: user, weight: m, weightClass: r.w, off: new Set(['startBoard', 'presetBoard']), keep: new Set(keep) }; ids = MANIP
      }
      const boxes = compose(input, withSteps(ids, false)).boxes!
      const state = { syllable: syl, boxes, seats: null }
      const measured = measureGap(state, context(r.w, keep))
      if (typeof measured === 'string') throw new Error(`${r.char} ${measured}`)
      const layout = syl.layoutType
      const tag: GapTag | undefined = exemptOf(r.char, r.w, measured.row, layout) ? 'exempt' : reviewOf(r.char, r.w, measured.row, layout) ? 'review' : undefined
      cases.push({ set: r.set, w: r.w, char: r.char, op: r.op, input: { ...input, ...(tag ? { gapTag: tag } : {}) }, ids, state, keep, tag, maxC: r['max-C'].box })
    }
  }, 600_000)
  afterAll(() => unloadPresetBoard())
  const closeBox = (got: Record<string, number>, want: Record<string, number>) => Object.keys(want).every((k) => Math.abs(got[k] - want[k]) < 1e-12)
  const key = (c: Case) => `${c.char}|${c.w}|${c.op}`

  it('재료 파일: 지문이 사본 값과 같고, 판이 다르면 자료 없음(칸 그대로 넘김)', () => {
    expect(createHash('sha256').update(readFileSync(RULES_FILE)).digest('hex')).toBe(RULES_SHA)
    expect(GAP_PUSH_RULES_DATA.rules).toEqual(PUSH_RULES_R83)
    const c = cases.find((x) => !x.tag)!
    const wrong: Recipe = { ...RECIPE, steps: withSteps(c.ids, true).steps.map((s) => (s.id === 'gapPush' ? { ...s, data: { ...s.data!, version: 'other' } } : s)) }
    const out = compose(c.input, wrong, STEPS_ON)
    expect(out.trace.find((s) => s.id === 'gapPush')!.status).toBe('no-data')
    expect(out.boxes).toEqual(compose(c.input, withSteps(c.ids, false)).boxes)
  })

  it('꺼짐: 차림표 그대로(미정)면 계산을 steps에 넘겨도 314칸 출력이 껍데기 판과 바이트 같다', () => {
    expect(cases.length).toBe(314)
    for (const c of cases) {
      const a = compose(c.input, withSteps(c.ids, false), STEPS_ON), b = compose(c.input, withSteps(c.ids, false))
      expect(JSON.stringify(a), key(c)).toBe(JSON.stringify(b))
    }
  })

  it('켬(시험 사본): 꼬리표 없는 칸 = 0354 켬(가장 큰 · C), 예외 · 따로 검수 칸은 안 밂(ⓓ · ⓔ ㉠만)', () => {
    const counts = { push: 0, exempt: 0, review: 0 }, bad: string[] = []
    for (const c of cases) {
      const out = compose(c.input, withSteps(c.ids, true), STEPS_ON)
      const step = out.trace.find((s) => s.id === 'gapPush')!
      expect(step.status, key(c)).toBe('applied')
      if (!c.tag) {
        counts.push += 1
        const direct = pushSample(c.state, { ...context(c.w, c.keep) }, false, undefined, PUSH_RULES_R83)
        if (!closeBox(out.boxes!.CH! as never, c.maxC) || JSON.stringify(out.boxes) !== JSON.stringify(direct.state.boxes)) bad.push(key(c))
      } else {
        counts[c.tag] += 1
        if (JSON.stringify(out.boxes) !== JSON.stringify(c.state.boxes)) bad.push(`${key(c)} ${c.tag}`)
        expect((step.detail![0] as { tag: string }).tag).toBe(c.tag)
      }
      for (const p of c.keep) expect(out.boxes![p], key(c)).toEqual(c.input.boxes![p])
    }
    expect(bad).toEqual([])
    if (process.env.GAP_STEP_PRINT) console.log('counts', JSON.stringify(counts))
    expect(counts.push + counts.exempt + counts.review).toBe(314)
  })

  it('따로 검수 꼬리표는 자취에 그대로, 판정 칸 없음, 이름 표 0', () => {
    for (const c of cases.filter((x) => x.tag === 'review')) {
      const out = compose(c.input, withSteps(c.ids, true), STEPS_ON)
      const step = out.trace.find((s) => s.id === 'gapPush')!
      expect(step.note).toContain('review')
      expect(step.materials.nameTable).toBe(0)
      expect(Object.keys(step.detail![0]).sort()).toEqual(['after', 'before', 'moved', 'shrunk', 'tag'])
      // 다람쥐 0430: 민 앞 줄로 가르면 늘 참 → 단계를 지난 칸을 새로 재어(measureGap) 다시 가른다.
      const again = measureGap({ syllable: c.state.syllable, boxes: out.boxes!, seats: null }, context(c.w, c.keep))
      if (typeof again === 'string') throw new Error(`${c.char} ${again}`)
      expect(reviewOf(c.char, c.w, again.row, c.state.syllable.layoutType), `${c.char} 단계 뒤`).toBe(true)
    }
  })

  it('켬 기록(다람쥐 0430): 꼬리표 없이 민 169칸을 민 뒤 새로 잰 줄로 가르면 예외 · 따로 검수가 되는 칸', () => {
    const became: string[] = []
    for (const c of cases.filter((x) => !x.tag)) {
      const out = compose(c.input, withSteps(c.ids, true), STEPS_ON)
      const again = measureGap({ syllable: c.state.syllable, boxes: out.boxes!, seats: null }, context(c.w, c.keep))
      if (typeof again === 'string') throw new Error(`${c.char} ${again}`)
      const layout = c.state.syllable.layoutType
      const tag = exemptOf(c.char, c.w, again.row, layout) ? 'exempt' : reviewOf(c.char, c.w, again.row, layout) ? 'review' : null
      if (tag) became.push(`${key(c)}|${tag}`)
    }
    if (process.env.GAP_STEP_PRINT) console.log('became', JSON.stringify(became))
    else expect(became).toEqual(BECAME)
  })
})
