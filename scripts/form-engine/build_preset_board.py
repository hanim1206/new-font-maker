"""잠정 프리셋(굵기 100~900) → 새 연구 엔진 자료 파일.

거북이 프리셋 집계(typetalog study/engine-fit/weight-ladder/preset/<판>/preset-<굵기>.json.gz)를
엔진이 읽는 꼴(글자 → 굵기 → 자소 잉크 상자 [x, y, 너비, 높이])로 옮긴다. 값을 고치지 않는다.

- 기준판을 바꾸려면 판 폴더만 바꿔 다시 돌린다(예: out-run9 → out-run10-rs). 엔진 코드는 그대로다.
- 자료는 「잠정」(검수 전)이다. 판정 재료로 쓰지 않는다(부엉이 배정 typetalog PR#63 7460385621).
- 획(점 · 두께)은 싣지 않는다. 자소 「면」만 싣는다.

쓰는 법:
  python3 scripts/form-engine/build_preset_board.py <판 폴더> <판 이름> <나갈 파일>
"""
import gzip, hashlib, json, os, sys

WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900]
PARTS = ['CH', 'JU', 'JU_V', 'JU_H', 'JO']
ROUND = 5  # 거북이 자료의 소수 자리 그대로


def sha256(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def main(src, run, out):
    files, glyphs, statuses = {}, {}, {}
    for w in WEIGHTS:
        path = os.path.join(src, f'preset-{w}.json.gz')
        if not os.path.exists(path):
            continue
        files[str(w)] = sha256(path)
        data = json.load(gzip.open(path))
        for ch, g in data.items():
            statuses.setdefault(ch, {})[str(w)] = g.get('상태')
            parts = ((g.get('값') or {}).get('자소')) or {}
            row = {}
            for p in PARTS:
                face = (parts.get(p) or {}).get('면')
                if not face or not all(k in face for k in ('left', 'right', 'top', 'bottom')):
                    continue
                row[p] = [round(face['left'], ROUND), round(face['top'], ROUND),
                          round(face['right'] - face['left'], ROUND), round(face['bottom'] - face['top'], ROUND)]
            if row:
                glyphs.setdefault(ch, {})[str(w)] = row
    board = {
        'schema': 'form-engine-preset-board-v1',
        'label': 'provisional',
        'labelKo': '잠정(검수 전) · 판정 재료 아님',
        'source': {
            'run': run,
            'dir': 'study/engine-fit/weight-ladder/preset/' + os.path.basename(os.path.normpath(src)),
            'by': 'preset_agg.py(거북이) 프리셋 집계: 표(SH 노토·프리텐다드·수트 / 고딕 A1) 평균, 42닷 뺌',
            'files': files,
        },
        'unit': 'em box 0..1: x right, y down from em top (baseline at 0.88), x centered on that weight\'s glyph advance (export_w.py frame); box = [x, y, width, height] of the part face (면)',
        'weights': [int(w) for w in files],
        'status': statuses,
        'glyphs': glyphs,
    }
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(board, f, ensure_ascii=False, separators=(',', ':'))
    print(json.dumps({'out': out, 'sha256': sha256(out), 'bytes': os.path.getsize(out), 'glyphs': len(glyphs), 'weights': board['weights']}, ensure_ascii=False))


if __name__ == '__main__':
    main(*sys.argv[1:4])
