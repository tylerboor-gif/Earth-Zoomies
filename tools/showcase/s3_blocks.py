# A building as blocks: a rectangle along the walls under one to four roof planes. The roof is the highest of all blocks.
from s2_roofs import *
CAP=3.4; GP=1.7; BC=9.0; PC=4.0
def bh(b,uv):
    """height of a block at points, -inf outside"""
    r=b['r']; m=(uv[:,0]>=r[0])&(uv[:,0]<=r[2])&(uv[:,1]>=r[1])&(uv[:,1]<=r[3])
    z=np.full(len(uv),-1e9); q=uv[m]; z[m]=np.min(q[:,:2]@b['P'][:,:2].T+b['P'][:,2],axis=1) if m.any() else 0
    return z
class Fit:
    def __init__(s,P,G,ppm,base):
        s.P=P; s.G=G; s.ppm=ppm; s.base=base; s.H=np.full(len(P),-1e9); s.C=np.zeros(len(G),bool); s.blocks=[]
        lo=P[:,:2].min(0)-1; n=np.ceil((P[:,:2].max(0)+1-lo)/.5).astype(int); X,Y=np.meshgrid(np.arange(n[0]),np.arange(n[1])); s.grid=np.c_[X.ravel(),Y.ravel()]*.5+lo+.25
        d=cKDTree(P[:,:2]).query(s.grid)[0]; s.bare=np.clip((d-.75)/.6,0,1)*.25*ppm*.9     # cost of roof where no laser point fell
        s.GH=np.full(len(s.grid),-1e9)
    def rho(s,H): return np.minimum(np.abs(s.P[:,2]-H)/TOL,CAP).sum()
    def cost(s,blocks,H0=None,C0=None,g0=None):
        H=np.full(len(s.P),-1e9) if H0 is None else H0.copy(); C=np.zeros(len(s.G),bool) if C0 is None else C0.copy(); g=np.zeros(len(s.grid),bool) if g0 is None else g0.copy()
        for b in blocks:
            np.maximum(H,bh(b,s.P),out=H)
            r=b['r']; C|=(s.G[:,0]>r[0])&(s.G[:,0]<r[2])&(s.G[:,1]>r[1])&(s.G[:,1]<r[3]); g|=(s.grid[:,0]>r[0])&(s.grid[:,0]<r[2])&(s.grid[:,1]>r[1])&(s.grid[:,1]<r[3])
        return s.rho(H)+GP*C.sum()+(g*s.bare).sum(),H,C,g
    def penalty(s,bl): return sum(BC+PC*len(b['P']) for b in bl)
def props(pls,P):
    """blocks that the planes suggest"""
    out=[]; q=[]
    for i,a in enumerate(pls):
        A=P[a['pts']]; q.append((a['p'],A,np.quantile(A[:,:2],[.02,.98],axis=0)))
        lo,hi=np.quantile(A[:,:2],[.01,.99],axis=0); out.append(dict(P=a['p'][None],r=np.r_[lo-.15,hi+.15],n=len(A)))
    for ax in (0,1):
        o=1-ax
        for i,(p,A,ea) in enumerate(q):
            if not(p[ax]>.05 and abs(p[o])<.03): continue
            for j,(w,B,eb) in enumerate(q):
                if not(w[ax]<-.05 and abs(w[o])<.03): continue
                r=(w[2]-p[2])/(p[ax]-w[ax])
                if np.mean(A[:,ax]<r+.3)<.85 or np.mean(B[:,ax]>r-.3)<.85: continue
                na=A[(r-A[:,ax])<2.2]; nb=B[(B[:,ax]-r)<2.2]
                if len(na)<2 or len(nb)<2: continue
                la,ha=np.quantile(na[:,o],[.02,.98]); lb,hb=np.quantile(nb[:,o],[.02,.98]); ov=min(ha,hb)-max(la,lb)
                if ov<.35*min(ha-la,hb-lb) or ov<.3: continue
                lo,hi=min(la,lb),max(ha,hb); R=np.zeros(4); R[ax]=ea[0][ax]-.15; R[ax+2]=eb[1][ax]+.15; R[o]=lo-.15; R[o+2]=hi+.15
                out.append(dict(P=np.array([p,w]),r=R,n=len(A)+len(B)))
                sm=R.copy(); sm[o]=max(la,lb)-.15; sm[o+2]=min(ha,hb)+.15
                if ov<.8*(hi-lo): out.append(dict(P=np.array([p,w]),r=sm,n=len(A)+len(B)))
                # hips at the ends
                ends=[[None],[None]]
                for k,(h,Ch,eh) in enumerate(q):
                    if abs(h[ax])>.03 or abs(h[o])<.05: continue
                    if not (eh[0][ax]>R[ax]-1 and eh[1][ax]<R[ax+2]+1): continue
                    ends[0 if h[o]>0 else 1].append((h,eh))
                for h0 in ends[0]:
                    for h1 in ends[1]:
                        if h0 is None and h1 is None: continue
                        R2=R.copy(); Pl=[p,w]
                        if h0 is not None:
                            if h0[1][0][o]>lo+3: continue
                            Pl.append(h0[0]); R2[o]=h0[1][0][o]-.15
                        if h1 is not None:
                            if h1[1][1][o]<hi-3: continue
                            Pl.append(h1[0]); R2[o+2]=h1[1][1][o]+.15
                        out.append(dict(P=np.array(Pl),r=R2,n=len(A)+len(B)))
    return out
