import type { ReactNode } from 'react'

/**
 * 개발 서버에서만 여는 랩 화면들. `main.tsx`가 `import.meta.env.DEV`일 때만 부르므로
 * 프로덕션 번들에는 이 파일도, 랩 페이지 청크도 들어가지 않는다.
 * 주소가 랩이면 그리고 true, 아니면 false.
 */
export async function showDevLab(show: (node: ReactNode) => void): Promise<boolean> {
  const path = window.location.pathname

  if (path === '/noto-corpus-lab') {
    const { NotoCorpusLabPage } = await import('./NotoCorpusLabPage')
    show(<NotoCorpusLabPage />)
    return true
  }

  if (path === '/reference-lab') {
    const { ReferenceLabPage } = await import('./ReferenceLabPage')
    show(<ReferenceLabPage />)
    return true
  }

  if (path === '/reference-group-lab') {
    const { ReferenceGroupLabPage } = await import('./ReferenceGroupLabPage')
    show(<ReferenceGroupLabPage />)
    return true
  }

  if (path === '/stroke-grammar-lab') {
    const { StrokeGrammarLabPage } = await import('./StrokeGrammarLabPage')
    show(<StrokeGrammarLabPage />)
    return true
  }

  if (path === '/stem-master-lab') {
    const { StemMasterLabPage } = await import('./StemMasterLabPage')
    show(<StemMasterLabPage />)
    return true
  }

  if (path === '/font-guide-lab') {
    const params = new URLSearchParams(window.location.search)
    if (params.get('section') === 'medial') {
      params.set('section', 'initial')
      window.history.replaceState(null, '', `/font-guide-lab?${params.toString()}`)
    }
    const { FontGuideLabPage } = await import('./FontGuideLabPage')
    show(<FontGuideLabPage />)
    return true
  }

  if (path === '/spectrum-lab') {
    const { SpectrumLabPage } = await import('./SpectrumLabPage')
    show(<SpectrumLabPage />)
    return true
  }

  if (path === '/design-body-lab') {
    const { DesignBodyLabPage } = await import('./DesignBodyLabPage')
    show(<DesignBodyLabPage />)
    return true
  }

  if (path === '/pen-lab') {
    const { PenLabPage } = await import('./PenLabPage')
    show(<PenLabPage />)
    return true
  }

  if (path === '/pillar-lab') {
    const { PillarLabPage } = await import('./PillarLabPage')
    show(<PillarLabPage />)
    return true
  }

  if (path === '/fence-lab') {
    const { FenceLabPage } = await import('./FenceLabPage')
    show(<FenceLabPage />)
    return true
  }

  if (path === '/mold-lab') {
    const { MoldLabPage } = await import('./MoldLabPage')
    show(<MoldLabPage />)
    return true
  }

  if (path === '/gap-drag-lab') {
    const { GapDragLabPage } = await import('./GapDragLabPage')
    show(<GapDragLabPage />)
    return true
  }

  if (path === '/seam-shift-lab') {
    const { SeamShiftLabPage } = await import('./SeamShiftLabPage')
    show(<SeamShiftLabPage />)
    return true
  }

  if (path === '/ink-parity-lab') {
    const { InkParityLabPage } = await import('./InkParityLabPage')
    show(<InkParityLabPage />)
    return true
  }

  if (path === '/style-guide') {
    const { StyleGuideLabPage } = await import('./StyleGuideLabPage')
    show(<StyleGuideLabPage />)
    return true
  }

  if (path === '/medial-guide-lab') {
    const params = new URLSearchParams(window.location.search)
    params.set('section', 'initial')
    window.history.replaceState(null, '', `/font-guide-lab?${params.toString()}`)
    const { FontGuideLabPage } = await import('./FontGuideLabPage')
    show(<FontGuideLabPage />)
    return true
  }

  return false
}
