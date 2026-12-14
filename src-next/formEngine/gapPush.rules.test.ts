import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { GAP_MIN, PUSH_RULES_OFF, PUSH_RULES_R83, RECIPE, compose, loadPresetBoard, measureGap, pushSample, unloadPresetBoard } from './index'
import type { GapMinRow, PresetBoard, Recipe } from './index'
import type { Boxes, GapReference } from './index'

/**
 * (아래 머리말은 gapPush.plan.test.ts에서 가져온 공용 틀) 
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
const context = (weightClass: number, keep: Part[] = []) => ({ weight: MULT[weightClass], weightClass, keep: new Set(keep), cap: 'butt' as const, spec: RECIPE.steps.find((step) => step.id === 'gapMin')! })
const on = (ids: string[]): Recipe => ({ ...RECIPE, steps: RECIPE.steps.map((step) => (ids.includes(step.id) ? { ...step, enabled: true } : step)) })
const PRESET = RECIPE.steps.find((step) => step.id === 'presetBoard')!
const BOARD = `/mnt/project-files/${PRESET.data?.file ?? ''}`
/** 0312 셈 값(비버, step_policy.ts): 314칸 × 길마다 첫닿자 칸. 켠 길이 「가장 큰 · C」와 같은지 본다. */
const POLICY = '/mnt/project-files/study/form-engine-gap/rb/step-policy.json'
const VOWEL: Part[] = ['JU', 'JU_V', 'JU_H']
const OPS: Record<string, [Part[], number, number]> = { '받침↑': [['JO'], 0, -0.03], '받침↓': [['JO'], 0, 0.03], '홀자←': [VOWEL, -0.03, 0], '홀자→': [VOWEL, 0.03, 0], '홀자↑': [VOWEL, 0, -0.03], '홀자↓': [VOWEL, 0, 0.03] }
/** 결과 키: 밀기 표본은 판정 · 꼬리표를 만들지 않는다. */
/** 다람쥐 0430 기록 값(켬 R83, exempt · reference 없이 민 뒤 새로 잼). */
const KIND_FLIPS = ['짢|900|기준|closed>half', '짣|900|기준|closed>half', '짮|900|기준|closed>half', '웰|400|홀자↑|closed>half', '웸|400|홀자↑|half>closed', '윕|400|홀자↑|closed>half', '좇|400|홀자↑|open>half', '줏|400|홀자↑|half>open', '쥰|400|홀자↑|half>open', '즙|400|홀자↑|open>half', '꼿|900|홀자↑|open>half', '짣|900|홀자←|closed>half', '쾃|900|홀자↑|open>half']
const EXEMPT_FLIPS = ['쨘|900|기준', '쨰|900|기준', '쇌|900|홀자↑', '쏼|900|홀자↑', '짣|900|홀자←']
const RESULT_KEYS = ['state', 'before', 'after', 'moved', 'shrunk', 'note', 'newlyBelow', 'maxMinimumPx', 'stillBelowByMax']

interface Case { set: string; w: number; char: string; op: string; state: { syllable: DecomposedSyllable; boxes: Boxes; seats: null }; keep: Part[]; reference: Boxes; row: GapMinRow; policy: { box: Record<string, number> }; policyOff: { box: Record<string, number> } }

