import { useSyncExternalStore } from 'react'

/**
 * 보정 끄기 스위치(보정 사다리, 하니무스 2026-11-29). 엔진 보정 단계는 `off(이름)`이 참이면 그 단계를 건너뛴다.
 * 값이나 공식은 바꾸지 않는다 — 건너뛸지 말지만 정한다.
 *
 * 두 겹이다.
 * - 판 전체 = 사다리 패널에서 고른 끈 목록(`setOff`). 처음 값은 주소 `?off=a,b`(보정 사전 캡처와 같은 이름), `?evenGap=stem`이면 `evenGap`도 끈다.
 * - 그림 하나 = 비교 그림처럼 판과 다른 목록으로 그릴 때 `MoldGlyph`가 그리는 동안만 잠깐 바꿔 끼운다(`beginOffScope` · `endOffScope`).
 */
const fromUrl = (): string[] => {
  if (typeof window === 'undefined') return []
  const q = new URLSearchParams(window.location.search)
  const list = (q.get('off') ?? '').split(',').filter(Boolean)
  if (q.get('evenGap') === 'stem' && !list.includes('evenGap')) list.push('evenGap')
  // 사다리 바닥 `?floor=flat` = 민짜 칸(`moldFloor.ts`의 notoJamo).
  if (q.get('floor') === 'flat' && !list.includes('notoJamo')) list.push('notoJamo')
  // 바닥 기본 = 평균 칸(avgFloor, 하니무스 2026-11-29 「평균을 기본으로」). `?floor=noto`면 노토 칸.
  if (q.get('floor') !== 'noto' && q.get('floor') !== 'flat' && !list.includes('avgFloor')) list.push('avgFloor')
  return list
}

let board: readonly string[] = fromUrl()
let boardKey = keyOf(board)
let scope: ReadonlySet<string> | null = null
const listeners = new Set<() => void>()

/** 끈 목록을 늘 같은 순서의 글자 하나로(그림 다시 그리기 열쇠). */
export function keyOf(list: Iterable<string>): string {
  return [...new Set(list)].sort().join(',')
}

/** 이 보정을 건너뛸까. 그리는 중인 그림이 따로 목록을 가졌으면 그것, 아니면 판 전체 목록. */
export const off = (name: string): boolean => (scope ? scope.has(name) : board.includes(name))

export function setOff(list: Iterable<string>): void {
  const next = keyOf(list)
  if (next === boardKey) return
  board = next ? next.split(',') : []
  boardKey = next
  listeners.forEach((fn) => fn())
}

export const boardOff = (): readonly string[] => board

/** 판 전체 끈 목록의 열쇠. 바뀌면 다시 그린다. */
export function useBoardOff(): string {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => boardKey, () => boardKey)
}

/** 그림 하나를 그리는 동안만 목록을 바꿔 끼운다. 그리기 끝에 꼭 `endOffScope`. */
export function beginOffScope(key: string): void {
  scope = key === boardKey ? null : new Set(key ? key.split(',') : [])
}
export function endOffScope(): void {
  scope = null
}
