/**
 * 화면 주소 목록. 라우팅은 `main.tsx` · `App.tsx` · `ShapeWorkspacePage.tsx`의 pathname 분기가 하고,
 * 이 목록은 화면 명세(`docs/specs/화면/`)와 주소가 1:1인지 검사하는 데만 쓴다(`screen-spec.test.ts`).
 * 분기를 더하거나 빼면 여기도 같이 고친다. 테스트가 빠진 주소를 잡는다.
 */

/** 제품 화면. 주소마다 명세 파일이 하나씩 있어야 한다. */
export const PRODUCT_SCREEN_ROUTES = [
  '/dashboard',
  '/workspace/font',
  '/workspace/font/export',
  '/workspace/jamo',
  '/workspace/review',
  '/account',
  '/login',
  '/terms',
  '/privacy',
] as const

/** 랩. 개발 서버에서만 열린다(`devLabs.tsx` · `devPages.tsx`). 명세는 있어도 되고 없어도 된다. */
export const LAB_SCREEN_ROUTES = [
  '/calibration',
  '/weight-lab',
  '/noto-corpus-lab',
  '/reference-lab',
  '/reference-group-lab',
  '/stroke-grammar-lab',
  '/stem-master-lab',
  '/font-guide-lab',
  '/spectrum-lab',
  '/design-body-lab',
  '/pen-lab',
  '/pillar-lab',
  '/fence-lab',
  '/mold-lab',
  '/stem-lab',
  '/ink-parity-lab',
  '/style-guide',
] as const

/** 화면이 아닌 주소: 다른 화면으로 넘기기만 하거나, 셸 분기용 접두어. */
export const NON_SCREEN_ROUTES = [
  '/',
  // 옛 내폰트. 폰트 목록은 대시보드 캐러셀로 옮겼다(09-26) — 들어오면 대시보드로.
  '/fonts',
  '/workspace',
  '/workspace/review/glyph',
  '/workspace/skeleton',
  '/workspace/jamos',
  '/workspace/jamo/master',
  '/workspace/jamo/result',
  '/medial-guide-lab',
  // 관리자 화면 접두어(`/admin/*`). 명세 없는 개발용 틀이고, 실험실도 여기(`/admin/labs/<랩>`)에서 연다.
  '/admin',
  // 줄기 시험판 공개판(숨은 주소, 로그인 없음). 화면은 랩 `/stem-lab`과 같은 것이라 명세를 따로 두지 않는다.
  '/julgi',
] as const
