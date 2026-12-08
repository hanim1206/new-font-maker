import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { RECIPE, STEPS, recipeProblems } from './index'

/**
 * 새 연구 엔진의 울타리(typetalog 이슈 #59).
 * 옛 사다리 · 옛 보정 · 노토 칸 · 옛 상수 표를 바로도, 건너서도 가져오지 못하게 막는다.
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const rel = (file: string) => relative(ROOT, file).split('\\').join('/')

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
const isCode = (file: string) => /\.(ts|tsx)$/.test(file)
const isTest = (file: string) => /\.test\.tsx?$/.test(file)

const ENGINE_FILES = walk(HERE)
const ENGINE_SOURCE = ENGINE_FILES.filter((file) => isCode(file) && !isTest(file))

/** 엔진이 폴더 밖에서 가져와도 되는 것: 공용 타입뿐, 그것도 타입으로만. */
const OUTSIDE_TYPES = 'src/types/index.ts'
/** 폴더 밖에서 엔진을 가져다 써도 되는 파일. 화면 · 제품에 잇는 일은 따로 승인받는다 — 지금은 검증 도구 하나뿐이다. */
const USERS_ALLOWED: string[] = ['scripts/form-engine/verify_seat_render.ts']
/** 건너서라도 닿으면 안 되는 옛 것(파일 이름 조각). */
const FORBIDDEN = [
  'mold', 'Mold', 'haloPlacement', 'notoModel', 'notoPreset', 'fenceBand', 'seamShift', 'gapDrag', 'strokeLab',
  'safeZoneFloor', 'formulaInitialRight', 'placement', 'Placement', 'stores/', 'components/',
]

interface Import { from: string; typeOnly: boolean }
function importsOf(file: string): Import[] {
  const text = readFileSync(file, 'utf8')
  const out: Import[] = []
  const statement = /(?:^|\n)\s*(import|export)\s+(type\s+)?[^'"`;]*?\sfrom\s+['"]([^'"]+)['"]/g
  for (const hit of text.matchAll(statement)) out.push({ from: hit[3], typeOnly: !!hit[2] })
  for (const hit of text.matchAll(/(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g)) out.push({ from: hit[1], typeOnly: false })
  for (const hit of text.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ from: hit[1], typeOnly: false })
  return out
}
function resolveLocal(file: string, from: string): string | null {
  if (!from.startsWith('.')) return null
  const base = resolve(dirname(file), from)
  for (const tail of ['', '.ts', '.tsx', '.json', '/index.ts', '/index.tsx']) {
    const candidate = base + tail
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  throw new Error(`${rel(file)}: ${from} 을 못 찾음`)
}
/** 엔진 소스에서 시작해 가져오기를 끝까지 따라간 파일 모두. */
function reach(): string[] {
  const seen = new Set<string>()
  const queue = [...ENGINE_SOURCE]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    if (!isCode(file)) continue
    for (const one of importsOf(file)) {
      const next = resolveLocal(file, one.from)
      if (next) queue.push(next)
    }
  }
  return [...seen].map(rel).sort()
}

