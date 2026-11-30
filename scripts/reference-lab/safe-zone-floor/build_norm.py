# 본문 고딕 8개를 노토 틀(1000u, 같은 글자 높이·윗선·가운데)에 맞춘 임시 폰트로 만든다. 재는 데만 쓰고 저장·배포하지 않는다. (거북이 2026-11-29)
import sys,json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.cu2quPen import Cu2QuPen
from _paths import FONTS as _F,WORK,ROOTS as FONTS
import os
F=_F+os.sep
BASE='가나다마바사아자고노각난한를'
def load(p,w):
    f=TTFont(F+p)
    if w and 'fvar' in f: f=instantiateVariableFont(f,{'wght':w})
    return f
def frame(f):
    gs=f.getGlyphSet(); cm=f.getBestCmap(); tops=[];bots=[]
    for c in BASE:
        bp=BoundsPen(gs); gs[cm[ord(c)]].draw(bp); tops.append(bp.bounds[3]); bots.append(bp.bounds[1])
    return max(tops),min(bots),gs[cm[ord('가')]].width
noto=load(*FONTS['Noto']); nT,nB,nW=frame(noto); info={'노토틀':dict(top=nT,bottom=nB,adv=nW)}
for name,(p,w) in FONTS.items():
    f=load(p,w); T,B,W=frame(f); s=(nT-nB)/(T-B)
    aff=(s,0,0,s,nW/2-s*W/2,nT-s*T)
    gs=f.getGlyphSet(); cm=f.getBestCmap(); glyf=f['glyf']; n=0
    for cp in range(0xAC00,0xD7A4):
        g=cm.get(cp)
        if not g: continue
        rec=DecomposingRecordingPen(gs); gs[g].draw(rec)
        tp=TTGlyphPen(None); rec.replay(TransformPen(tp,aff)); ng=tp.glyph(); ng.recalcBounds(glyf); glyf[g]=ng; f['hmtx'][g]=(nW,getattr(ng,'xMin',0))  # 왼쪽 여백을 0으로 두면 추출기가 글자를 왼쪽에 붙여 읽는다; n+=1
    f['head'].unitsPerEm=1000
    for t in ('gvar','fvar','HVAR','STAT','avar','MVAR'):
        if t in f: del f[t]
    f.save(os.path.join(WORK,name+'.ttf')); info[name]=dict(scale=round(s,4),upm_was=None,top=T,bottom=B,adv=W,glyphs=n); print(name,info[name],flush=True)
json.dump(info,open(os.path.join(WORK,'norm-info.json'),'w'),ensure_ascii=False,indent=1)
