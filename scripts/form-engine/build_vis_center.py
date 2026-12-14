# 새 연구 엔진 「식 D 자리」 자료 만들기 (비버 2026-12-06, 엔4 다 단계).
# 읽는 것: 연구 저장소 study/sik8/sik8-d-3g-v4.json 의 「엔4값」 400 칸(거북이 v4, ④ 빈칸을 새 가르기로 다시 잼),
#          study/engine-fit/explain-3g · explain-3g-e2 (④ 받침 · 아래 · 섞임에서 v4가 새로 잰 글자 = 새 판에만 있는 글자, study/sik8/v2/r4_v4.py와 같은 셈).
# 쓰는 것: src-next/formEngine/data/visCenter-sik8v4-400.json (em % → ÷ 100 → em 상자 0~1).
# 쓰는 법: python3 scripts/form-engine/build_vis_center.py <연구 study 폴더> > /dev/null
# 자료 파일에는 자모 글자를 넣지 않는다(엔진 울타리 검사). 묶음 이름은 영문 id + 연구 쪽 이름(①~④ · 옆 · 아래 · 섞임).
import hashlib, json, os, sys
import numpy as np

STUDY = sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/study'
SRC = os.path.join(STUDY, 'sik8/sik8-d-3g-v4.json')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src-next/formEngine/data/visCenter-sik8v4-400.json')

raw = open(SRC, 'rb').read()
d = json.loads(raw)
vals = d['엔4값']['400']

# 엔진 id ↔ 연구 묶음 이름 · 받침 유무 · 움직이는 자소 · 축 · 끝(홀자 벽) 재는 법
GROUPS = [
    ('side', '① 옆', 0, 'CH', 'x', 'sideArm', 'vertical'),
    ('mixedX', '① 섞임', 0, 'CH', 'x', 'mixedStem', 'mixed'),
    ('below', '② 아래', 0, 'CH', 'y', 'beam', 'horizontal'),
    ('mixedY', '② 섞임', 0, 'CH', 'y', 'beam', 'mixed'),
    ('side', '① 옆', 1, 'CH', 'x', 'sideArm', 'vertical'),
    ('mixedX', '① 섞임', 1, 'CH', 'x', 'mixedStem', 'mixed'),
    ('below', '② 아래', 1, 'CH', 'y', 'beam', 'horizontal'),
    ('mixedY', '② 섞임', 1, 'CH', 'y', 'beam', 'mixed'),
    ('sideFinal', '③ 옆 + 받침', 1, 'CH', 'y', 'finalTop', 'vertical'),
    ('finalSide', '④ 받침 · 옆', 1, 'JO', 'y', 'upperBottom', 'vertical'),
    ('finalBelow', '④ 받침 · 아래', 1, 'JO', 'y', 'upperDepth', 'horizontal'),
    ('finalMixed', '④ 받침 · 섞임', 1, 'JO', 'y', 'upperDepth', 'mixed'),
]

rows = []
for gid, name, final, part, axis, end, layout in GROUPS:
    v = vals[str(final)][name]
    review = '새로잰_글자' in v
    rows.append(dict(id=gid, research=name, final=final, layout=layout, part=part, axis=axis, end=end,
                     s=round(v['s'] / 100, 6), r=v['r'], n=v['n'], rmsPercent=v['오차rms'],
                     status='limitedPass' if review else 'result',
                     note=v.get('출처') or ''))

# ④ 받침 · 아래 · 섞임: v4에서 새로 잰 글자(옛 판 빈칸 → 새 가르기로 처음 잰 글자). r4_v4.py와 같은 셈.
def prefix(D):
    src = open(os.path.join(STUDY, 'engine-fit/avg-100/vissize3_6g.py')).read().split('out={}')[0].replace("D='explain-6g'", "D='%s'" % D)
    ns = {}
    sys.argv = ['x', '400', '1']
    with np.errstate(all='ignore'):
        exec(compile(src, 'vissize3_6g_prefix', 'exec'), ns)
    return ns