const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const stripStrings = (text: string) => text.replace(/`[^`]*`/g, '``').replace(/'[^'\n]*'/g, "''").replace(/"[^"\n]*"/g, '""')

describe('새 연구 엔진 울타리', () => {
  it('바로 가져오는 것은 폴더 안 파일과 공용 타입(타입으로만)뿐이다', () => {
    const bad: string[] = []
    for (const file of ENGINE_SOURCE) {
      for (const one of importsOf(file)) {
        const target = resolveLocal(file, one.from)
        if (!target) { bad.push(`${rel(file)} → ${one.from} (바깥 꾸러미)`); continue }
        if (target.startsWith(HERE)) continue
        if (rel(target) === OUTSIDE_TYPES && one.typeOnly) continue
        bad.push(`${rel(file)} → ${rel(target)}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('건너서 닿는 파일도 폴더 안과 공용 타입뿐이고, 옛 사다리 · 옛 보정 · 노토 칸에 닿지 않는다', () => {
    const reached = reach()
    const outside = reached.filter((file) => !file.startsWith(rel(HERE) + '/'))
    expect(outside).toEqual([OUTSIDE_TYPES])
    expect(reached.filter((file) => FORBIDDEN.some((piece) => file.includes(piece)))).toEqual([])
  })

  it('공용 타입 파일은 아무것도 가져오지 않는다(건너는 길이 없다)', () => {
    expect(importsOf(join(ROOT, OUTSIDE_TYPES))).toEqual([])
  })

  it('폴더 밖에서 엔진을 가져다 쓰는 것은 검증 도구뿐이다(화면 · 제품 · OTF 그대로)', () => {
    const users = ['src', 'src-next', 'tests', 'scripts']
      .map((dir) => join(ROOT, dir))
      .filter((dir) => existsSync(dir))
      .flatMap(walk)
      .filter((file) => /\.(ts|tsx|js|cjs|mjs)$/.test(file) && !file.startsWith(HERE))
      .filter((file) => /['"][^'"]*formEngine[^'"]*['"]/.test(readFileSync(file, 'utf8')))
      .map(rel)
    expect(users).toEqual(USERS_ALLOWED)
  })

  it('코드와 차림표에 자모 글자가 없다(이름으로 가르는 표를 못 숨긴다)', () => {
    const jamo = /[\u1100-\u11ff\u3131-\u318e\ua960-\ua97f\ud7b0-\ud7ff]/
    const bad = ENGINE_FILES.filter((file) => !isTest(file))
      .filter((file) => jamo.test(isCode(file) ? stripComments(readFileSync(file, 'utf8')) : readFileSync(file, 'utf8')))
      .map(rel)
    expect(bad).toEqual([])
  })

  it('이름 없는 숫자가 없다(0과 1, 그리고 이름 붙인 상수 줄만)', () => {
    const named = /^\s*(export\s+)?const\s+[A-Z][A-Z0-9_]*\s*=\s*-?[\d.]+\s*$/
    const bad: string[] = []
    for (const file of ENGINE_SOURCE) {
      stripStrings(stripComments(readFileSync(file, 'utf8'))).split('\n').forEach((line, index) => {
        if (named.test(line)) return
        for (const hit of line.matchAll(/(?<![\w$.])\d+(?:\.\d+)?(?![\w$])/g)) {
          if (hit[0] !== '0' && hit[0] !== '1') bad.push(`${rel(file)}:${index + 1} ${hit[0]}`)
        }
      })
    }
    expect(bad).toEqual([])
  })

  it('엔진 코드는 전역 값(주소 · 창 · 저장소)을 읽지 않는다', () => {
    const globals = /\b(window|document|location|localStorage|sessionStorage|globalThis|process)\b/
    const bad = ENGINE_SOURCE.filter((file) => globals.test(stripStrings(stripComments(readFileSync(file, 'utf8'))))).map(rel)
    expect(bad).toEqual([])
  })
})

describe('차림표', () => {
  it('약속을 어긴 줄이 없다', () => {
    expect(recipeProblems(RECIPE)).toEqual([])
  })
  it('켠 것은 시작판과 획 앉히기뿐이다. 잠정 프리셋 · 식 D 자리 · 틈 최소값은 계산이 있지만 꺼 두었고, 나머지는 미정이고 꺼져 있으며 계산도 등록돼 있지 않다', () => {
    expect(RECIPE.steps.map((step) => step.id)).toEqual(['startBoard', 'presetBoard', 'size', 'visCenter', 'share', 'gapMin', 'gapPush', 'heavy', 'seat'])
    expect(RECIPE.steps.filter((step) => step.enabled).map((step) => step.id)).toEqual(['startBoard', 'seat'])
    expect(RECIPE.steps.filter((step) => step.status === 'ready').map((step) => step.id)).toEqual(['startBoard', 'presetBoard', 'visCenter', 'gapMin', 'seat'])
    expect(RECIPE.steps.filter((step) => !['startBoard', 'presetBoard', 'visCenter', 'gapMin', 'seat'].includes(step.id) && (step.status !== 'pending' || step.enabled || step.basis || step.data))).toEqual([])
    expect(Object.keys(STEPS)).toEqual(['startBoard', 'presetBoard', 'visCenter', 'gapMin', 'seat'])
  })
})
