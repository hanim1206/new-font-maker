// 전시용 개성체(하니무스 12-15): 마음에 드는 값 묶음을 저장해 모아 보기. 프리셋 아님.
// 아티팩트 저장소(db)가 있으면 기기 사이에 남고, 없으면(개발 서버) 이 브라우저에만 남음.

/** pretty = ☆ 예쁨, ugly = 구림(랜덤 범위 다듬는 재료) */
export type Mark = 'pretty' | 'ugly'
export type Saved = { id: string; name: string; at: number; snap: string; box: string; d: string[]; mark: Mark }

type Snap = { docs: { id: string; data(): Record<string, unknown> | undefined }[] }
type DocRef = { set(v: Record<string, unknown>): Promise<void>; update(v: Record<string, unknown>): Promise<void>; delete(): Promise<void> }
type Db = { collection(p: string): { doc(id: string): DocRef; orderBy(f: string, d: 'desc'): { onSnapshot(n: (s: Snap) => void, e: (err: unknown) => void): () => void } } }

const LOCAL = 'stem-lab-gallery-v1'
const COL = 'gallery'

const readLocal = (): Saved[] => {
  try { return (JSON.parse(localStorage.getItem(LOCAL) ?? '[]') as Saved[]).sort((a, b) => b.at - a.at) } catch { return [] }
}
const writeLocal = (all: Saved[]) => { try { localStorage.setItem(LOCAL, JSON.stringify(all)) } catch { /* 자리 없음 */ } }

const asSaved = (id: string, v: Record<string, unknown> | undefined): Saved | null => {
  if (!v || typeof v.snap !== 'string' || !Array.isArray(v.d)) return null
  return { id, name: typeof v.name === 'string' ? v.name : '', at: typeof v.at === 'number' ? v.at : 0, snap: v.snap, box: typeof v.box === 'string' ? v.box : '0 0 1000 1000', d: v.d.filter((x): x is string => typeof x === 'string'), mark: v.mark === 'ugly' ? 'ugly' : 'pretty' }
}

export type Gallery = {
  /** 저장소 쪽 목록을 따라감. 되돌린 함수로 끊음 */
  watch(on: (all: Saved[]) => void): () => void
  save(item: Saved): Promise<void>
  rename(id: string, name: string): Promise<void>
  remove(id: string): Promise<void>
}

export function openGallery(): Gallery {
  let listeners: ((all: Saved[]) => void)[] = []
  const emitLocal = () => { const all = readLocal(); listeners.forEach((f) => f(all)) }
  const claude = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude
  const ready: Promise<Db | null> = claude?.use ? claude.use('db').then((x) => (x as Db | null) ?? null, () => null) : Promise.resolve(null)
  return {
    watch(on) {
      listeners.push(on)
      on(readLocal())
      let off = () => {}
      let live = true
      void ready.then((store) => {
        if (!live || !store) return
        off = store.collection(COL).orderBy('at', 'desc').onSnapshot(
          (s) => on(s.docs.map((d) => asSaved(d.id, d.data())).filter((x): x is Saved => !!x)),
          () => {})
      })
      return () => { live = false; off(); listeners = listeners.filter((f) => f !== on) }
    },
    async save(item) {
      const store = await ready
      if (store) { const { id, ...rest } = item; await store.collection(COL).doc(id).set(rest); return }
      writeLocal([item, ...readLocal()]); emitLocal()
    },
    async rename(id, name) {
      const store = await ready
      if (store) { await store.collection(COL).doc(id).update({ name }); return }
      writeLocal(readLocal().map((x) => x.id === id ? { ...x, name } : x)); emitLocal()
    },
    async remove(id) {
      const store = await ready
      if (store) { await store.collection(COL).doc(id).delete(); return }
      writeLocal(readLocal().filter((x) => x.id !== id)); emitLocal()
    },
  }
}
