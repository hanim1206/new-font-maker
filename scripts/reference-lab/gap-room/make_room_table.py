# 틈 규칙(남은 자리 비례) 기준 비율 표를 만든다. 하니무스 2026-11-30 00:00 「확정, 넘침 단계는 따로」.
# 규칙 · 숫자: project-files board/lad/2026-11-30-0020_고양이_틈규칙-확정.md. 식은 고양이 study/gap-map/rule.py · axis2.py와 같다.
# 입력(거북이, 본문 고딕 중간값 글자, 「자기 자소 틀」로 뗌): study/gap-map/slide-{all,900,batchim-all,batchim-900}-forced.json
# 기준 글자는 안 뗀(됨) 칸만 쓴다(고양이 조합판과 같게). 폰트 파일은 안 읽는다 — 이미 잰 윤곽 경로만.
import json, sys, os, re, numpy as np
from PIL import Image, ImageDraw
D = os.environ.get('GAP_MAP', '/mnt/project-files/study/gap-map/')
OUT = sys.argv[1] if len(sys.argv) > 1 else 'src-next/moldRoomTable.json'
N = 338; LEFT = 31; TOP = 44; S = 260; W_ARM = 0.2
REF = {'옆': 'ㅏㅑ', '아래': 'ㅡㅜㅗ', '섞임': 'ㅢㅟㅘ'}
FAM = {'옆': 'side', '아래': 'below', '섞임': 'mixed'}

def poly(p):
    out = []; cur = []
    for cmd, a, b in re.findall(r'([MLZ]?)\s*(-?\d+)\s+(-?\d+)', p):
        if cmd == 'M' and cur: out.append(cur); cur = []
        cur.append((int(a), int(b)))
    if cur: out.append(cur)
    return out
def mask(p, x0, y0):
    im = Image.new('1', (N, N), 0); dr = ImageDraw.Draw(im)
    for c in poly(p):
        if len(c) > 2: dr.polygon([(x + x0, y + y0) for x, y in c], fill=1)
    return np.array(im, bool)

def meas(e):
    x0, y0 = int(e['x0']), int(e['y0'])
    cm = mask(e['cons'], x0, y0); vm = mask(e['vow'], x0, y0)
    ys, xs = np.where(cm)
    if not len(xs): return None
    cx0, cx1, cy0, cy1 = xs.min(), xs.max(), ys.min(), ys.max()
    j = e['짜임']
    if j == '옆':
        H = cy1 - cy0; col = vm.sum(0); band = vm[cy0:cy1 + 1].any(0)
        if not (col >= 0.5 * H).any() or not band.any(): return None
        A = int(np.argmax(col >= 0.5 * H)); B = min(A, int(np.argmax(band))); lo, hi, start = cx0, cx1, LEFT
        # 홀자 쪽 면(오른면) 닫힘 = 잉크가 오른끝 10% 안에 있는 줄의 몫
        w = cx1 - cx0; closed = float(cm[cy0:cy1 + 1, cx1 - int(0.1 * w):cx1 + 1].any(1).mean())
    else:
        Wd = cx1 - cx0; row = vm[:, cx0:cx1 + 1].sum(1); band = vm[:, cx0:cx1 + 1].any(1)
        if not (row >= 0.6 * Wd).any() or not band.any(): return None
        A = int(np.argmax(row >= 0.6 * Wd)); B = min(A, int(np.argmax(band))); lo, hi, start = cy0, cy1, TOP
        h = cy1 - cy0; closed = float(cm[cy1 - int(0.1 * h):cy1 + 1, cx0:cx1 + 1].any(0).mean())
    wall = A + W_ARM * (B - A)
    f = ((lo + hi) / 2 - start) / (wall - start)
    out = dict(f=float(f), closed=closed)
    if e.get('bat'):
        # 받침 좌우(규칙 3): 받침 가운데 − 「첫닿자 왼끝 ~ 기둥 오른끝」 가운데(px). 기둥 = 열 높이 80% 넘는 가장 긴 기둥(아래 짜임은 홀자 오른끝). batall.py와 같다.
        bm = mask(e['bat'], x0, y0); bx = np.where(bm.any(0))[0]
        if len(bx):
            col = vm.sum(0); R = np.where(vm.any(0))[0].max() if j == '아래' else np.where(col >= 0.8 * col.max())[0].max()
            out['bo'] = float((bx.min() + bx.max()) / 2 - (cx0 + R) / 2)
    if j == '섞임':
        col = vm.sum(0); stem = np.where(col >= 0.8 * col.max())[0]
        if len(stem): out['fx'] = float(((cx0 + cx1) / 2 - LEFT) / (stem.min() - LEFT))
    return out

def table(fn, with_final):
    g = json.load(open(D + fn)); g = g.get('글자', g)
    res = {}
    for k, e in g.items():
        if e.get('상태') != '됨': continue
        if e['글자'] and k[1] not in REF[e['짜임']]: continue
        # 기준 글자만: 첫닿자 + 기준 홀자(+ 받침). 짜임 안 기준 홀자 순서대로 첫 것.
        fam = FAM[e['짜임']]; fin = k[2:] if with_final else ''
        key = (fam, k[0], fin)
        rank = REF[e['짜임']].index(k[1])
        if key in res and res[key][0] <= rank: continue
        m = meas(e)
        if m: res[key] = (rank, m)
    out = {}
    for (fam, ini, fin), (_, m) in sorted(res.items()):
        out.setdefault(fam, {}).setdefault(ini, {})[fin or '-'] = {k: round(v, 4) for k, v in m.items()}
    return out

t = {
    'source': 'board/lad/2026-11-30-0020_고양이_틈규칙-확정.md · study/gap-map/slide-*-forced.json(거북이) · scripts/reference-lab/gap-room/make_room_table.py',
    'canvas': {'S': S, 'left': LEFT, 'top': TOP, 'note': '1px = 1/S 칸. top = 모든 글자 잉크 맨 위(px), left = 글자 원점 x(px)'},
    'arm': W_ARM,
    '400': table('slide-all-forced.json', False), '900': table('slide-900-forced.json', False),
    '400F': table('slide-batchim-all-forced.json', True), '900F': table('slide-batchim-900-forced.json', True),
}
json.dump(t, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
for k in ['400', '900', '400F', '900F']:
    print(k, {fam: len(v) for fam, v in t[k].items()}, sum(len(x) for v in t[k].values() for x in v.values()))
