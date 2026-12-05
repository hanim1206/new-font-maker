import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

/**
 * 옛 사다리 기준판(typetalog 이슈 #59, 하니무스 2026-12-06): 빚기 시험판(`/mold-lab`)이 그리는 글자를
 * 기준 커밋 `8e18df0`(PR 68까지)에서 뽑아 둔 값과 견준다. `src-next/mold*`를 건드린 뒤 「옛 결과 그대로」인지 보는 자다.
 *
 * - 견주기: `E2E_LABS=1 npx playwright test ladder-baseline-lab`
 * - 다시 뽑기(기준판을 일부러 바꿨을 때만, 까닭을 PR에 적는다): `LADDER_BASELINE=write E2E_LABS=1 npx playwright test ladder-baseline-lab`
 *
 * 값은 그려진 path의 좌표(글자 칸 0~100)와 글자 칸의 `data-` 값이다. 엔진 코드는 읽지 않는다.
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const FILE = join(HERE, 'ladder-baseline', '8e18df0.json')
const WRITE = process.env.LADDER_BASELINE === 'write'

/** 짜임 여섯 × 넷. 쌍닿자 · 겹받침 · ㅝ · 기둥 둘(ㅐ)을 섞었다. */
const CHARS = '가배써히각난뺄험고수쓰효곡둘쫓흙과뒤쇄의괜뭘줙흰'
/** 굵기 값(400에 곱하는 몫). 99는 벽에서 잘려 가장 굵게가 된다. */
const WEIGHTS = [1, 1.6, 99]
const LADDER_OFF = ['haloSide', 'haloTop', 'haloFinal', 'gapFloor', 'stack900', 'evenGap', 'counterV', 'counterH', 'narrowRound', 'arm900', 'pattern', 'kkokji', 'arm', 'budget', 'finalFollow', 'openWall', 'fence', 'giyeokBend', 'jamoWidenCap', 'centerChKeep']
/** 스위치 묶음: 기본 / 식 D 끔(옛 흐림 선 길) / 사다리 줄 전부 끔 / 노토 칸 바닥. */
const SETS: Record<string, string> = { base: '', roomOff: 'off=roomRule', allOff: `off=${LADDER_OFF.join(',')}`, notoFloor: 'floor=noto' }
/** 좌표를 견줄 때 봐주는 차(글자 칸 100 기준). 기계마다 셈 끝자리가 다를 수 있어 둔 값이다. */
const TOLERANCE = 0.002

interface Shot { room?: string; halo?: string; final?: string; fence?: string; kkokji?: string; heavy?: string; width: string; layers: string[][] }
type Baseline = Record<string, Record<string, Shot>>

const round = (d: string) => d.replace(/-?\d+\.\d+(e-?\d+)?/g, (n) => String(Number(Number(n).toFixed(3))))

async function shoot(page: Page, query: string, weight: number): Promise<Record<string, Shot>> {
  const look = encodeURIComponent(JSON.stringify({ weight }))
  await page.goto(`/mold-lab?preset=static&s=${encodeURIComponent(CHARS)}&look=${look}${query ? `&${query}` : ''}`)
  const read = () => page.evaluate(() => {
    const out: Record<string, { room?: string; halo?: string; final?: string; fence?: string; kkokji?: string; heavy?: string; width: string; layers: string[][] }> = {}
    for (const glyph of document.querySelectorAll<HTMLElement>('[data-testid="mold-line"] [data-char]')) {
      const { char, room, halo, final, fence, kkokji, heavy } = glyph.dataset
      out[char!] = { room, halo, final, fence, kkokji, heavy, width: glyph.style.width, layers: [...glyph.querySelectorAll('svg')].map((svg) => [...svg.querySelectorAll('path')].map((path) => `${path.getAttribute('fill-rule') ?? ''}|${path.getAttribute('d') ?? ''}`)) }
    }
    return out
  })
  // 글자가 다 뜨고, 이어서 읽은 두 번이 같을 때까지 기다린다(판은 한 박자 늦게 그린다).
  let last = ''
  await expect.poll(async () => {
    const now = JSON.stringify(await read())
    const settled = now === last && Object.keys(JSON.parse(now)).length === [...CHARS].length
    last = now
    return settled
  }, { timeout: 30_000, intervals: [500] }).toBe(true)
  const shot = JSON.parse(last) as Record<string, Shot>
  for (const one of Object.values(shot)) one.layers = one.layers.map((paths) => paths.map(round))
  return shot
}

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number)
/** 두 값이 다르면 무엇이 다른지 한 줄, 같으면 null. */
function differs(want: Shot, got: Shot): string | null {
  for (const key of ['room', 'halo', 'final', 'fence', 'kkokji', 'heavy', 'width'] as const) if (want[key] !== got[key]) return `${key}: ${want[key]} → ${got[key]}`
  if (want.layers.length !== got.layers.length) return `층 수 ${want.layers.length} → ${got.layers.length}`
  for (let l = 0; l < want.layers.length; l++) {
    if (want.layers[l].length !== got.layers[l].length) return `층 ${l} path 수 ${want.layers[l].length} → ${got.layers[l].length}`
    for (let p = 0; p < want.layers[l].length; p++) {
      const a = want.layers[l][p], b = got.layers[l][p]
      if (a.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, '#') !== b.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, '#')) return `층 ${l} path ${p} 꼴이 다름`
      const x = numbers(a), y = numbers(b)
      const far = x.findIndex((value, at) => Math.abs(value - y[at]) > TOLERANCE)
      if (far >= 0) return `층 ${l} path ${p} 좌표 ${x[far]} → ${y[far]}`
    }
  }
  return null
}

test.describe.configure({ mode: 'serial' })
const made: Baseline = {}

for (const [name, query] of Object.entries(SETS)) for (const weight of WEIGHTS) {
  const key = `${name}@${weight}`
  test(`옛 사다리 기준판 ${key}`, async ({ page }) => {
    test.setTimeout(90_000)
    const got = await shoot(page, query, weight)
    made[key] = got
    if (WRITE) return
    expect(existsSync(FILE), `기준 값 파일이 없다: ${FILE}`).toBe(true)
    const want = (JSON.parse(readFileSync(FILE, 'utf8')) as { shots: Baseline }).shots[key]
    const bad = [...CHARS].flatMap((char) => { const why = differs(want[char], got[char]); return why ? [`${char} ${why}`] : [] })
    expect(bad, `기준판과 다른 글자(${key})`).toEqual([])
  })
}

test.afterAll(() => {
  if (!WRITE) return
  const want = Object.keys(SETS).length * WEIGHTS.length
  if (Object.keys(made).length !== want) throw new Error(`기준 값을 다 못 뽑았다: ${Object.keys(made).length}/${want}`)
  writeFileSync(FILE, `${JSON.stringify({ base: '8e18df02f96398dc89520be72f88a3bb4363d8b6', page: '/mold-lab?preset=static', chars: CHARS, weights: WEIGHTS, sets: SETS, tolerance: TOLERANCE, shots: made })}\n`)
})
