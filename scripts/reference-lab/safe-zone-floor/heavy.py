# 400 → 굵은 벌: 같은 폰트 같은 글자에서 칸 값이 얼마나 움직이나 (거북이 2026-11-29). 글자 2,394자.
import json,glob,sys,numpy as np
import os
from _paths import WORK,OUT as _OUT,HEAVY
import build_variation_model as bvm
OUT=_OUT+os.sep
H={n:v[2] for n,v in HEAVY.items() if os.path.isdir(os.path.join(WORK,'c-%s-w%d'%(n,v[2])))}
def load(d,name=''):   # 여러 묶음(d-p0, d-p1 …)으로 나눠 돌린 것도 합쳐 읽는다
    cases={}
    for p in glob.glob(d+'/*/reports/*.json')+glob.glob(d+'-p[0-9]/*/reports/*.json'):
        for row in json.load(open(p))['cases']: cases[row['identity']['character']]=row
    ok=sum(all(s['status'] in('candidate','not-applicable') for s in row['stages'].values()) for row in cases.values())
    return {ch:(row['identity'],bvm.collect_targets(row)) for ch,row in cases.items()},ok,len(cases)
chars=set(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'chars-2394.txt')).read()); res={}; cov={}
for f,w in H.items():
    A,_,_=load(os.path.join(WORK,'c-'+f),f); B,ok,n=load(os.path.join(WORK,'c-%s-w%d'%(f,w)),''); cov[f]=(w,ok,n); d={}
    for ch in chars:
        if ch in A and ch in B:
            idn=A[ch][0]
            for t,v in B[ch][1].items():
                if t in A[ch][1]: d.setdefault((t,idn['contextId']),[]).append(v-A[ch][1][t])
    res[f]={k:(float(np.median(v)),len(v)) for k,v in d.items() if len(v)>=10}
print('굵은 벌에서 다 재진 글자:',cov)
keys=sorted(set(k for r in res.values() for k in r)); table={}
for k in keys:
    v9=[res[f][k][0] for f in H if H[f]==900 and k in res[f]]; v78=[res[f][k][0] for f in H if H[f]<900 and k in res[f]]
    if len(v9)>=3: table['%s|%s'%k]=dict(d900=round(float(np.mean(v9)),1),sd=round(float(np.std(v9,ddof=1)),1),n=len(v9),d700_800=round(float(np.mean(v78)),1) if v78 else None)
json.dump(dict(coverage=cov,per_font={f:{'%s|%s'%k:v for k,v in r.items()} for f,r in res.items()},table=table),open(OUT+'heavy-400-900.json','w'),ensure_ascii=False,indent=1)
print('900이 있는 뿌리 3개 이상에서 잰 칸:',len(table),'/ 156')
# 요약: 타깃별(짜임 평균) 움직임
import collections
g=collections.defaultdict(list)
for k,v in table.items(): g[k.split('|')[0]].append((v['d900'],v['sd']))
print('타깃 | 400→900 움직임(짜임 평균, u) | 뿌리끼리 흩어짐')
for t,x in sorted(g.items(),key=lambda kv:-abs(np.mean([a for a,_ in kv[1]]))): print(' %s | %+.0f | %.0f'%(t.replace('roleFaces.',''),np.mean([a for a,_ in x]),np.mean([b for _,b in x])))
for t in ['initial.roleFaces.right','initial.roleFaces.left','initial.roleFaces.top','initial.roleFaces.bottom','medial.outerPillar.face','final.roleFaces.top']:
    print(t,{k.split('|')[1]:v['d900'] for k,v in table.items() if k.startswith(t+'|')})
