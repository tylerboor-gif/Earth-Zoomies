# The measured walls without light and haze, sorted into brick and siding; the shares and colours go into rules.py
from facade import *; import collections
D=pickle.load(open(O+'wallcolor_raw.pkl','rb')); R=pickle.load(open(O+'blocks2.pkl','rb')); az,el=np.radians(187.),np.radians(36.); s=np.array([np.sin(az)*np.cos(el),np.cos(az)*np.cos(el)]); X=[]
for k,o in D.items():
    for w in o:
        for a,sh,n,sc,d in w['got']: X.append((*a,float(w['n']@s),sh,n,k,w['i']))
X=np.array(X); haze=np.array([16.,29.,37.]); L=np.clip((X[:,:3]-haze)/(255-haze),.002,1)**1.8; ns=X[:,3]; nb=np.linspace(-.9,.9,10); ref=[]
for b in nb: m=(abs(ns-b)<.13)&(X[:,4]>.3); ref.append([np.percentile(L[m,i],95)/.74 for i in range(3)] if m.sum()>80 else [np.nan]*3)   # the lightest walls are white siding
ref=np.array(ref); ok=~np.isnan(ref[:,0]); E=np.stack([np.interp(ns,nb[ok],ref[ok,i]) for i in range(3)],1); A=np.clip(L/E,.004,.85); W=collections.defaultdict(list)
for r,a in zip(X,A): W[(int(r[6]),int(r[7]))].append((a,(.1 if r[:3].max()>243 else 1)*(r[4]+.02)))
W={k:np.average([a for a,_ in v],axis=0,weights=[w for _,w in v]) for k,v in W.items()}; lum=lambda c:float(c@[.3,.59,.11]); out={}; med=lambda c,w:np.array([np.interp(.5,(np.cumsum(np.asarray(w)[np.argsort(np.asarray(c)[:,i])])-.5*np.asarray(w)[np.argsort(np.asarray(c)[:,i])])/np.sum(w),np.sort(np.asarray(c)[:,i])) for i in range(3)])
area=collections.defaultdict(dict)
for k,o in D.items():
    for w in o: area[k][w['i']]=w['area']
for k in {k for k,_ in W}:
    br,si,own=[],[],{}
    for (q,i),c in W.items():
        if q!=k or lum(c)<.035: continue
        t=c[0]/max(c[2],.01); a=area[k][i]; b=t>1.42 and lum(c)<.40; (br if b else si).append((c,a)); own[i]=('brick' if b else 'siding')
    out[k]=dict(own=own,brick=med(*zip(*br)) if br else None,siding=med(*zip(*si)) if si else None,share=sum(a for _,a in br)/max(sum(a for _,a in br+si),1e-6))
pickle.dump(out,open(O+'wallcolor.pkl','wb')); from sklearn.cluster import KMeans
sh=np.array([o['share'] for o in out.values()]); print('houses',len(out),'all brick',round(float((sh>.75).mean()),2),'part',round(float(((sh>.12)&(sh<=.75)).mean()),2),'none',round(float((sh<=.12).mean()),2))
for n,q in (('siding',14),('brick',8)):
    c=np.array([o[n] for o in out.values() if o[n] is not None and (n=='siding' or o['share']>.12)]); c=np.clip(c,.02,.8)**(1/2.2); km=KMeans(q,n_init=4,random_state=1).fit(c); w=np.bincount(km.labels_,minlength=q)/len(c); print(n,len(c),[(tuple(np.round(km.cluster_centers_[i],2).tolist()),round(float(w[i]),3)) for i in np.argsort(-w)])
