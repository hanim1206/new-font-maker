import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { GAP_MIN, RECIPE, STEPS, compose, loadPresetBoard, measureGap, pushSample, unloadPresetBoard } from './index'
import type { Recipe } from './index'

/** 틈 밀기 격리 표본(돌고래 R46). 차림표에 없고 compose가 부르지 않는다 — 끈 상태 출력이 바이트까지 그대로인지, keep · 예외는 안 옮기는지, 민 뒤 틈이 최소값을 넘는지 본다. */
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
const SAMPLE = [...'가각걐괘꽹닭로록구귀쏴홥횅퍠홽짧큼콟를릍']
const WEIGHTS = [0.3964, 1, 1.9502]
const CELL = 1 / GAP_MIN.cellsPerEm
const context = (weight: number, weightClass: number, keep: Part[] = []) => ({ weight, weightClass, keep: new Set(keep), cap: 'butt' as const, spec: RECIPE.steps.find((step) => step.id === 'gapMin')! })

describe('끈 상태 출력이 바이트까지 같다', () => {
  // 기준 해시: 밀기 표본을 넣기 전 커밋(local/gap-min 1404c57)에서 이 시험과 같은 글자 · 굵기로 잼. boxes · seats만 잰 값은 오늘 틈 재기를 바꾸기 전(27a0369)과도 같음.
  const FULL = process.env.GAP_PUSH_PRINT ? '' : '0f17151ff1b66eda1a7c65792f28cdfb8c8d1dcf29d8c9451d759204fd2b8fba'
  const BOXES = process.env.GAP_PUSH_PRINT ? '' : '37b4ea45719a3edd5c31321bf5dc9c4b9bcbc068ae583e98d0410d05a6916e0f'
  /** 껍데기 미정 한 줄까지 넣은 출력(비버 카드 0400 a1 커밋에서 잼). */
  const WITH_SHELL = process.env.GAP_PUSH_PRINT ? '' : 'e8c6eda5a4c288f8c3a861edeb2edc5513467323af9ce5593208595334f92a7c'
  it('기본 차림표 compose 출력(자취 포함)과 칸만의 해시가 밀기 표본 전과 같다', () => {
    const full = createHash('sha256'), boxes = createHash('sha256'), withShell = createHash('sha256')
    // C040 판 A 준비(비버 12-09)로 gapMin 차림표 data(file · version · sha256)만 바뀜 → 자취의 그 세 값을 옛 값으로 돌려 잰다(칸 · 자리 · 다른 자취는 그대로 견줌).
    const OLD_GAP_DATA = { file: 'study/form-engine-gap/gapMin-c040.json', version: 'c040-canon-contact', sha256: '5101216d0ed14abac788afa37f750e095075ef97f14ad704acac885d5e9783b7' }
    for (const char of SAMPLE) for (const weight of WEIGHTS) {
      const raw = compose({ syllable: syllable(char), weight, weightClass: 400 })
      const out = { ...raw, trace: raw.trace.map((step) => (step.id === 'gapMin' && step.data ? { ...step, data: { ...step.data, ...OLD_GAP_DATA } } : step)) }
      // 차림표에 틈 밀기 껍데기(미정, 비버 카드 0400 a1)가 들어와 자취에 미정 한 줄이 는다 → 그 줄을 뺀 출력이 기준 해시와 같아야 한다.
      full.update(JSON.stringify({ ...out, trace: out.trace.filter((step) => step.id !== 'gapPush') })); boxes.update(JSON.stringify([out.boxes, out.seats]))
      withShell.update(JSON.stringify(out))
    }
    const got = { full: full.digest('hex'), boxes: boxes.digest('hex'), withShell: withShell.digest('hex') }
    if (process.env.GAP_PUSH_PRINT) console.log('hash', JSON.stringify(got))
    else expect(got).toEqual({ full: FULL, boxes: BOXES, withShell: WITH_SHELL })
  })
  it('밀기 계산은 차림표에 등록되지 않았다(껍데기는 미정 · 꺼짐 · 근거 · 재료 없음, 켠 단계 그대로)', () => {
    expect(Object.keys(STEPS)).not.toContain('gapPush')
    expect(RECIPE.steps.filter((step) => step.id.toLowerCase().includes('push'))).toEqual([expect.objectContaining({ id: 'gapPush', status: 'pending', enabled: false, basis: null, data: null })])
    expect(RECIPE.steps.find((step) => step.id === 'gapMin')!.enabled).toBe(false)
  })
})

