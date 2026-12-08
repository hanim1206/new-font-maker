import type { BoxConfig, DecomposedSyllable, Part, StrokeLinecap } from '../../src/types'

/**
 * 새 연구 엔진(형태 식 엔진)의 약속(typetalog 이슈 #59, 하니무스 2026-12-06).
 * 옛 사다리(`src-next/mold*`)와 따로 도는 계산이다. 획과 칸을 받아 획과 칸을 돌려주고, 단계마다 무엇을 했는지 자취를 남긴다.
 * 옛 보정 · 상수 · 스위치 · 노토 칸을 가져오지 않는다(`boundary.test.ts`가 막는다).
 */

/** 자소별 칸. 단위는 글자 칸(em 상자) 0~1 하나다. 뜻은 둘 — 잉크 상자(`boxes`)와 획을 담을 칸(`seats`). */
export type Boxes = Partial<Record<Part, BoxConfig>>

export interface GlyphInput {
  /** 글자와 자소 획(사용자 획 그대로). */
  syllable: DecomposedSyllable
  /** 들어오는 칸. 없으면 「자료 없음」에서 시작하고, 시작판 단계가 채운다. */
  boxes?: Boxes | null
  /** 굵기(400에 곱하는 몫). */
  weight: number
  /** 굵기 이름(100~900). 굵기별 자료(잠정 프리셋)만 읽는다. 없으면 그 단계는 자료 없음. */
  weightClass?: number
  /** 사용자가 손으로 옮긴 칸. 어느 단계도 이 칸을 옮기지 못한다(C037). */
  keep?: ReadonlySet<Part>
  /** 끈 단계 이름. 전역 목록을 읽지 않고 이 값만 본다. */
  off?: ReadonlySet<string>
  /** 획 끝 모양의 기본값(획마다 따로 정한 것이 먼저다). 없으면 잘림. */
  cap?: StrokeLinecap
  /**
   * 틈 밀기 갈래(부르는 쪽이 C049 이름 목록으로 가름, 비버 카드 0400 ⓒ 입력 칸). 엔진은 자모 이름 표를 갖지 않는다.
   * exempt = 끝 갈래 예외(안 밂) · review = 따로 검수(안 밂, 꼬리표만 자취에). 없으면 밀 수 있는 칸.
   */
  gapTag?: GapTag
}

/** 틈 밀기 갈래 꼬리표. 판정이 아니다. */
export type GapTag = 'exempt' | 'review'

/** 단계가 쓴 데이터의 판. */
export interface MaterialRef {
  /** 연구 저장소 안 자리. */
  file: string
  /** 판 이름. */
  version: string
  /** 파일 지문(sha256, 16진수 64자). */
  sha256: string
  /** 무엇에서 쟀나(뿌리 · 가르기 판 · 날짜). */
  source: string
  /** 정본 / 실험 결과 / 가설 / 연구 기준 · 임시 출발점 / 잠정(검수 전, 판정 재료 아님). */
  label: 'canon' | 'result' | 'hypothesis' | 'start' | 'provisional'
  /** 엔진 단위(글자 칸 0~1)로 옮길 때 쓴 원래 단위와 원점. */
  unit: string
}

/** 차림표의 한 줄. */
export interface StepSpec {
  id: string
  name: string
  /** ready = 식과 재료가 승인됨. pending = 미정(아무것도 안 하고 그대로 넘긴다). */
  status: 'ready' | 'pending'
  enabled: boolean
  /** 승인 근거(정본 번호나 결정 이슈). ready면 꼭 있어야 한다. */
  basis: string | null
  data: MaterialRef | null
  /** 왜 미정인지, 무엇을 기다리는지. */
  note: string
}
export interface Recipe {
  schema: 'form-engine-recipe-v1'
  steps: StepSpec[]
}

/** 재료표(R058): 형태에서 잰 것 / 이름 표 칸 수 / 상수. */
export interface Materials {
  shape: string[]
  nameTable: number
  constants: Record<string, number>
}

export interface EngineState {
  syllable: DecomposedSyllable
  /** 자소별 잉크 상자(검은 부분의 끝). 단계들이 다루는 것은 이것이다. */
  boxes: Boxes | null
  /** 획을 담을 칸(가운데선이 놓이는 칸). 「획 앉히기」 단계가 잉크 상자에서 만든다. 그 전에는 null. */
  seats: Boxes | null
}
export interface StepContext {
  weight: number
  weightClass?: number
  keep: ReadonlySet<Part>
  cap: StrokeLinecap
  spec: StepSpec
  /** GlyphInput.gapTag 그대로(틈 밀기 단계만 읽음). */
  gapTag?: GapTag
}
export interface StepOutcome {
  state: EngineState
  materials: Materials
  note?: string
  /** 단계가 잰 것(줄마다 한 묶음). 견줌 표 · 검사용. */
  detail?: readonly object[]
}
/** 단계 하나의 계산. 받은 값을 고치지 않고 새 값을 돌려준다. */
export type StepFn = (state: EngineState, context: StepContext) => StepOutcome

/** applied = 계산함 · off = 꺼 둠 · pending = 미정 · no-data = 켰지만 이 글자에 쓸 자료가 없음. applied가 아니면 들어온 값을 그대로 넘긴다. */
export type StepStatus = 'applied' | 'off' | 'pending' | 'no-data'

export interface StepTrace {
  id: string
  name: string
  status: StepStatus
  basis: string | null
  data: MaterialRef | null
  before: Boxes | null
  after: Boxes | null
  /** 이 단계 뒤의 획 칸(앉히기 전이면 null). */
  seats: Boxes | null
  /** 이 단계가 칸을 바꾼 자소. */
  moved: Part[]
  /** 단계가 옮기려 했지만 손으로 옮긴 칸이라 되돌린 자소. */
  kept: Part[]
  materials: Materials
  note: string
  /** 단계가 잰 것(계산한 단계만). */
  detail: readonly object[]
}

export interface GlyphResult {
  syllable: DecomposedSyllable
  /** 최종 칸. 시작판이 없고 들어온 칸도 없으면 null(자료 없음). */
  boxes: Boxes | null
  /** 획을 담을 칸. 앉히기 단계가 안 돌았으면 null. */
  seats: Boxes | null
  trace: StepTrace[]
  /** 계산한 단계들의 재료를 합친 것. */
  materials: Materials
}
