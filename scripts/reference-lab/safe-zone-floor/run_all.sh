#!/bin/bash
# 평균 칸 다시 뽑기: 정규화 → 추출 → 모으기. 저장소 뿌리에서: bash scripts/reference-lab/safe-zone-floor/run_all.sh [heavy]
set -e
D="$(cd "$(dirname "$0")" && pwd)"; cd "$D"
WORK="$(python3 -B -c 'import _paths;print(_paths.WORK)')"; JOBS="${JOBS:-4}"
python3 -B build_norm.py
one(){ python3 -B "$D/run_corpus.py" --font "$WORK/$1.ttf" --output "$WORK/c-$1" "${@:2}" > "$WORK/log-$1.txt" 2>&1; echo "끝: $1"; }
export -f one; export D WORK
printf '%s\n' Noto Pretendard SUIT 42dot KakaoSmall NanumGothic GothicA1 IBMPlex | xargs -P "$JOBS" -I{} bash -c 'one {} --scope all'
python3 -B agg_full.py
if [ "$1" = heavy ]; then
  python3 -B build_norm_w.py
  CH="$(cat chars-2394.txt)"; export CH
  printf '%s\n' Noto-w900 Pretendard-w900 SUIT-w900 GothicA1-w900 42dot-w800 NanumGothic-w800 IBMPlex-w700 KakaoSmall-w700 | xargs -P "$JOBS" -I{} bash -c 'one {} --characters "$CH"'
  python3 -B heavy.py
fi
