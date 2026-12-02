import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Copy, X } from 'lucide-react'
import { Button } from './components/ui/button'
import { ChoiceGroup, ChoiceItem } from './components/ui/choice-group'
import { Switch } from './components/ui/switch'
import { dataUrlOf, inkPngOf, STICKER_COLORS } from './inkPng'
import { SentenceSheetControls, SentenceSheetRun } from './SentenceSheet'
import { useSentenceSheet } from './sentenceSheetState'
import editorStyles from './CalibrationSentenceEditor.module.css'
import styles from './MoldLabPage.module.css'

/** 스티커 테두리 두께(글자 칸 100 기준). */
const STICKER_EDGE = 7

/**
 * 글자 스티커(하니무스 2026-12-02 「인스타 스티커」 · 「V1로 ㄱ」 · 「스타일가이드 맞춰서」).
 * 위는 V1 문장 시트 그대로(글자를 누르면 그 자리에 커서, 엔터로 줄바꿈, 아래 떠 있는 단추 바), 아래는 색 · 테두리와 투명 PNG 그림.
 * 그림은 위 문장 줄에 그려진 글자의 path를 캔버스에 칠한 것(`inkPng.ts`). 아티팩트는 파일 받기가 막혀 길게 눌러 저장 · 그림 복사.
 */
export function StickerSheet({ initial, renderGlyph, onClose }: {
  initial: string
  /** 빚기 엔진 글자(문지르기 판과 같은 값). */
  renderGlyph: (char: string, size: number) => ReactNode
  onClose: (text: string) => void
}) {
  const [text, setText] = useState(initial)
  const box = useRef<HTMLElement>(null)
  const sheet = useSentenceSheet({
    sentence: text,
    rootRef: box,
    measureHeight: () => null,
    onType: setText,
    onRoll: setText,
    onClear: () => setText(''),
  })
  // 열리자마자 펼친 줄(커서는 끝).
  useEffect(() => { sheet.openSheet() }, []) // eslint-disable-line react-hooks/exhaustive-deps -- 열 때 한 번
  const close = () => { sheet.closeSheet(); onClose(text) }

  const [fill, setFill] = useState<string>(STICKER_COLORS[0].value)
  const [edgeOn, setEdgeOn] = useState(false)
  const [edge, setEdge] = useState<string>(STICKER_COLORS[1].value)
  const [png, setPng] = useState<{ url: string; blob: Blob } | null>(null)
  const [note, setNote] = useState('')
  const chars = useMemo(() => [...text], [text])
  // 글 · 색 · 테두리가 바뀌면 조금 기다렸다 다시 그린다. 위 문장 줄에 보이는 글자 그림을 그대로 칠한다
  // (안 보이게 따로 그린 글자는 아이폰에서 홀자 · 받침이 빠졌다 — 하니무스 2026-12-02 캡처 두 번).
  useEffect(() => {
    let live = true
    const timer = window.setTimeout(() => requestAnimationFrame(async () => {
      const root = box.current
      if (!root || !live) return
      // 굵은 글자는 층(닿자 · 홀자 · 받침)마다 SVG가 따로라 전부 모은다(첫 SVG만 쓰면 홀자가 빠진다).
      const glyphs = chars.map((_, at) => [...root.querySelectorAll<SVGSVGElement>(`[data-char-index="${at}"] svg`)])
      const blob = await inkPngOf(glyphs, chars, { fill, outline: edgeOn ? edge : null, outlineWidth: STICKER_EDGE })
      if (!live) return
      setPng(blob ? { url: await dataUrlOf(blob), blob } : null)
    }), 250)
    return () => { live = false; window.clearTimeout(timer) }
  }, [chars, fill, edgeOn, edge, renderGlyph, sheet.em])
  const copyPng = async () => {
    if (!png) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png.blob })])
      setNote('그림을 복사했어요')
    } catch {
      setNote('이 화면에선 복사가 막혀 있어요 · 그림을 길게 눌러 저장해 주세요')
    }
  }

  const renderChar = (char: string, index: number) => /\s/u.test(char)
    ? <span key={index} className={editorStyles.spaceGlyph} style={{ inlineSize: '.5em' }} data-char-index={index} aria-label="공백">{char}</span>
    : <span key={index} className={styles.stickerGlyph} data-char-index={index}>{renderGlyph(char, sheet.em)}</span>
  const colors = (label: string, value: string, set: (value: string) => void, disabled?: boolean, testId?: string) =>
    <ChoiceGroup variant="segment" aria-label={label} className={styles.stickerColors} data-testid={testId}>
      {STICKER_COLORS.map((color) => <ChoiceItem key={color.value} checked={value === color.value} disabled={disabled} onClick={() => set(color.value)} aria-label={`${label} ${color.name}`} data-testid={`${testId}-${color.name}`}>
        <span className={styles.stickerDot} style={{ '--dot': color.value } as CSSProperties} aria-hidden="true" />
      </ChoiceItem>)}
    </ChoiceGroup>

  return <div className={styles.sticker} role="dialog" aria-label="글자 스티커" data-testid="rub-sticker">
    <header className={styles.stickerHead}>
      <strong>글자 스티커</strong>
      <Button variant="ghost" size="icon" onClick={close} aria-label="닫기" data-testid="rub-sticker-close"><X aria-hidden="true" /></Button>
    </header>
    <section ref={box} className={`${editorStyles.sentence} ${styles.stickerLine}`} data-sheet={sheet.open || undefined} data-sheet-wrap="" onClick={sheet.pickCaret} data-testid="rub-sticker-line">
      <SentenceSheetControls sheet={sheet} />
      <div className={editorStyles.sentenceRun} style={{ fontSize: sheet.em }}>
        <SentenceSheetRun sheet={sheet} renderChar={renderChar} />
      </div>
    </section>
    <div className={styles.stickerOptions}>
      <span className={styles.stickerLabel}>글자 색</span>
      {colors('글자 색', fill, setFill, false, 'rub-sticker-fill')}
      <label className={styles.stickerLabel}><Switch checked={edgeOn} onCheckedChange={setEdgeOn} aria-label="테두리" data-testid="rub-sticker-edge" />테두리</label>
      {colors('테두리 색', edge, setEdge, !edgeOn, 'rub-sticker-edge-color')}
    </div>
    <div className={styles.stickerView} data-testid="rub-sticker-view">
      {png ? <img src={png.url} alt={`${text.trim()} 글자 스티커`} data-testid="rub-sticker-img" /> : <span className={styles.stickerNote}>{chars.some((char) => char.trim()) ? '그리는 중…' : '위에 글자를 써 보세요'}</span>}
    </div>
    <div className={styles.stickerActions}>
      <span className={styles.stickerNote} aria-live="polite" data-testid="rub-sticker-note">{note || '그림을 길게 눌러 사진에 저장해요 · 바둑판은 투명한 곳'}</span>
      <Button variant="outline" size="sm" onClick={copyPng} disabled={!png} data-testid="rub-sticker-copy"><Copy aria-hidden="true" />그림 복사</Button>
    </div>
  </div>
}
