import { useEffect, useMemo, useState } from 'react'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { ChoiceGroup, ChoiceItem } from '../components/ui/choice-group'
import { Input } from '../components/ui/input'
import { Pressable } from '../components/ui/pressable'
import type { Stem } from '../stemEngine/types'
import { DEFAULT_STEM_FONT_SETTINGS } from '../stemExport/glyphs'
import { unpackFile, WEIGHTS, type Preset, type Weight } from './data'
import { spectrumBends } from './presets'
import { inkOf, lookOf, makeGlyph, STEM_T } from './StemLabPage'
import styles from './PresetCompare.module.css'

/**
 * 프리셋 비교 판(지금 ↔ 새): 같은 자리에서 바꿔 가며 본다. 그리는 길은 시험판 · 폰트 받기와 같다(makeGlyph → inkOf, 처음 값 그대로).
 * 자료는 scripts/preset-compare-artifact/build.mjs가 옆에 쓴 data/*.json.
 */
interface Info { newChars: number; drawable: number; kept: string; stemT: Record<string, [number, number, number]>; top: Record<string, [string, number][]> }
type Mode = Preset | 'both'
type View = 'text' | 'weights' | 'top'

const packs = new Map<string, Promise<Map<string, Stem[]>>>()
const getJson = async (name: string): Promise<unknown> => {
  const res = await fetch(`./data/${name}.json`)
  if (!res.ok) throw new Error(`${name}: ${res.status}`)
  return res.json()
}
const pack = (preset: Preset, w: Weight) => {
  const key = `${preset}-${w}`
  let got = packs.get(key)
  if (!got) { got = getJson(key).then(unpackFile); got.catch(() => packs.delete(key)); packs.set(key, got) }
  return got
}
const S = DEFAULT_STEM_FONT_SETTINGS
const BENDS = spectrumBends(S.spec, S.seed)
const LOOK = lookOf(S.st, S.space)
const toD = (ink: MultiPolygon) => ink.map((poly) => poly.map((ring) => `M${ring.map(([x, y]) => `${(x * 1000).toFixed(1)} ${(y * 1000).toFixed(1)}`).join('L')}Z`).join('')).join('')
const drawn = new Map<string, string>()

/** 글자 하나 두 벌: 지금 · 새 */
function Pair({ char, weight, mode, info, sets }: { char: string; weight: Weight; mode: Mode; info: Info; sets: Sets | undefined }) {
  const d = (preset: Preset) => {
    const key = `${preset}-${weight}-${char}`
    const hit = drawn.get(key)
    if (hit !== undefined) return hit
    const stems = sets?.[preset].get(char)
    if (!stems) return ''
    const thin = (preset === 'wide' ? info.stemT[weight] : STEM_T[weight])[1]
    const gap = ((S.gapPct / 100) * thin) / 1000
    const made = makeGlyph(stems, BENDS, 1, gap, 'keep', S.st)
    const out = toD(inkOf(made.stems, made.cuts, gap, LOOK, stems))
    drawn.set(key, out)
    return out
  }
  const empty = sets && !sets.wide.has(char)
  return <svg viewBox="-20 -20 960 1000" className={styles.glyph} data-char={char} data-weight={weight} aria-label={char} role="img">
    {empty ? <text x={460} y={760} textAnchor="middle" fontSize={760} className={styles.none}>{char}</text>
      : mode === 'both' ? <><path d={d('now')} className={styles.now} fillRule="evenodd" /><path d={d('wide')} className={styles.wide} fillRule="evenodd" /></>
        : <path d={d(mode)} className={styles.ink} fillRule="evenodd" />}
  </svg>
}
type Sets = Record<Preset, Map<string, Stem[]>>