def merge(pls,P):
    """one roof slope that the scan saw as two"""
    out=[]
    for q in sorted(pls,key=lambda a:-len(a['pts'])):
        for o in out:
            if q['axis'] and o['axis'] and np.abs(q['p'][:2]-o['p'][:2]).max()<.06:
                X=P[q['pts']]; d=np.median(X[:,2]-X[:,:2]@o['p'][:2]-o['p'][2])
                if abs(d)<.22 and cKDTree(P[o['pts'],:2]).query(X[:,:2])[0].min()<3:
                    n0,n1=len(o['pts']),len(q['pts']); o['p']=o['p']+[0,0,d*n1/(n0+n1)]; o['pts']=np.r_[o['pts'],q['pts']]; break
        else: out.append(dict(q))
    return out
def tune(f,rest,b,steps=(.5,.25,.12)):
    c0,H,C,g=f.cost(rest); r=b['r'].copy(); best=f.cost([b],H,C,g)[0]
    for st in steps:
        for _ in range(4):
            ch=False
            for k in range(4):
                for d in (st,-st):
                    r2=r.copy(); r2[k]+=d
                    if r2[2]-r2[0]<.8 or r2[3]-r2[1]<.8: continue
                    c=f.cost([dict(P=b['P'],r=r2)],H,C,g)[0]
                    if c<best-.4: best,r,ch=c,r2,True
            if not ch: break
    return dict(P=b['P'],r=r),best
def fit(P,G,pls,base,ppm):
    f=Fit(P,G,ppm,base); cand=props(pls,P); bl=[]; cur,H,C,g=f.cost([])
    for it in range(W.get("n",14)):
        sc=[]
        for b in cand:
            c=f.cost([b],H,C,g)[0]+BC+PC*len(b['P']); sc.append(cur-c)
        o=np.argsort(sc)[::-1][:5]; best=None
        for k in o:
            if sc[k]<-10: continue
            b,c=tune(f,bl,cand[k]); gain=cur-(c+BC+PC*len(b['P']))
            if best is None or gain>best[0]: best=(gain,b)
        if best is None or best[0]<=0: break
        bl.append(best[1]); 
        if len(bl)>1 and it%2==1:
            for i in range(len(bl)): bl[i]=tune(f,bl[:i]+bl[i+1:],bl[i],(.25,.12))[0]
        cur,H,C,g=f.cost(bl)
        # drop what others now explain
        for i in range(len(bl)-1,-1,-1):
            if len(bl)>1:
                c=f.cost(bl[:i]+bl[i+1:]); 
                if c[0]-cur<BC+PC*len(bl[i]['P']): bl.pop(i); cur,H,C,g=f.cost(bl)
    if not bl: return None
    # equal edges where they nearly are, and ends that run into another roof go on until they are under it
    for ax in (0,1):
        v=sorted((b['r'][ax+e],i,ax+e) for i,b in enumerate(bl) for e in (0,2)); g_=[]
        for a in v:
            if g_ and a[0]-g_[-1][-1][0]<.34: g_[-1].append(a)
            else: g_.append([a])
        for q in g_:
            if len(q)<2: continue
            m=np.average([a[0] for a in q],weights=[np.prod(bl[a[1]]['r'][2:]-bl[a[1]]['r'][:2])**.5 for a in q]); old=[b['r'].copy() for b in bl]
            for _,i,k in q: bl[i]['r'][k]=m
            c=f.cost(bl)[0]
            if c>cur+7:
                for b,o in zip(bl,old): b['r']=o
            else: cur=c
    for i,b in enumerate(bl):
        for k in range(4):
            ax=k%2; o=1-ax; others=bl[:i]+bl[i+1:]
            def exposed(r):
                t=np.linspace(r[o]+.05,r[o+2]-.05,9); e=np.zeros((9,2)); e[:,ax]=r[k]+(-.02 if k>1 else .02); e[:,o]=t
                a=np.min(e@b['P'][:,:2].T+b['P'][:,2],axis=1); z=np.max([bh(q,e) for q in others],axis=0) if others else np.full(9,-1e9); return a>z-.02,z>-1e8
            ex,cov=exposed(b['r'])
            if ex.any() and cov.mean()>.6:
                for d in np.arange(.1,4.2,.1):
                    r=b['r'].copy(); r[k]+=d*(1 if k>1 else -1); e2,c2=exposed(r)
                    if not c2.all(): break
                    if not e2.any():
                        nb=dict(P=b['P'],r=r); c=f.cost(others+[nb])[0]
                        if c<cur+12: b['r']=r; cur=c
                        break
    cur,H,C,g=f.cost(bl)
    return bl,H,f
