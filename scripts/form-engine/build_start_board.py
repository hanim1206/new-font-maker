#!/usr/bin/env python3
"""새 연구 엔진 시작판 자료 만들기.

연구 저장소의 평균 칸 파일(avg100-*.npz, em %)을 엔진 단위(em 상자 0~1)로 옮겨
src-next/formEngine/data/ 아래 JSON으로 쓴다. 옮김은 ÷ 100 하나뿐이고 다른 셈은 없다.

쓰는 법: python3 scripts/form-engine/build_start_board.py <avg100-3g-400.npz> <판 이름> <나올 json>
npz · 폰트는 저장소에 넣지 않는다(이 도구와 결과 JSON만).
"""
import hashlib
import json
import re
import sys

import numpy as np

CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
JONG = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
SPOT = {'옆': 'side', '아래': 'below', '섞임': 'mixed'}
LAYOUT = {
    'choseong-jungseong-vertical': 'side',
    'choseong-jungseong-horizontal': 'below',
    'choseong-jungseong-mixed': 'mixed',
    'choseong-jungseong-vertical-jongseong': 'side',
    'choseong-jungseong-horizontal-jongseong': 'below',
    'choseong-jungseong-mixed-jongseong': 'mixed',
}
PLACES = 4


def box(row):
    left, right, top, bottom = (float(v) / 100 for v in row)
    return [round(left, PLACES), round(top, PLACES), round(right - left, PLACES), round(bottom - top, PLACES)]


def main(source, version, target):
    raw = open(source, 'rb').read()
    data = np.load(source, allow_pickle=False)
    names, cells, how = data['names'], data['cell_full'], data['fill_how']
    assert not np.isnan(cells).any(), '빈 칸이 있다'
    first = [[[None, None] for _ in JUNG] for _ in CHO]
    vowel = [[{}, {}] for _ in JUNG]
    final = [{} for _ in JONG]
    single = 0
    for name, row, filled in zip(names, cells, how):
        m = re.fullmatch(r'첫닿자 (.)\+(.)( 받침)?', name)
        if m:
            # 받침 없는 첫닿자 칸만 「그 글자 하나의 값」으로 채운 칸이어야 한다.
            assert bool(filled) == (m.group(3) is None), name
            single += int(filled)
            first[CHO.index(m.group(1))][JUNG.index(m.group(2))][1 if m.group(3) else 0] = box(row)
            continue
        assert not filled, name
        m = re.fullmatch(r'홀자 (.)( 세로| 가로)?( 받침)?', name)
        if m:
            part = {None: 'JU', ' 세로': 'JU_V', ' 가로': 'JU_H'}[m.group(2)]
            vowel[JUNG.index(m.group(1))][1 if m.group(3) else 0][part] = box(row)
            continue
        m = re.fullmatch(r'받침 (.) \((옆|아래|섞임)\)', name)
        assert m, name
        final[JONG.index(m.group(1))][SPOT[m.group(2)]] = box(row)
    assert all(cell for a in first for b in a for cell in b)
    assert all(set(v) in ({'JU'}, {'JU_V', 'JU_H'}) for pair in vowel for v in pair)
    assert all(set(f) == set(SPOT.values()) for f in final)
    out = {
        'schema': 'form-engine-start-board-v1',
        'source': {
            'file': 'study/engine-fit/avg-100/' + source.split('/')[-1],
            'table': 'cell_full',
            'version': version,
            'sha256': hashlib.sha256(raw).hexdigest(),
            'roots': [str(r) for r in data['roots']],
            'cells': int(len(names)),
            'singleGlyphCells': single,
        },
        'unit': 'em box 0..1 (source em% / 100): x from glyph origin to the right, y from em top (0.88 em above baseline) downward; box = [x, y, width, height] of the ink',
        'layout': LAYOUT,
        'first': first,
        'vowel': vowel,
        'final': final,
    }
    with open(target, 'w') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(target, out['source'])


if __name__ == '__main__':
    main(*sys.argv[1:4])
