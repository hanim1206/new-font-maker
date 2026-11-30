# 굵은 벌을 그 폰트의 400과 같은 배율·자리로 노토 틀에 옮긴다(같은 폰트 안에서 400과 견주려고). 재는 데만 쓴다.
import sys,json
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'build_norm.py')).read().split("noto=load(")[0])
from _paths import HEAVY
info=json.load(open(os.path.join(WORK,'norm-info.json'))); nT=info['노토틀']['top']; nW=info['노토틀']['adv']
for name,(p,w,wt) in HEAVY.items():
    f=load(p,w); s=info[name]['scale']; T=info[name]['top']; W=info[name]['adv']
    # 굵은 벌의 upm이 400과 다를 수 있어 글자 폭으로 맞춘다
    gs=f.getGlyphSet(); cm=f.getBestCmap(); W2=gs[cm[ord('가')]].width; k=W/W2; s2=s*k
    aff=(s2,0,0,s2,nW/2-s2*W2/2,nT-s*T); glyf=f['glyf']
    for cp in range(0xAC00,0xD7A4):
        g=cm.get(cp)
        if not g: continue
        rec=DecomposingRecordingPen(gs); gs[g].draw(rec); tp=TTGlyphPen(None); rec.replay(TransformPen(tp,aff)); ng=tp.glyph(); ng.recalcBounds(glyf); glyf[g]=ng; f['hmtx'][g]=(nW,getattr(ng,'xMin',0))  # 왼쪽 여백을 0으로 두면 추출기가 글자를 왼쪽에 붙여 읽는다
    f['head'].unitsPerEm=1000
    for t in ('gvar','fvar','HVAR','STAT','avar','MVAR'):
        if t in f: del f[t]
    f.save(os.path.join(WORK,'%s-w%d.ttf'%(name,wt))); print(name,wt,round(s2,4),flush=True)
