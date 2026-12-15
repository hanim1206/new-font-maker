# 줄기 엔진 (P7)

P1(실제 폰트 줄기 재기)이 낸 줄기 값을 그대로 그리는 새 엔진. 옛 엔진(틀 획 → 짜임 칸 상자 → 붓)은 참고만 한다.

- 입력: 줄기 목록(`types.ts`). 줄기 = 꺾임에서 꺾임, 줄기마다 중심선 점 · 두께 하나 · 끝 내밈 · 닿는 줄기. 고리는 닫힌 중심선 + 타원 붓 두께 둘.
- 그리기: `drawStems(stems)` → 잉크 윤곽(em 0–1) + 줄기별 잉크. P1 다시 그리기(typetalog `julgi/track.py` draw)와 같은 규칙.
- P1 꾸러미 읽기: `stemsFromP1(pack)`(u → em).
- 화면 · 저장 · OTF에는 아직 안 이어져 있다.

확인(2026-12-15): P1 p20 33,993칸(네 폰트 × 아홉 굵기) 원본과 어긋남 가운데 1.06u(옛 엔진 1.19u), 4.5u 넘는 칸 44, 고리 칸 7,533 1.95 → 1.03u(고리 16점을 점 사이 거리로 이은 주기 3차 곡선 64점으로). 나빠진 칸 0. 한 글자 약 0.6 ms.

## 줄기 시험판 `/stem-lab` (12-15, 하니무스 「추천대로」)

옛 빚기 시험판과 따로 둔 작은 시험판: 줄기 여섯을 그으면 → 엔진 2가 글자를 만들고 → 판에서 본다.

- 화면 `src-next/stemLab/StemLabPage.tsx`. 옛 흐름에서 가져오는 것은 긋기 판 입력 읽기(`strokeLab.ts` `drawnStem`)뿐.
- 휨 입히기 `bend.ts` `bendStems`: 기둥 · 짧은기둥 · 곁줄기 · 보 · 삐침 · 내림 · 둥근줄기에만, 끝 자리는 두고 휨만. 닿은 줄기는 닿은 자리만큼 따라감.
- 뼈대 `src-next/stemLab/data/avg-<굵기>.json` = P1 평균 글자 줄기(julgi p20 avg_stems), 통과 글자 823자 × 굵기 9, 정수 u. 만드는 법 typetalog `study/engine-fit/bottom-up/p7/stemlab_data.py`.
- 저장은 이 기기만(localStorage `stem-lab-raws-v1`, 그은 점). 사다리 · 저장소 · 써 넣기 · OTF 안 이음.
