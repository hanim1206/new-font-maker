# 평균 칸 추출기 (safe-zone-floor)

본문용 고딕 설계 뿌리 8개의 평균을 엔진 칸 꼴로 뽑는다. 결과는 `engine-floor.json`(형식 `safe-zone-floor-v1`)이고, 「평균 칸」 사다리 칸과 틈 놀이판이 읽는다.

## 폰트 (커밋 금지)

폰트 파일은 저장소에 넣지 않는다. 재는 데만 쓰고, 정규화한 임시 폰트도 다른 곳에 복사하거나 배포하지 않는다.
`.reference-fonts/safe-zone/`에 아래 파일을 둔다(`.reference-fonts/`는 `.gitignore`에 있다). 다른 자리면 `SAFE_ZONE_FONTS`로 알려 준다.

| 뿌리 | 파일(보통 / 굵은 벌) | 받는 곳 |
|---|---|---|
| Noto Sans KR | `NotoSansKR[wght].ttf` (가변) | Google Fonts |
| Pretendard | `Pretendard-Regular.ttf` / `Pretendard-Black.ttf` | github.com/orioncactus/pretendard |
| SUIT | `SUIT-Regular.ttf` / `SUIT-Heavy.ttf` | sun.fo/suit |
| 42dot Sans | `42dotSans[wght].ttf` (가변) | Google Fonts |
| Kakao Small Sans | `KakaoSmallSans-Regular.ttf` / `-Bold.ttf` | 카카오 글꼴 배포 페이지 |
| Nanum Gothic | `NanumGothic-Regular.ttf` / `-ExtraBold.ttf` | Google Fonts |
| Gothic A1 | `GothicA1-Regular.ttf` / `-Black.ttf` | Google Fonts |
| IBM Plex Sans KR | `IBMPlexSansKR-Regular.ttf` / `-Bold.ttf` | Google Fonts |

파일 이름이 다르면 `_paths.py`의 `ROOTS` · `HEAVY`를 고친다. 뿌리를 더하거나 빼는 것도 거기서 한다(한 폰트 패밀리 한 표: 값이 겹치는 패밀리는 한 뿌리로 센다).

## 돌리기

```bash
pip install fonttools pillow numpy scipy
bash scripts/reference-lab/safe-zone-floor/run_all.sh          # 평균 칸
bash scripts/reference-lab/safe-zone-floor/run_all.sh heavy    # 굵기 400→900 견줌까지
```

- 중간 파일은 `.reference-cache/safe-zone-floor/`(커밋 금지), 결과는 그 안 `out/`. `SAFE_ZONE_WORK` · `SAFE_ZONE_OUT`으로 바꾼다.
- 시간: 4코어에서 뿌리 7개는 10분 안쪽, 나눔고딕만 15분쯤(윤곽이 복잡하다). `JOBS`로 동시 실행 수를 정한다.

## 순서와 방법

1. `build_norm.py` — 뿌리마다 노토 틀에 맞춘 임시 폰트를 만든다. 글자 높이(「가나다…」 잉크 위~아래)가 노토와 같게 한 배율로 키우고, 윗선을 맞추고, 글자 폭 가운데를 맞춘다. 1000u.
2. `run_corpus.py` — 저장소 추출기 `noto_guide_corpus.py`를 그대로 돌린다. 추출기는 노토 파일 지문만 받으므로 그 값만 바꿔 준다(추출기 코드는 안 고친다).
3. `agg_full.py` — 같은 글자에서 (뿌리 − 노토)의 짝 차이를 내고, 뿌리마다 가운데값을 낸 뒤 뿌리 평균을 노토 모델 값에 더한다. 짜임 대푯값 156칸, 닿자 · 홀자 · 받침 덧값, 자모쌍 보정항을 모두 채운다. 줄기 굵기는 `thickness.py`.
4. (heavy) `build_norm_w.py` → 같은 추출 → `heavy.py` — 같은 폰트의 400과 굵은 벌을 같은 배율로 놓고 칸 값 차이를 낸다.

결과 파일: `engine-floor.json`, `engine-floor-detail.json`(뿌리별 값 · 흩어짐), `engine-floor-unfilled.json`(못 채운 칸과 까닭), `heavy-400-900.json`.
칸마다 `trust`: `ok` / `few`(노토 포함 뿌리 5개 미만) / `spread`(뿌리끼리 흩어짐 큼). `why`는 설명이 붙기 전까지 비어 있다.

## 함정

- 정규화 폰트의 왼쪽 여백(hmtx lsb)은 윤곽의 왼쪽 끝과 같아야 한다. 0으로 두면 추출기가 글자를 칸 왼쪽 끝에 붙여 읽어 가로 값이 50u쯤 어긋나고, 안기둥(ㅐ · ㅔ)을 못 찾는다(2026-11-29에 겪음).
- 추출기는 노토에 맞춰져 있어 다른 폰트에서는 다 재지는 글자가 적다(11,172자 중 SUIT 약 1,300자 · 프리텐다드 약 5,100자). 그래서 절댓값이 아니라 같은 글자의 짝 차이를 쓴다.
- 자소 길이 타깃(visibleLength, span)은 폰트마다 획 끝 모양이 달라 믿음이 낮다.
- 굵은 벌은 900이 있는 뿌리가 넷뿐이고(노토 · 프리텐다드 · SUIT · Gothic A1), Gothic A1은 굵어지는 길이 나머지 셋과 다르다.