describe.skipIf(!existsSync(BOARD) || !existsSync(POLICY))('W07 걸음 규칙 끄개(#83 추천 묶음, 켜기 직전)', () => {
  const cases: Case[] = []
  beforeAll(() => {
    const bytes = readFileSync(BOARD)
    loadPresetBoard(JSON.parse(bytes.toString('utf8')) as PresetBoard, PRESET.data!, createHash('sha256').update(bytes).digest('hex'))
    const BASE = on(['presetBoard', 'gapMin']), MANIP = on(['presetBoard', 'visCenter', 'gapMin'])
    const rows = JSON.parse(readFileSync(POLICY, 'utf8')) as { set: string; w: number; char: string; op: string; 'max-C': { box: Record<string, number> }; 'last-base': { box: Record<string, number> } }[]
    for (const r of rows) {
      const syl = syllable(r.char), m = MULT[r.w]
      let boxes: Boxes, reference: Boxes, keep: Part[] = []
      if (r.op === '기준') { boxes = compose({ syllable: syl, weight: m, weightClass: r.w }, BASE).boxes!; reference = boxes }
      else {
        const before = compose({ syllable: syl, weight: m, weightClass: r.w }, MANIP)
        const [parts, dx, dy] = OPS[r.op]; keep = parts.filter((p) => before.boxes![p])
        const user: Boxes = { ...before.boxes }
        for (const p of keep) user[p] = { ...user[p]!, x: user[p]!.x + dx, y: user[p]!.y + dy }
        boxes = compose({ syllable: syl, boxes: user, weight: m, weightClass: r.w, off: new Set(['startBoard', 'presetBoard']), keep: new Set(keep) }, MANIP).boxes!
        reference = before.boxes!
      }
      const state = { syllable: syl, boxes, seats: null }
      const measured = measureGap(state, context(r.w, keep))
      if (typeof measured === 'string') throw new Error(`${r.char} ${measured}`)
      cases.push({ set: r.set, w: r.w, char: r.char, op: r.op, state, keep, reference, row: measured.row, policy: r['max-C'], policyOff: r['last-base'] })
    }
  }, 600_000)
  afterAll(() => unloadPresetBoard())

  const closeBox = (got: Record<string, number>, want: Record<string, number>) => Object.keys(want).every((k) => Math.abs(got[k] - want[k]) < 1e-12)

  it('끄개 꺼짐: 기본 인자 = PUSH_RULES_OFF = 0312 「마지막 · 기본」(지금 엔진)과 같다, 314칸', () => {
    expect(cases.length).toBe(314)
    const bad: string[] = []
    for (const c of cases) {
      const a = pushSample(c.state, context(c.w, c.keep)), b = pushSample(c.state, context(c.w, c.keep), false, undefined, PUSH_RULES_OFF)
      if (JSON.stringify(a) !== JSON.stringify(b) || !closeBox(a.state.boxes!.CH! as never, c.policyOff.box)) bad.push(`${c.char}|${c.w}|${c.op}`)
    }
    expect(bad).toEqual([])
  })

  it('켬(R83 = 가장 큰 최소값 · 겹침 두 축): 0312 「가장 큰 · C」 칸과 같고, 314칸 모두 가장 큰 최소값으로 풀림', () => {
    const bad: string[] = [], still: string[] = []
    for (const c of cases) {
      const out = pushSample(c.state, context(c.w, c.keep), false, undefined, PUSH_RULES_R83)
      if (!closeBox(out.state.boxes!.CH! as never, c.policy.box)) bad.push(`${c.char}|${c.w}|${c.op}`)
      if (out.stillBelowByMax !== false) still.push(`${c.char}|${c.w}|${c.op}`)
      expect(out.after!.gapPx, c.char).toBeGreaterThanOrEqual(out.maxMinimumPx!)
    }
    expect(bad).toEqual([]); expect(still).toEqual([])
  })

  it('T4 ⓑ(켬): 민 양 ≤ 한 번에 필요한 양 + 1칸(민 축으로 1칸씩 훑음), 314칸', () => {
    const over: string[] = []
    for (const c of cases) {
      const out = pushSample(c.state, context(c.w, c.keep), false, undefined, PUSH_RULES_R83)
      const moved = (Math.abs(out.moved.x) + Math.abs(out.moved.y)) / CELL
      expect(out.moved.x === 0 || out.moved.y === 0, `${c.char} 두 축`).toBe(true)
      const axis = out.moved.x !== 0 ? 'x' : 'y', sign = Math.sign(out.moved[axis])
      // 민 양보다 1칸 넘게 적은 자리에서 이미 「가장 큰 최소값」(출발부터 그 자리까지 본 갈래 최소값의 최대)에 닿으면 넘침.
      // 위 · 읫 900은 밀다 갈래가 반트임 → 닫힘으로 바뀌어(카드 0300) 그 자리의 최소값 4만 보면 2칸에서 닿은 것처럼 보인다.
      let seenMax = 0
      for (let s = 0; s < moved - 1 - 1e-9; s += 1) {
        const ch = { ...c.state.boxes.CH!, [axis]: c.state.boxes.CH![axis] + sign * s * CELL }
        const m = measureGap({ ...c.state, boxes: { ...c.state.boxes, CH: ch } }, context(c.w, c.keep))
        if (typeof m === 'string') continue
        seenMax = Math.max(seenMax, m.row.minimumPx!, out.maxMinimumPx ?? 0)
        if (m.row.gapPx >= seenMax) { over.push(`${c.char}|${c.w}|${c.op} s*=${s} moved=${moved.toFixed(2)}`); break }
      }
    }
    expect(over).toEqual([])
  })

  it('T8 reference: 같은 칸을 기준으로 주면 상태는 기준 없음과 같고 newlyBelow false', () => {
    for (const c of cases) {
      const ref: GapReference = { char: c.char, weightClass: c.w, boxes: c.state.boxes }
      const a = pushSample(c.state, context(c.w, c.keep)), b = pushSample(c.state, context(c.w, c.keep), false, ref)
      expect(JSON.stringify(b.state), c.char).toBe(JSON.stringify(a.state))
      expect(b.newlyBelow, c.char).toBe(false)
    }
  })

  it('T8 reference: 다른 글자 기준은 무시(상태 같음, 자취에 mismatch)', () => {
    const c = cases[0]
    const out = pushSample(c.state, context(c.w, c.keep), false, { char: '가', weightClass: c.w, boxes: c.reference })
    expect(JSON.stringify(out.state)).toBe(JSON.stringify(pushSample(c.state, context(c.w, c.keep)).state))
    expect(out.note).toContain('reference mismatch')
  })

  it('T8 ㉡: 조작으로 새로 밑인 284칸은 exempt여도 밀고, 기준에서 이미 밑인 F 30칸은 exempt면 안 민다', () => {
    for (const c of cases) {
      const ref: GapReference = { char: c.char, weightClass: c.w, boxes: c.reference }
      const out = pushSample(c.state, context(c.w, c.keep), true, ref)
      if (c.set === 'rb284') { expect(out.newlyBelow, c.char).toBe(true); expect(out.moved.x !== 0 || out.moved.y !== 0, c.char).toBe(true); expect(out.note).toContain('newly below') }
      else { expect(out.newlyBelow, c.char).toBe(false); expect(JSON.stringify(out.state), c.char).toBe(JSON.stringify(c.state)) }
    }
  })

  it('T8 ㉡ + keep: 사용자가 옮긴 첫닿자는 새로 밑이어도 바이트 같음(C037이 먼저)', () => {
    for (const c of cases.filter((x) => x.set === 'rb284')) {
      const ref: GapReference = { char: c.char, weightClass: c.w, boxes: c.reference }
      const out = pushSample(c.state, context(c.w, [...c.keep, 'CH']), true, ref, PUSH_RULES_R83)
      expect(JSON.stringify(out.state), c.char).toBe(JSON.stringify(c.state))
      expect(out.note, c.char).toContain('kept by user'); expect(out.note, c.char).toContain('newly below')
    }
  })

  it('따로 검수 칸: 밀어도 부르는 쪽 꼬리표(D · E)는 그대로, 밀기 결과에 판정 칸이 없고 입력을 안 고친다', () => {
    const review = cases.filter((c) => reviewOf(c.char, c.w, c.row, c.state.syllable.layoutType))
    expect(review.length).toBe(97)
    for (const c of review) {
      const copy = JSON.stringify(c.state)
      const out = pushSample(c.state, context(c.w, c.keep), false, { char: c.char, weightClass: c.w, boxes: c.reference }, PUSH_RULES_R83)
      expect(JSON.stringify(c.state), c.char).toBe(copy)
      expect(Object.keys(out).every((k) => RESULT_KEYS.includes(k)), c.char).toBe(true)
      // 다람쥐 0430: 민 앞 줄(out.before)로 가르면 늘 참 → 민 뒤 칸을 새로 재어(measureGap) 다시 가른다.
      const again = measureGap(out.state, context(c.w, c.keep))
      if (typeof again === 'string') throw new Error(`${c.char} ${again}`)
      expect(reviewOf(c.char, c.w, again.row, c.state.syllable.layoutType), `${c.char} 민 뒤`).toBe(true)
    }
  })

  it('켬 314칸 기록(다람쥐 0430): 밀다 갈래가 바뀐 칸 · 민 뒤 줄로 가르면 예외가 바뀌는 칸', () => {
    const kind: string[] = [], exempt: string[] = []
    for (const c of cases) {
      const out = pushSample(c.state, context(c.w, c.keep), false, undefined, PUSH_RULES_R83)
      const again = measureGap(out.state, context(c.w, c.keep))
      if (typeof again === 'string') throw new Error(`${c.char} ${again}`)
      if (again.row.kind !== c.row.kind) kind.push(`${c.char}|${c.w}|${c.op}|${c.row.kind}>${again.row.kind}`)
      const layout = c.state.syllable.layoutType
      if (exemptOf(c.char, c.w, c.row, layout) !== exemptOf(c.char, c.w, again.row, layout)) exempt.push(`${c.char}|${c.w}|${c.op}`)
    }
    if (process.env.GAP_RULES_PRINT) console.log('flips', JSON.stringify({ kind, exempt }))
    else expect({ kind, exempt }).toEqual({ kind: KIND_FLIPS, exempt: EXEMPT_FLIPS })
  })
})
