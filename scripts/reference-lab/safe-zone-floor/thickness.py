# 줄기 굵기: 노토 모델 두께 × (뿌리들의 줄기 굵기 ÷ 노토 줄기 굵기)의 평균. 세로 줄기는 「이기니미」의 기둥, 가로 줄기는 「으그느므」의 보에서 잰다.
import json,os,numpy as np
from PIL import Image,ImageDraw,ImageFont
from _paths import WORK,MODEL
def ras(f,ch):
    im=Image.new('L',(1600,1600),0); ImageDraw.Draw(im).text((300,1100),ch,font=f,fill=255,anchor='ls'); return np.array(im)>127
def runlen(v):  # 가장 긴 연속 잉크 길이
    best=cur=0
    for x in v:
        cur=cur+1 if x else 0; best=max(best,cur)
    return best
def floor_thickness(FN):
    M=json.load(open(MODEL)); th={}
    for n in FN:
        f=ImageFont.truetype(os.path.join(WORK,n+'.ttf'),1000); vs=[];hs=[]
        for ch in '이기니미':
            a=ras(f,ch); ys=np.where(a.any(1))[0]; row=a[(ys.min()+ys.max())//2]; x=np.where(row)[0].max(); w=0
            while row[x-w]: w+=1
            vs.append(w)
        for ch in '으그느므':
            a=ras(f,ch); xs=np.where(a.any(0))[0]; col=a[:,(xs.min()+xs.max())//2]; y=np.where(col)[0].max(); h=0
            while col[y-h]: h+=1
            hs.append(h)
        th[n]=(float(np.median(vs)),float(np.median(hs)))
    rv=float(np.mean([th[n][0]/th['Noto'][0] for n in FN])); rh=float(np.mean([th[n][1]/th['Noto'][1] for n in FN])); out={}
    print('세로 줄기 비 %.3f, 가로 줄기 비 %.3f (뿌리 %d개)'%(rv,rh,len(FN)))
    for med,roles in M['thickness'].items():
        for role,v in roles.items():
            if isinstance(v,(int,float)): out.setdefault(med,{})[role]={'value':round(v*(rh if role.endswith('Beam') else rv),6),'why':None}
    return out
