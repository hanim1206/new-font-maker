import type { BoxConfig, Part } from '../../src/types'
import spec from './recipe.json'
import { gapMin } from './gapMin'
import { seat } from './seat'
import { presetBoard } from './presetBoard'
import { startBoard } from './startBoard'
import { visCenter } from './visCenter'
import type { Boxes, EngineState, GlyphInput, GlyphResult, Materials, Recipe, StepFn, StepSpec, StepStatus, StepTrace } from './types'

/** 차림표(단계 차례 · 승인 근거 · 재료 판). 켤 수 있는 것은 여기 적힌 줄뿐이다. */
export const RECIPE = spec as Recipe

/** 단계 계산의 등록부. 승인된 식이 생길 때 한 줄씩 는다. 지금은 시작판 · 잠정 프리셋(꺼 둠) · 식 D 자리(꺼 둠) · 틈 최소값(꺼 둠, 재기만) · 획 앉히기다 — 나머지 단계는 미정이다. */
export const STEPS: Readonly<Record<string, StepFn>> = { startBoard, presetBoard, visCenter, gapMin, seat }

/** sha256을 16진수로 적은 글자 수. */
const SHA256_HEX_LENGTH = 64
const SHA256 = new RegExp(`^[0-9a-f]{${SHA256_HEX_LENGTH}}$`)
const PARTS: readonly Part[] = ['CH', 'JU', 'JU_H', 'JU_V', 'JO']
const NONE: Materials = { shape: [], nameTable: 0, constants: {} }

/** 차림표가 약속을 지키는지. 어긴 줄을 글로 돌려준다(없으면 빈 목록). */
export function recipeProblems(recipe: Recipe, steps: Readonly<Record<string, StepFn>> = STEPS): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const step of recipe.steps) {
    if (seen.has(step.id)) out.push(`${step.id}: 같은 이름이 두 번`)
    seen.add(step.id)
    if (step.status === 'pending' && step.enabled) out.push(`${step.id}: 미정 단계는 켤 수 없다`)
    if (step.status === 'ready' && !step.basis) out.push(`${step.id}: 승인 근거가 없다`)
    if (step.status === 'ready' && !steps[step.id]) out.push(`${step.id}: 계산이 등록되지 않았다`)
    if (step.data && !SHA256.test(step.data.sha256)) out.push(`${step.id}: 재료 지문이 sha256이 아니다`)
    if (step.data && !(step.data.file && step.data.version && step.data.source && step.data.unit)) out.push(`${step.id}: 재료의 자리 · 판 · 출처 · 단위가 비었다`)
  }
  return out
}

const sameBox = (a: BoxConfig | undefined, b: BoxConfig | undefined) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
const changedParts = (before: Boxes | null, after: Boxes | null) => PARTS.filter((part) => !sameBox(before?.[part], after?.[part]))

function statusOf(step: StepSpec, input: GlyphInput, steps: Readonly<Record<string, StepFn>>): Exclude<StepStatus, 'no-data'> {
  if (step.status === 'pending' || !steps[step.id]) return 'pending'
  if (!step.enabled || input.off?.has(step.id)) return 'off'
  return 'applied'
}

/**
 * 한 글자를 차림표 차례로 지나게 한다.
 * - 미정 · 끈 단계는 들어온 값을 그대로 넘긴다(옛 보정으로 대신 채우지 않는다).
 * - 손으로 옮긴 칸(`keep`)은 단계가 옮겨도 되돌린다.
 * - 단계마다 앞뒤 칸 · 근거 · 재료 판 · 상태가 자취에 남는다.
 */
export function compose(input: GlyphInput, recipe: Recipe = RECIPE, steps: Readonly<Record<string, StepFn>> = STEPS): GlyphResult {
  const problems = recipeProblems(recipe, steps)
  if (problems.length) throw new Error(`차림표가 약속을 어겼다: ${problems.join(' / ')}`)
  const keep = input.keep ?? new Set<Part>()
  let state: EngineState = { syllable: input.syllable, boxes: input.boxes ?? null, seats: null }
  const trace: StepTrace[] = []
  const total: Materials = { shape: [], nameTable: 0, constants: {} }
  for (const step of recipe.steps) {
    const before = state.boxes
    const mark = (status: StepStatus, after: Boxes | null, kept: Part[], materials: Materials, note: string, detail: readonly object[] = []) =>
      trace.push({ id: step.id, name: step.name, status, basis: step.basis, data: step.data, before, after, seats: state.seats, moved: changedParts(before, after), kept, materials, note, detail })
    const status = statusOf(step, input, steps)
    if (status !== 'applied') { mark(status, before, [], NONE, step.note); continue }
    const out = steps[step.id](state, { weight: input.weight, weightClass: input.weightClass, keep, cap: input.cap ?? 'butt', spec: step, ...(input.gapTag ? { gapTag: input.gapTag } : {}) })
    if (!out.state.boxes) { mark('no-data', before, [], NONE, out.note ?? step.note); continue }
    const kept = changedParts(before, out.state.boxes).filter((part) => keep.has(part))
    const boxes: Boxes = kept.length ? { ...out.state.boxes } : out.state.boxes
    for (const part of kept) { if (before?.[part]) boxes[part] = before[part]; else delete boxes[part] }
    state = { syllable: out.state.syllable, boxes, seats: out.state.seats }
    total.shape.push(...out.materials.shape.filter((name) => !total.shape.includes(name)))
    total.nameTable += out.materials.nameTable
    Object.assign(total.constants, out.materials.constants)
    mark('applied', boxes, kept, out.materials, out.note ?? '', out.detail)
  }
  return { syllable: state.syllable, boxes: state.boxes, seats: state.seats, trace, materials: total }
}