old, new = prefix('explain-3g'), prefix('explain-3g-e2')
newly = {}
for gid, name in (('finalBelow', '④ 받침 · 아래'), ('finalMixed', '④ 받침 · 섞임')):
    fresh = sorted(set(new['P'][name]['idx'].tolist()) - set(old['P'][name]['idx'].tolist()))
    want = vals['1'][name]
    assert len(new['P'][name]['idx']) == want['n'] and len(fresh) == want['새로잰_글자']['n'], (gid, len(fresh))
    newly[gid] = fresh

out = dict(
    source=dict(file='study/sik8/sik8-d-3g-v3.json', table='엔4값 · 400', version='sik8-d-3g-v3',
                sha256=hashlib.sha256(raw).hexdigest(),
                roots='고딕 A1 · Source Han 한 표 · 42닷 (자11 세 뿌리판, explain-3g)'),
    unit='s: em % ÷ 100 → em 상자 0~1 (x 글자 원점에서 오른쪽, y 기준선 위 0.88 em에서 아래쪽). r: 몫(0 = s, 1 = 홀자 벽). ④는 s가 받침 아래 벽 y, r은 아래에서 위로 잰 몫(식은 같은 꼴).',
    formula='보이는 가운데 v = mix × 잉크 무게중심 + (1 − mix) × 잉크 상자 가운데. v = s + r × (끝 − s). 끝 = 홀자 벽(기둥 · 가로줄기 면에서 곁줄기 끝 쪽으로 armShare만큼). ③ 끝 = 받침 위 벽, ④ 끝 = 위 자소 아래 벽.',
    mix=0.5, mixKind='정의값(맞히는 목표 자체의 정의, sik8 상수세기)',
    armShare=0.2, armShareKind='빌린 값(C040 곁줄기 20%, sik8 상수세기: 결과를 쥐는 값)',
    ruler=dict(
        cellsPerEm=260,
        stemColumnFill=0.5, beamRowFill=0.6, mixedStemColumn=0.8, upperInkPercentile=40, upperInkMinColumns=3,
        mixedArmVowelOrders=[14, 15, 16],
        source='재는 자 = study/engine-fit/explain/ends.py · ends2.py · ink_walls.py(같은 문턱값). 래스터 260칸/em = 연구 래스터(gap-map 캔버스 S 260). mixedArmVowelOrders = 섞임 첫닿자 쪽 끝을 ends2 꼴로 재는 홀자 번호(유니코드 홀자 차례 14 · 15 · 16, vissize3_6g.py uj) — 이름으로 가르는 재는 자 갈래 3칸.'),
    groups=rows,
    newlyMeasured=newly,
    newlyMeasuredNote='④ 받침 · 아래 · 섞임: v4는 짜임 글자 전부(빈칸 0)로 r을 냄. 여기 글자 번호(0 = 가)는 옛 판 빈칸을 새 가르기로 처음 잰 글자. 다람쥐 독립 검수 제한 통과(board/lad/2026-12-06-0920_다람쥐_식8-④빈칸-v4-검수.md: 값 다시 나옴 · 재는 코드 차 0, 가르기는 같은 것). 제한 = r이 섞는 몫 0.2 · 40번째 백분위에 매임, 섞임 r은 0.381 ~ 0.442로 흔들릴 수 있음.',
    missing='받침 좌우(fx)는 다시 안 냄 → 엔진에서 안 함. 굵은 값은 900 검증 전이라 안 넣음(400 값만).',
)
import re
text = json.dumps(out, ensure_ascii=False, indent=1)
text = re.sub(r'\[\s*(-?\d+(?:,\s*-?\d+)*)\s*\]', lambda m: '[' + ','.join(x.strip() for x in m.group(1).split(',')) + ']', text)
open(OUT, 'w').write(text + '\n')
print(json.dumps({r['id'] + str(r['final']): (r['s'], r['r']) for r in rows}, ensure_ascii=False))
