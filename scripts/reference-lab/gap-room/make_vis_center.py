# 식 D 「보이는 가운데」 자리 상수를 엔진 좌표(고양이 캔버스 px)로 뽑는다. 하니무스 2026-12-03 14:48 「1번 사다리로 옮겨 보자」.
# 식 D(거북이 board/map/2026-12-03-0040 · 0840): 보이는 가운데 = 0.5 × 잉크 무게중심 + 0.5 × 잉크 상자 가운데를 「시작 ~ 끝」의 비율 r 자리에 놓는다.
#   시작 s = 그 묶음 자소 바깥 벽의 가운데값(고정 상수), 끝 = 홀자 벽(기둥 · 가로줄기 면에서 곁줄기 끝 쪽 20%), r = 묶음 평균.
# 묶음: 짜임(옆 · 아래 · 섞임) × 받침 유무 × 굵기(400 · 900). 받침: 위아래 = 같은 식(아래에서 위로, 끝 = 위 자소 아래 벽), 좌우 = 「첫닿자 왼끝 ~ 기둥 오른끝」 가운데 + 한 값.
# 섞임 좌우 = 같은 식(시작 = 글자 원점, 끝 = 가장 긴 기둥 왼면).
# 이름 표 0: 닿자 · 받침 이름으로 값을 고르지 않는다. 견줌으로 옛 틈 규칙 표(이름 표)와 같은 글자에서 남는 것(px)을 같이 낸다.
# 입력: study/gap-map/slide-*-forced.json(거북이, 본문 고딕 8 뿌리 가운데 글자, 900은 뿌리 넷). 폰트 파일은 안 읽는다.
import json, sys, os, re, numpy as np
from PIL import Image, ImageDraw
D = os.environ.get('GAP_MAP', '/mnt/project-files/study/gap-map/')
OUT = sys.argv[1] if len(sys.argv) > 1 else 'src-next/moldVisCenter.json'
N = 338; LEFT = 31; TOP = 44; ARM = 0.2; LAM = 0.5
FAM = {'옆': 'side', '아래': 'below', '섞임': 'mixed'}

def poly(p):
    out, cur = [], []
    for cmd, a, b in re.findall(r'([MLZ]?)\s*(-?\d+)\s+(-?\d+)', p):
        if cmd == 'M' and cur: out.append(cur); cur = []
        cur.append((int(a), int(b)))
    if cur: out.append(cur)
    return out
def mask(p, x0, y0):
    im = Image.new('1', (N, N), 0); dr = ImageDraw.Draw(im)
    for c in poly(p or ''):
        if len(c) > 2: dr.polygon([(x + x0, y + y0) for x, y in c], fill=1)
    return np.array(im, bool)

def vis(m, axis):
    """보이는 가운데(axis 0 = x, 1 = y), 상자 양끝."""
    ys, xs = np.where(m); v = xs if axis == 0 else ys
    return LAM * v.mean() + (1 - LAM) * (v.min() + v.max()) / 2, v.min(), v.max()

