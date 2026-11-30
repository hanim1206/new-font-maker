# 평균 칸 전체 층: 짜임 대푯값 + 닿자·홀자·받침 덧값 + 자모쌍 보정항. 본문 고딕 뿌리 8개, 11,172자, 노토와의 짝 차이. (거북이 2026-11-29)
import json,glob,sys,collections,numpy as np
import os
from _paths import WORK,OUT as _OUT,MODEL
from thickness import floor_thickness
import build_variation_model as bvm
OUT=_OUT+os.sep
M=json.load(open(MODEL)); T=M['model']['targets']
FN=['Noto','Pretendard','SUIT','42dot','KakaoSmall','NanumGothic','GothicA1','IBMPlex']; V={}; cov={}
for f in list(FN):
    g=glob.glob(os.path.join(WORK,'c-%s'%f,'*','reports','*.json'))+glob.glob(os.path.join(WORK,'c-%s-p[0-9]'%f,'*','reports','*.json')); cases={}
    for p in g:
        for row in json.load(open(p))['cases']: cases[row['identity']['character']]=row
    if len(cases)<1000: FN.remove(f); print('아직 없음:',f); continue
    r={'cases':list(cases.values())}
    V[f]={ch:(row['identity'],bvm.collect_targets(row)) for ch,row in cases.items()}
    cov[f]=sum(all(s['status'] in('candidate','not-applicable') for s in row['stages'].values()) for row in r['cases'])
print('다 잰 글자 수(11,172자 중):',cov)
SDMAX=40; MINROOT=5
def comb(ds):
    if not ds: return None
    a=[0.0]+ds; sd=float(np.std(a,ddof=1))
    if sd>SDMAX: return (float(np.median(a)),sd,len(a),'spread')
    return (float(np.mean(a)),sd,len(a),'ok' if len(a)>=MINROOT else 'few')
E_={'schema':'safe-zone-floor-v1','source':'본문용 고딕 설계 뿌리 8개 가운데(뿌리마다 한 표), 보통 굵기, 11,172자','targets':{},'initialEffects':{},'medialEffects':{},'finalEffects':{},'cellTerms':{},'thickness':floor_thickness(FN)}
miss=[]; trust=collections.Counter(); detail={}; cnt=collections.Counter(); tot=collections.Counter(); chg=collections.defaultdict(list)
KEY={'initial':'initialJamo','medial':'medialJamo','final':'finalJamo'}
lvl=lambda idn,k:(idn[KEY[k]] or '∅')
for t in T:
    for lay,L in T[t]['layers'].items():
        per={}  # 폰트별: dL, 요인별 덧값, 잔차
        for f in FN[1:]:
            P=[(idn,v[t]-V['Noto'][ch][1][t]) for ch,(idn,v) in V[f].items() if idn['contextId']==lay and t in v and t in V['Noto'][ch][1]]
            if len(P)<3: continue
            dL=float(np.median([d for _,d in P])); adj={}
            for k in KEY:
                g=collections.defaultdict(list)
                for idn,d in P: g[lvl(idn,k)].append(d-dL)
                adj[k]={a:float(np.median(x)) for a,x in g.items() if len(x)>=2}
            per[f]=(dL,adj,[(idn,d-dL-sum(adj[k].get(lvl(idn,k),0) for k in KEY)) for idn,d in P])
        tot['targets']+=1; c=comb([p[0] for p in per.values()])
        if c is None: miss.append([t,lay,None,'짜임','어느 폰트에서도 노토와 짝이 되는 글자가 3개 미만']); continue
        E_['targets'].setdefault(t,{})[lay]={'value':round(L['representative']+c[0],1),'why':None,'roots':c[2],'trust':c[3]}; cnt['targets']+=1; chg['targets'].append(c[0])
        detail.setdefault(t,{})[lay]={'noto':L['representative'],'delta':round(c[0],1),'sd':round(c[1],1),'roots':len(per)+1}
        for k in KEY:
            for a,eff in L['effects'][k].items():
                tot[k]+=1; c2=comb([p[1][k][a] for p in per.values() if a in p[1][k]])
                if c2 is None: miss.append([t,lay,a,k,'이 자모가 든 짝 글자가 어느 폰트에서도 2개 미만']); continue
                E_[k+'Effects'].setdefault(t,{}).setdefault(lay,{})[a]={'value':round(eff+c2[0],1),'why':None,'roots':c2[2],'trust':c2[3]}; cnt[k]+=1; chg[k].append(c2[0])
        it=L.get('interaction') or {}
        if it.get('applied'):
            ka,kb=it['pair'].split('×'); cells={}
            for cell in it['cells']:
                tot['cell']+=1; ds=[]
                for p in per.values():
                    x=[r for idn,r in p[2] if lvl(idn,ka)==cell['cell'][0] and lvl(idn,kb)==cell['cell'][1]]
                    if x: ds.append(float(np.median(x)))
                c3=comb(ds)
                if c3 is None: miss.append([t,lay,'×'.join(cell['cell']),'자모쌍','이 자모쌍 글자가 어느 폰트에서도 안 재짐']); continue
                cells['×'.join(cell['cell'])]={'value':round(cell['term']+c3[0],1),'why':None,'roots':c3[2],'trust':c3[3]}; cnt['cell']+=1; chg['cell'].append((c3[0],cell['term']))
            if cells: E_['cellTerms'].setdefault(t,{})[lay]={'pair':it['pair'],'cells':cells}
json.dump(miss,open(OUT+'engine-floor-unfilled.json','w'),ensure_ascii=False,indent=0)
for sec in ('targets','initialEffects','medialEffects','finalEffects'):
    for t in E_[sec].values():
        for l in t.values():
            for c in ([l] if 'value' in l else l.values()): trust[c['trust']]+=1
for t in E_['cellTerms'].values():
    for l in t.values():
        for c in l['cells'].values(): trust[c['trust']]+=1
print('믿음:',dict(trust),'못 채운 칸:',len(miss),dict(collections.Counter(m[3] for m in miss)))
json.dump(E_,open(OUT+'engine-floor.json','w'),ensure_ascii=False,indent=1); json.dump(detail,open(OUT+'engine-floor-detail.json','w'),ensure_ascii=False,indent=1)
for k in ('targets','initial','medial','final'):
    a=np.abs(chg[k]); print('%s: %d / %d칸 채움. 노토에서 바뀐 크기 가운데 %.1fu, 10u 넘는 칸 %d'%(k,cnt[k],tot[k],np.median(a),int((a>10).sum())))
a=np.array([c for c,_ in chg['cell']]); n0=np.array([t for _,t in chg['cell']])
print('자모쌍 보정항: %d / %d칸. 노토 보정항 크기 가운데 %.1fu, 평균으로 바뀐 크기 가운데 %.1fu, 10u 넘게 바뀐 칸 %d, 평균 보정항이 노토와 부호가 뒤집힌 칸 %d'%(cnt['cell'],tot['cell'],np.median(np.abs(n0)),np.median(np.abs(a)),int((np.abs(a)>10).sum()),int((np.sign(n0+a)!=np.sign(n0)).sum())))
print('보정항이 평균에서 얼마나 남나(평균 보정항 ÷ 노토 보정항의 가운데값): %.2f'%np.median((n0+a)/n0))