describe('밀기 표본(시작판, 판 파일 없이)', () => {
  const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'gapMin' ? { ...step, enabled: true } : step)) }
  // 가: 첫닿자를 기둥 쪽으로 붙여 최소값 밑을 만든다(gapMin.test와 같은 틀).
  const moved = () => {
    const syl = syllable('가')
    const start = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
    const reach = start.boxes!.JU!.x - start.boxes!.CH!.x - start.boxes!.CH!.width
    const boxes = { ...start.boxes!, CH: { ...start.boxes!.CH!, x: start.boxes!.CH!.x + reach - CELL * 4 } }
    return { syllable: syl, boxes, seats: null }
  }
  it('최소값 밑이면 첫닿자만 큰 줄기 반대쪽으로 밀고, 민 뒤 틈은 최소값 이상이다', () => {
    const state = moved()
    const out = pushSample(state, context(1, 400))
    expect(out.before!.below).toBe(true)
    expect(out.after!.below).toBe(false)
    expect(out.after!.gapPx).toBeGreaterThanOrEqual(out.after!.minimumPx!)
    expect(out.moved.x).toBeLessThan(0)
    for (const part of Object.keys(state.boxes) as Part[]) if (part !== 'CH') expect(out.state.boxes![part]).toEqual(state.boxes[part])
    expect(out.shrunk).toEqual({ width: 0, height: 0 })
  })
  it('keep 첫닿자는 안 민다(바이트 같음) — 자취에만 적는다', () => {
    const state = moved()
    const out = pushSample(state, context(1, 400, ['CH']))
    expect(JSON.stringify(out.state)).toBe(JSON.stringify(state))
    expect(out.note).toContain('kept by user')
  })
  it('예외(부르는 쪽이 준 C049 끝 갈래)는 안 민다', () => {
    const state = moved()
    const out = pushSample(state, context(1, 400), true)
    expect(JSON.stringify(out.state)).toBe(JSON.stringify(state))
    expect(out.note).toContain('exempt')
  })
  it('최소값 밑이 아니면 그대로다', () => {
    const syl = syllable('가')
    const start = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
    const state = { syllable: syl, boxes: start.boxes, seats: null }
    const row = measureGap(state, context(1, 400))
    if (typeof row === 'string' || row.row.below) return
    expect(JSON.stringify(pushSample(state, context(1, 400)).state)).toBe(JSON.stringify(state))
  })
})

/** 진짜 판: 카드 2320의 F 위반 후보(400 퍠 · 홽, 900 활 · 홥 · 횅 · 짧) + 섞임 보 겹침(900 홽 · 휨, 위로만)을 밀어 본다. */
const PRESET = RECIPE.steps.find((step) => step.id === 'presetBoard')!
const BOARD = `/mnt/project-files/${PRESET.data?.file ?? ''}`
describe.skipIf(!existsSync(BOARD))('밀기 표본(lrsolo 판)', () => {
  it('F 위반 후보를 밀면 틈이 최소값 이상이 되고 첫닿자는 em 상자 안, 다른 자소는 그대로다', () => {
    const bytes = readFileSync(BOARD)
    loadPresetBoard(JSON.parse(bytes.toString('utf8')), PRESET.data!, createHash('sha256').update(bytes).digest('hex'))
    const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (['presetBoard', 'gapMin'].includes(step.id) ? { ...step, enabled: true } : step)) }
    try {
      for (const [char, weightClass, weight] of [['퍠', 400, 1], ['홽', 400, 1], ['활', 900, 1.9502], ['홥', 900, 1.9502], ['횅', 900, 1.9502], ['짧', 900, 1.9502], ['홽', 900, 1.9502], ['휨', 900, 1.9502]] as const) {
        const syl = syllable(char)
        const start = compose({ syllable: syl, weight, weightClass }, ON)
        const state = { syllable: syl, boxes: start.boxes, seats: null }
        const out = pushSample(state, context(weight, weightClass))
        expect(out.before!.below, char).toBe(true)
        expect(out.after!.below, char).toBe(false)
        const ch = out.state.boxes!.CH!
        expect(ch.x, char).toBeGreaterThanOrEqual(0); expect(ch.y, char).toBeGreaterThanOrEqual(0)
        expect(ch.x + ch.width, char).toBeLessThanOrEqual(1); expect(ch.y + ch.height, char).toBeLessThanOrEqual(1)
        if (weightClass === 900 && (char === '홽' || char === '휨')) { expect(out.moved.x, char).toBe(0); expect(out.moved.y, char).toBeLessThan(0) }
        for (const part of Object.keys(state.boxes!) as Part[]) if (part !== 'CH') expect(out.state.boxes![part], char).toEqual(state.boxes![part])
      }
    } finally { unloadPresetBoard() }
  })
})