def roof_angle(P,flat):
    """the direction that the roof slopes themselves run in, modulo a quarter turn"""
    t=cKDTree(P[:,:2]); nb=t.query(P[:,:2],k=min(14,len(P)))[1]; Q=P[nb]-P[nb].mean(1,keepdims=True); u,w,v=np.linalg.svd(Q,full_matrices=False); n=v[:,2]; n=n*np.sign(n[:,2:]+1e-12); g=-n[:,:2]/np.maximum(n[:,2:],.2); s=np.hypot(*g.T); ok=(w[:,2]/np.sqrt(nb.shape[1])<.05)&(s>.15)&(s<2)
    if ok.sum()<20: return None
    a=np.arctan2(g[ok,1],g[ok,0])%(np.pi/2); h=np.array([np.exp(-(((a-c+np.pi/4)%(np.pi/2)-np.pi/4)/.03)**2).sum() for c in np.linspace(0,np.pi/2,181)]); c=np.linspace(0,np.pi/2,181)[h.argmax()]; d=(a-c+np.pi/4)%(np.pi/2)-np.pi/4; return c+np.median(d[abs(d)<.06])
def one(B,seed,th=None,buf=1.5,others=None):
    L,tree,G=W['L'],W['t'],W['G']; rng=np.random.default_rng(seed); th=main_angle(B) if th is None else th; cx,cy=B.centroid.x,B.centroid.y
    c,s=np.cos(th),np.sin(th); R=np.array([[c,s],[-s,c]]); fp=Polygon((np.array(B.exterior.coords)[:,:2]-[cx,cy])@R.T).buffer(0)
    rad=np.hypot(B.bounds[2]-B.bounds[0],B.bounds[3]-B.bounds[1])/2+buf+2; I=np.array(tree.query_ball_point([cx,cy],rad),int)
    if len(I)<20: return None
    X=L[I]; uv=(X[:,:2]-[cx,cy])@R.T; ins=shapely.contains_xy(fp.buffer(buf),uv[:,0],uv[:,1])&(True if others is None else ~shapely.contains_xy(others,X[:,0],X[:,1])); X=X[ins]; uv=uv[ins]
    gz=ground_at(G,X[:,0],X[:,1]); base=float(np.median(ground_at(G,*np.array(B.exterior.coords)[:,:2].T)))
    h=X[:,2]-gz; hi=(h>1.9)&(X[:,3]!=2)&(X[:,3]!=7)&(X[:,3]!=18)&(X[:,4]==X[:,5]); Gd=uv[h<.7]
    P=np.c_[uv[hi],X[hi,2]].astype(float)
    if len(P)<14: return None
    t=cKDTree(P); d,nb=t.query(P,k=min(9,len(P))); Q=P[nb]-P[nb].mean(1,keepdims=True); w=np.linalg.svd(Q,compute_uv=False)[:,2]/np.sqrt(nb.shape[1]); P0=P; P=P[w<.17]
    if len(P)<14: return None
    ppm=max(len(P)/max(fp.area,1),1.); pls,rest=planes(P,rng,max(5,int(.0018*len(P))))
    if not pls: return None
    regular(pls,P); pls=merge(pls,P); r=fit(P,Gd,[q for q in pls if q['axis']] or pls,base,ppm)
    if r is None: return None
    bl,H,f=r; e=P[:,2]-H
    return dict(c=(cx,cy),th=th,base=base,blocks=bl,foot=fp,pts=P0,ground=Gd,left=P[abs(e)>.3],ok=float((abs(e)<.15).mean()),rms=float(np.sqrt(np.mean(np.minimum(abs(e),.5)**2))),area=fp.area)
def work3(a):
    try: return a[0],one(a[1],a[0])
    except Exception as e:
        import traceback; return a[0],traceback.format_exc()[-400:]
if __name__=='__main__':
    import multiprocessing as mp
    b=gpd.read_parquet(O+'foot.parquet'); g=[(i,p if p.geom_type=='Polygon' else max(p.geoms,key=lambda q:q.area)) for i,p in enumerate(b.geometry)]
    if len(sys.argv)>1: g=g[:int(sys.argv[1])]
    t=time.time(); g.sort(key=lambda a:-a[1].area)
    with mp.Pool(4,init) as P: R=dict(P.imap_unordered(work3,g,chunksize=2))
    pickle.dump(R,open(O+'blocks.pkl','wb')); ok=[r for r in R.values() if isinstance(r,dict)]
    print(len(R),'ok',len(ok),'none',[i for i,r in R.items() if r is None][:20],'errors',[r for r in R.values() if isinstance(r,str)][:2],round(time.time()-t))
    print('rms',np.percentile([r['rms'] for r in ok],[10,50,90]),'inl',np.percentile([r['ok'] for r in ok],[5,10,50,90]),'blocks',np.percentile([len(r['blocks']) for r in ok],[10,50,90,99]))