def meas(e):
    x0, y0 = int(e['x0']), int(e['y0'])
    cm, vm = mask(e['cons'], x0, y0), mask(e['vow'], x0, y0)
    if not cm.any() or not vm.any(): return None
    ys, xs = np.where(cm); cx0, cx1, cy0, cy1 = xs.min(), xs.max(), ys.min(), ys.max()
    j = e['짜임']; out = {}
    if j == '섞임':
        col = vm.sum(0); stem = np.where(col >= 0.8 * col.max())[0]
        if len(stem):
            p, lo, hi = vis(cm, 0); out['x'] = dict(p=p, lo=lo, hi=hi, start=LEFT, wall=stem.min())
    if j == '옆':
        H = cy1 - cy0; col = vm.sum(0); band = vm[cy0:cy1 + 1].any(0)
        if (col >= 0.5 * H).any() and band.any():
            A = int(np.argmax(col >= 0.5 * H)); B = min(A, int(np.argmax(band)))
            p, lo, hi = vis(cm, 0); out['main'] = dict(p=p, lo=lo, hi=hi, wall=A + ARM * (B - A), pillar=A)
    else:
        Wd = cx1 - cx0; row = vm[:, cx0:cx1 + 1].sum(1); band = vm[:, cx0:cx1 + 1].any(1)
        if (row >= 0.6 * Wd).any() and band.any():
            A = int(np.argmax(row >= 0.6 * Wd)); B = min(A, int(np.argmax(band)))
            p, lo, hi = vis(cm, 1); out['main'] = dict(p=p, lo=lo, hi=hi, wall=A + ARM * (B - A), pillar=A)
    if e.get('bat'):
        bm = mask(e['bat'], x0, y0)
        if bm.any():
            bys, bxs = np.where(bm); bx0, bx1 = bxs.min(), bxs.max()
            col = vm.sum(0); R = np.where(vm.any(0))[0].max() if j == '아래' else np.where(col >= 0.8 * col.max())[0].max()
            px, _, _ = vis(bm, 0); out['fx'] = dict(p=px, anchor=(cx0 + R) / 2, box=(bx0 + bx1) / 2)
            # 받침 위아래: 위 자소(첫닿자 + 홀자) 가운데 받침 폭 안의 잉크 아래 끝 = 벽 A, 받침 폭 안 가로줄기(폭 0.6 넘음) 아래면이 있으면 그것을 A, 가장 아래 잉크를 B.
            up = (cm | vm)[:, bx0:bx1 + 1]; Wb = bx1 - bx0
            rows = np.where(up.any(1))[0]
            if len(rows):
                low = rows.max(); wide = np.where(up.sum(1) >= 0.6 * Wb)[0]
                A = wide.max() if (j != '옆' and len(wide)) else low
                py, ylo, yhi = vis(bm, 1); out['fy'] = dict(p=-py, lo=-yhi, hi=-ylo, wall=-(A + ARM * (low - A)))
    return out

def rms(v): return float(np.sqrt(np.mean(np.square(v)))) if len(v) else float('nan')

def fit(rows, key, start=None):
    """r = 평균 q, s = 바깥 벽 가운데값(start를 주면 그것). 남는 것 = 식이 놓은 안쪽 벽 − 실제(px)."""
    rows = [r[key] for r in rows if key in r]
    if len(rows) < 10: return None
    s = float(start if start is not None else np.median([r['lo'] for r in rows]))
    q = np.array([(r['p'] - s) / (r['wall'] - s) for r in rows]); r_ = float(q.mean())
    e = np.array([s + r_ * (x['wall'] - s) - x['p'] for x in rows])
    return dict(s=round(s, 2), r=round(r_, 4), n=len(rows), e=round(rms(e), 2))

def group(fn, with_final):
    g = json.load(open(D + fn)); g = g.get('글자', g); res = {}
    for k, e in g.items():
        if e.get('상태') != '됨' or not isinstance(e, dict) or '짜임' not in e: continue
        m = meas(e)
        if m: res.setdefault(FAM[e['짜임']], []).append(m)
    out = {}
    for fam, rows in res.items():
        o = {}
        a = fit(rows, 'main'); o['main'] = a
        if fam == 'mixed': o['x'] = fit(rows, 'x', start=LEFT)
        if with_final:
            o['fy'] = fit(rows, 'fy')
            d = np.array([r['fx']['p'] - r['fx']['anchor'] for r in rows if 'fx' in r]); bo = float(d.mean())
            o['fx'] = dict(bo=round(bo, 2), n=len(d), e=round(rms(d - bo), 2))
        out[fam] = o
    return out

t = {
    'source': 'scripts/reference-lab/gap-room/make_vis_center.py · study/gap-map/slide-*-forced.json(거북이) · 식 D board/map/2026-12-03-0040 · 0840',
    'canvas': {'S': 260, 'left': LEFT, 'top': TOP, 'note': 'px = 고양이 캔버스. s = 시작, r = 끝까지의 몫, e = 남는 것(px, 1px = 글자 높이 0.43%)'},
    'lambda': LAM, 'arm': ARM,
    '400': group('slide-all-forced.json', False), '900': group('slide-900-forced.json', False),
    '400F': group('slide-batchim-all-forced.json', True), '900F': group('slide-batchim-900-forced.json', True),
}
json.dump(t, open(OUT, 'w'), ensure_ascii=False, indent=1)
for k in ['400', '900', '400F', '900F']: print(k, json.dumps(t[k], ensure_ascii=False))
