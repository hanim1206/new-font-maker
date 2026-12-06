"""잠정 프리셋 획(점 · 손잡이 · 두께) → 자소 잉크 상자.

획 가운데선(베지어: 앞 점 ho · 뒤 점 hi)을 잘게 나눠 양쪽으로 두께/2 띄운 선의 끝까지 잰다.
끝은 잘림(butt, 끝 너머로 안 나감), 꺾임은 뾰족(miter, 한계 = 반폭 × MITER_LIMIT, 넘으면 깎음).
MITER_LIMIT 1.64는 제품 기본값(src/types/index.ts 「없으면 1.64」)이다 — 연구 값 아님.
"""
import math

MITER_LIMIT = 1.64
STEPS = 24  # 베지어 한 마디를 나누는 수(기술 값)


def _bez(p0, c0, c1, p1, t):
    u = 1 - t
    return tuple(u*u*u*p0[i] + 3*u*u*t*c0[i] + 3*u*t*t*c1[i] + t*t*t*p1[i] for i in (0, 1))


def _center(stroke):
    pts = stroke['점']
    n = len(pts)
    segs = list(zip(range(n - 1), range(1, n))) + ([(n - 1, 0)] if stroke.get('닫힘') and n > 2 else [])
    lines = []
    for a, b in segs:
        pa, pb = pts[a], pts[b]
        p0 = (pa['x'], pa['y']); p1 = (pb['x'], pb['y'])
        c0 = tuple(pa['ho']) if 'ho' in pa else p0
        c1 = tuple(pb['hi']) if 'hi' in pb else p1
        lines.append([_bez(p0, c0, c1, p1, k / STEPS) for k in range(STEPS + 1)])
    return lines


def stroke_ink_box(stroke):
    h = stroke['두께'] / 2
    xs, ys = [], []
    lines = _center(stroke)
    dirs = []  # 마디마다 (처음 방향, 끝 방향)
    for line in lines:
        first = last = None
        for i in range(len(line) - 1):
            (x0, y0), (x1, y1) = line[i], line[i + 1]
            L = math.hypot(x1 - x0, y1 - y0)
            if L < 1e-9:
                continue
            nx, ny = -(y1 - y0) / L, (x1 - x0) / L
            for (x, y) in (line[i], line[i + 1]):
                xs += [x + nx*h, x - nx*h]; ys += [y + ny*h, y - ny*h]
            d = ((x1 - x0) / L, (y1 - y0) / L)
            first = first or d; last = d
        dirs.append((first, last))
        if first is None:  # 길이 0 마디: 점 하나
            x, y = line[0]; xs.append(x); ys.append(y)
    # 마디 사이 꺾임(뾰족)
    joins = list(zip(range(len(lines) - 1), range(1, len(lines))))
    if stroke.get('닫힘') and len(lines) > 2:
        joins.append((len(lines) - 1, 0))
    for a, b in joins:
        d1, d2 = dirs[a][1], dirs[b][0]
        if not d1 or not d2:
            continue
        cos = max(-1.0, min(1.0, d1[0]*d2[0] + d1[1]*d2[1]))
        if cos > 0.9999:
            continue  # 매끈하게 이어짐
        theta = math.acos(-cos)  # 안쪽 각
        s = math.sin(theta / 2)
        if s < 1e-9 or 1 / s > MITER_LIMIT:
            continue  # 깎인 꺾임: 띄운 선 끝 점이 이미 들어 있음
        bx, by = d2[0] - d1[0], d2[1] - d1[1]
        bl = math.hypot(bx, by)
        vx, vy = lines[b][0]
        mx, my = -bx / bl, -by / bl  # 바깥쪽
        xs.append(vx + mx*h/s); ys.append(vy + my*h/s)
    return min(xs), min(ys), max(xs), max(ys)


def part_ink_box(part):
    boxes = [stroke_ink_box(s) for s in part.get('획', []) if s.get('점')]
    if not boxes:
        return None
    return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)