export function PresetCompare() {
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>('wide')
  const [view, setView] = useState<View>('text')
  const [weight, setWeight] = useState<Weight>(400)
  const [text, setText] = useState('사진 속 지하철 소리가 잦아들자 우체국 창문이 환했다')
  const [char, setChar] = useState('장')
  const [sets, setSets] = useState<Partial<Record<Weight, Sets>>>({})
  useEffect(() => { getJson('info').then((v) => setInfo(v as Info), () => setError('자료를 못 불러왔어요. 새로 고쳐 주세요.')) }, [])
  const need = useMemo(() => (view === 'weights' ? [...WEIGHTS] : [weight]), [view, weight])
  useEffect(() => {
    let live = true
    for (const w of need) void Promise.all([pack('now', w), pack('wide', w)]).then(
      ([now, wide]) => { if (live) setSets((cur) => (cur[w] ? cur : { ...cur, [w]: { now, wide } })) },
      () => { if (live) setError('자료를 못 불러왔어요. 새로 고쳐 주세요.') })
    return () => { live = false }
  }, [need])
  const kept = useMemo(() => new Set(info?.kept ?? ''), [info])
  const words = text.trim().split(/\s+/)
  const mark = (c: string) => (kept.has(c) ? <i className={styles.dot} aria-label="지금 값" /> : null)
  const open = (c: string) => { setChar(c); setView('weights') }

  return <main className={styles.page}>
    <header className={styles.head}>
      <h1>프리셋 비교</h1>
      {info && <p data-testid="pc-count">새 값 {info.newChars.toLocaleString()}자 / {info.drawable.toLocaleString()}자</p>}
    </header>
    <ChoiceGroup variant="segment" aria-label="보기" className={styles.tabs}>
      {([['text', '문장'], ['weights', '굵기 아홉'], ['top', '많이 바뀐 글자']] as const).map(([id, name]) => <ChoiceItem key={id} checked={view === id} onClick={() => setView(id)}>{name}</ChoiceItem>)}
    </ChoiceGroup>
    <section className={styles.board} data-view={view} aria-busy={!info}>
      {error ? <p>{error}</p> : !info ? null
        : view === 'text' ? <div className={styles.line}>{words.map((word, i) => <span key={i} className={styles.word}>{[...word].map((c, k) => <Pressable key={k} className={styles.cell} onClick={() => open(c)} aria-label={`${c} 굵기 아홉 보기`}><Pair char={c} weight={weight} mode={mode} info={info} sets={sets[weight]} />{mark(c)}</Pressable>)}</span>)}</div>
          : view === 'weights' ? <div className={styles.nine}>{WEIGHTS.map((w) => <figure key={w}><Pair char={char} weight={w} mode={mode} info={info} sets={sets[w]} /><figcaption>{w}</figcaption></figure>)}</div>
            : <div className={styles.nine}>{(info.top[weight] ?? []).map(([c, u]) => <Pressable key={c} className={styles.top} onClick={() => open(c)} aria-label={`${c} 굵기 아홉 보기`}><Pair char={c} weight={weight} mode={mode} info={info} sets={sets[weight]} /><small>{u}u</small></Pressable>)}</div>}
    </section>
    <footer className={styles.foot}>
      <ul className={styles.legend}>
        <li data-off={mode !== 'both' || undefined}><i className={styles.nowKey} />지금</li><li data-off={mode !== 'both' || undefined}><i className={styles.wideKey} />새</li><li><i className={styles.dot} />아직 지금 값</li>
      </ul>
      <ChoiceGroup variant="segment" aria-label="프리셋" className={styles.modes}>
        {([['now', '지금'], ['wide', '새'], ['both', '겹침']] as const).map(([id, name]) => <ChoiceItem key={id} checked={mode === id} onClick={() => setMode(id)} data-testid={`pc-${id}`}>{name}</ChoiceItem>)}
      </ChoiceGroup>
      <ChoiceGroup variant="segment" aria-label="굵기" className={styles.weights} data-off={view === 'weights' || undefined}>
        {WEIGHTS.map((w) => <ChoiceItem key={w} checked={weight === w && view !== 'weights'} disabled={view === 'weights'} onClick={() => setWeight(w)}>{w}</ChoiceItem>)}
      </ChoiceGroup>
      {view === 'weights'
        ? <Input id="pc-char" aria-label="볼 글자" value={char} onChange={(e) => setChar(e.target.value)} onBlur={() => setChar((c) => [...c.trim()].pop() ?? '장')} className={styles.input} />
        : <Input id="pc-text" aria-label="볼 문장" value={text} onChange={(e) => { setText(e.target.value); setView('text') }} className={styles.input} />}
    </footer>
  </main>
}
