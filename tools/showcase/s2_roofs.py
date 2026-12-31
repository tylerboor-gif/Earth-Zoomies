# Roofs from the laser scan: planes, then flat pieces with straight edges. One building at a time; works with any scan of 3 points per m2 or more.
from base import *
import geopandas as gpd, sys, pickle, maxflow, time
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import Polygon, LineString, Point, MultiPolygon, box
from shapely.ops import unary_union, polygonize
from shapely.affinity import rotate
import shapely
TOL=.09; MAXP=[26]
def ground_at(g,x,y):
    n=g.shape[0]; i=np.clip(((np.asarray(x)+HALF+50)/.5-.5),0,n-1.001); j=np.clip(((np.asarray(y)+HALF+50)/.5-.5),0,n-1.001)
    a=i.astype(int); b=j.astype(int); fx=i-a; fy=j-b
    return (g[b,a]*(1-fx)+g[b,a+1]*fx)*(1-fy)+(g[b+1,a]*(1-fx)+g[b+1,a+1]*fx)*fy
def main_angle(p):
    c=np.array(p.exterior.coords)[:,:2]; d=np.diff(c,axis=0); l=np.hypot(*d.T); a=np.arctan2(d[:,1],d[:,0])
    s=np.angle((l*np.exp(4j*a)).sum())/4; return s
def clusters(P,r):
    t=cKDTree(P); q=np.array(list(t.query_pairs(r)))
    if len(q)==0: return np.arange(len(P))
    return connected_components(coo_matrix((np.ones(len(q)),(q[:,0],q[:,1])),shape=(len(P),)*2),directed=False)[1]
def planes(P,rng,minpts):
    """planes z=a u+b v+c, looking first for ones that face along the walls"""
    left=np.arange(len(P)); out=[]; free=0
    while len(left)>=minpts and len(out)<MAXP[0]:
        Q=P[left]; t=cKDTree(Q[:,:2]); best=(0,None)
        nb=t.query(Q[:,:2],k=min(9,len(Q)))[1]
        for it in range(260):
            i=rng.integers(len(Q)); js=nb[i]
            mode=it%5
            if mode<4:   # axis planes: slope along u or v only
                ax=mode%2; k=js[1:]; 
                far=t.query_ball_point(Q[i,:2],3.0); 
                if len(far)<4: continue
                j=far[rng.integers(len(far))]; d=Q[j,ax]-Q[i,ax]
                if abs(d)<.5: continue
                s=(Q[j,2]-Q[i,2])/d
                if abs(s)>1.9: continue
                if abs(s)<.045: s=0
                pl=np.zeros(3); pl[ax]=s; pl[2]=Q[i,2]-s*Q[i,ax]; bonus=1.0
            else:
                far=t.query_ball_point(Q[i,:2],2.5)
                if len(far)<6: continue
                s=Q[rng.choice(far,3,replace=False)]; A=np.c_[s[:,:2],np.ones(3)]
                if abs(np.linalg.det(A))<.4: continue
                pl=np.linalg.solve(A,s[:,2]); bonus=.72
                if np.hypot(pl[0],pl[1])>1.7: continue
            r=abs(Q[:,0]*pl[0]+Q[:,1]*pl[1]+pl[2]-Q[:,2])<TOL
            n=r.sum()*bonus
            if n>best[0]:
                idx=np.flatnonzero(r); lab=clusters(Q[idx,:2],1.25); m=np.bincount(lab).argmax(); idx=idx[lab==m]; n=len(idx)*bonus
                if n>best[0]: best=(n,pl,idx,bonus)
        if best[1] is None or len(best[2])<minpts: break
        n,pl,idx,bonus=best
        for _ in range(2):
            q=Q[idx]
            if bonus==1:
                ax=0 if pl[0]!=0 else 1
                if pl[0]==0 and pl[1]==0: pl=np.array([0,0,np.median(q[:,2])])
                else: s,c=np.polyfit(q[:,ax],q[:,2],1); pl=np.zeros(3); pl[ax]=s; pl[2]=c
            else: pl=np.linalg.lstsq(np.c_[q[:,:2],np.ones(len(q))],q[:,2],rcond=None)[0]
            r=np.flatnonzero(abs(Q[:,0]*pl[0]+Q[:,1]*pl[1]+pl[2]-Q[:,2])<TOL*1.25); lab=clusters(Q[r,:2],1.25)
            keep=np.unique(lab[np.isin(r,idx)]); m=max(keep,key=lambda k:(lab==k).sum()); idx=r[lab==m]
        out.append(dict(p=pl,axis=bonus==1,pts=left[idx])); left=np.setdiff1d(left,left[idx])
    return out,left
def regular(pls,P):
    """equal pitches where they are nearly equal, as carpenters do"""
    s=[(abs(q['p'][0])+abs(q['p'][1]),len(q['pts']),i) for i,q in enumerate(pls) if q['axis'] and (q['p'][0] or q['p'][1])]
    s.sort(key=lambda a:-a[1]); done=[]
    for v,n,i in s:
        for g in done:
            if abs(g[0]-v)<.05: g[1].append((v,n,i)); g[0]=sum(a*b for a,b,_ in g[1])/sum(b for _,b,_ in g[1]); break
        else: done.append([v,[(v,n,i)]])
    for v,l in done:
        for _,_,i in l:
            q=pls[i]; ax=0 if q['p'][0] else 1; sg=np.sign(q['p'][ax]); X=P[q['pts']]; q['p'][ax]=sg*v; q['p'][2]=np.median(X[:,2]-sg*v*X[:,ax])
def build(B,L,tree,G,seed=0):
    rng=np.random.default_rng(seed); th=main_angle(B); cx,cy=B.centroid.x,B.centroid.y
    c,s=np.cos(th),np.sin(th); R=np.array([[c,s],[-s,c]])        # world to building
    fp=Polygon((np.array(B.exterior.coords)[:,:2]-[cx,cy])@R.T).buffer(0)
    rad=np.hypot(B.bounds[2]-B.bounds[0],B.bounds[3]-B.bounds[1])/2+3
    I=np.array(tree.query_ball_point([cx,cy],rad),int)
    if len(I)<20: return None
    X=L[I]; uv=(X[:,:2]-[cx,cy])@R.T; ins=shapely.contains_xy(fp.buffer(1.3),uv[:,0],uv[:,1]); X=X[ins]; uv=uv[ins]
    gz=ground_at(G,X[:,0],X[:,1]); base=float(np.median(ground_at(G,*np.array(B.exterior.coords)[:,:2].T)))
    h=X[:,2]-gz; hi=(h>1.9)&(X[:,3]!=2)&(X[:,3]!=7)&(X[:,3]!=18)&(X[:,4]==X[:,5]); lo=(h<.7)
    P=np.c_[uv[hi],X[hi,2]].astype(float); Gd=uv[lo]
    if len(P)<14: return None
    # drop leaves and wires: points whose neighbours do not lie flat
    t=cKDTree(P*[1,1,1.0]); d,nb=t.query(P,k=min(9,len(P))); Q=P[nb]-P[nb].mean(1,keepdims=True); w=np.linalg.svd(Q,compute_uv=False)[:,2]/np.sqrt(nb.shape[1])
    P0=P; P=P[(w<.16)]
    if len(P)<14: return None
    area=fp.area; minpts=max(7,int(.0022*len(P)))
    pls,rest=planes(P,rng,minpts)
    if not pls: return None
    regular(pls,P)
    ext=box(*fp.buffer(1.2).bounds)
    # candidate lines
    lines=[]; ed=[[],[]]
    for i,a in enumerate(pls):
        A=P[a['pts']]
        for k in (0,1):
            lo_,hi_=np.quantile(A[:,k],[.012,.988]); n=len(A)
            ed[k]+= [(lo_-.12,n),(hi_+.12,n)]
        for b in pls[i+1:]:
            C=P[b['pts']]; dmin=cKDTree(A[:,:2]).query(C[:,:2])[0].min()
            if dmin>2.6: continue
            q=a['p']-b['p']
            if np.hypot(q[0],q[1])<.05: continue
            n=q[:2]/np.hypot(*q[:2]); o=-q[2]*n/np.hypot(*q[:2]); dirn=np.array([-n[1],n[0]])
            both=np.r_[A[:,:2],C[:,:2]]; tt=(both-o)@dirn; near=abs((both-o)@n)<2.5
            if near.sum()<3: continue
            t0,t1=tt[near].min()-2.0,tt[near].max()+2.0; lines.append(LineString([o+dirn*t0,o+dirn*t1]))
    c2=np.array(fp.exterior.coords)
    for a,b in zip(c2[:-1],c2[1:]):
        d=b-a; l=np.hypot(*d)
        if l<.6: continue
        k=0 if abs(d[1])>abs(d[0]) else 1
        if min(abs(d))/l<.12: ed[k].append(((a[k]+b[k])/2,l*2))
        else: lines.append(LineString([a-d/l*.3,b+d/l*.3]))
    x0,y0,x1,y1=ext.bounds
    for k in (0,1):
        e=sorted(ed[k]); g=[]
        for v,n in e:
            if g and v-g[-1][0]/g[-1][1]<.28: g[-1][0]+=v*n; g[-1][1]+=n
            else: g.append([v*n,n])
        for a,n in g:
            v=a/n
            lines.append(LineString([(v,y0),(v,y1)]) if k==0 else LineString([(x0,v),(x1,v)]))
    net=unary_union(lines+[ext.exterior]); cells=[c for c in polygonize(net) if c.area>.004]
    if len(cells)>4000: return None
    n=len(cells); K=len(pls); st=shapely.STRtree(cells); PL=np.array([q['p'] for q in pls])
    cost=np.zeros((n,K+1)); car=np.array([c.area for c in cells]); cen=np.array([c.representative_point().coords[0] for c in cells])
    ii,ci=st.query(shapely.points(P[:,:2]),predicate='within'); res=abs(P[ii,0:1]*PL[:,0]+P[ii,1:2]*PL[:,1]+PL[:,2]-P[ii,2:3])
    dat=np.minimum(res/TOL,4.0)
    np.add.at(cost,(ci[:,None],np.arange(K)),dat); np.add.at(cost,(ci,K),3.4)
    if len(Gd):
        ii,ci=st.query(shapely.points(Gd),predicate='within'); np.add.at(cost,(ci[:,None],np.arange(K)),1.6)
    ppm=max(len(P)/max(area,1),1.0)
    for k,q in enumerate(pls):   # far from its own points a plane is only a guess
        d=cKDTree(P[q['pts'],:2]).query(cen)[0]; cost[:,k]+=car*ppm*np.clip((d-.7)*1.3,0,5)
        z=cen@PL[k,:2]+PL[k,2]; cost[:,k]+=np.where(z<base+1.7,50,0)
    inside=shapely.contains_xy(fp,cen[:,0],cen[:,1]); cost[:,K]+=np.where(inside,car*ppm*.9,0); cost[:,:K]+=np.where(inside,0,car*ppm*.55)[:,None]
    # neighbours
    L_=[]; a,b=st.query(cells,predicate='touches')
    for i,j in zip(a,b):
        if i<j:
            sh=cells[i].intersection(cells[j]); 
            if sh.length>.02: m=sh.interpolate(.5,normalized=True); L_.append((i,j,sh.length,m.x,m.y))
    E_=np.array(L_); 
    if len(E_)==0: E_=np.zeros((0,5))
    zm=E_[:,3:5]@PL[:,:2].T+PL[:,2] if len(E_) else np.zeros((0,K))
    def pair(la,lb):
        if len(E_)==0: return np.zeros(0)
        o=la==lb; za=np.where(la<K,np.take_along_axis(zm,np.minimum(la,K-1)[:,None],1)[:,0],-99); zb=np.where(lb<K,np.take_along_axis(zm,np.minimum(lb,K-1)[:,None],1)[:,0],-99)
        st_=np.minimum(abs(za-zb)/.35,1); return np.where(o,0,E_[:,2]*(1.1+2.2*st_))
    lab=cost.argmin(1); I_=E_[:,0].astype(int); J_=E_[:,1].astype(int)
    def energy(l): return cost[np.arange(n),l].sum()+pair(l[I_],l[J_]).sum()
    e=energy(lab)
    for sweep in range(4):
        ch=False
        for al in range(K+1):
            g=maxflow.Graph[float](n,len(E_)); g.add_nodes(n); D0=cost[np.arange(n),lab].copy(); D1=cost[:,al].copy()
            A00=pair(lab[I_],lab[J_]); A01=pair(lab[I_],np.full(len(I_),al)); A10=pair(np.full(len(I_),al),lab[J_])
            bad=A00>A01+A10; A00=np.where(bad,A01+A10,A00)
            # E = A00 (1-x)(1-y) + A01 (1-x) y + A10 x (1-y)
            np.add.at(D1,I_,A10-A00); np.add.at(D1,J_,-A10+0*A00); np.add.at(D0,I_,0)
            c_=A01+A10-A00
            for q in range(len(I_)): g.add_edge(I_[q],J_[q],c_[q],0.0)
            const=A00.sum()
            # after rewriting: A00 + x(A10-A00) + y(-A10) + (1-x) y c, with c=A01+A10-A00
            for q in range(n): g.add_tedge(q,D1[q],D0[q])
            g.maxflow(); x=np.array([g.get_segment(q) for q in range(n)])==0
            new=np.where(x,al,lab); e2=energy(new)
            if e2<e-1e-6: lab,e,ch=new,e2,True
        if not ch: break
    fac=[]
    for k in range(K):
        m=[cells[i] for i in np.flatnonzero(lab==k)]
        if not m: continue
        U=unary_union(m)
        for p in (U.geoms if U.geom_type=='MultiPolygon' else [U]):
            if p.area>.35: fac.append((k,p))
    if not fac: return None
    ro=unary_union([p for _,p in fac]); r=[]
    for k,p in fac:
        q=P[shapely.contains_xy(p,P[:,0],P[:,1])]; r+=list(q[:,:2]@PL[k,:2]+PL[k,2]-q[:,2])
    r=np.array(r) if r else np.zeros(1)
    return dict(c=(cx,cy),th=th,base=base,planes=[(PL[k],p) for k,p in fac],pts=P0,foot=fp,rms=float(np.sqrt(np.mean(np.minimum(abs(r),.5)**2))),ok=float((abs(r)<.15).mean()),iou=ro.intersection(fp).area/ro.union(fp).area)
def work(a):
    i,g=a
    try: r=build(g,W['L'],W['t'],W['G'],i)
    except Exception as e: return i,repr(e)[:120]
    return i,r
W={}
def init():
    W['L']=np.load(O+'lidar.npy'); W['t']=cKDTree(W['L'][:,:2]); W['G']=np.load(O+'ground.npy')
if __name__=='__main__':
    import multiprocessing as mp
    b=gpd.read_parquet(O+'foot.parquet'); g=[(i,p if p.geom_type=='Polygon' else max(p.geoms,key=lambda q:q.area)) for i,p in enumerate(b.geometry)]
    if len(sys.argv)>1: g=g[:int(sys.argv[1])]
    t=time.time()
    with mp.Pool(4,init) as P: R=dict(P.imap_unordered(work,g,chunksize=4))
    pickle.dump(R,open(O+'roofs.pkl','wb')); ok=[r for r in R.values() if isinstance(r,dict)]
    print(len(R),'ok',len(ok),'none',sum(r is None for r in R.values()),'errors',[r for r in R.values() if isinstance(r,str)][:4],round(time.time()-t))
    print('rms',np.percentile([r['rms'] for r in ok],[10,50,90]),'inl',np.percentile([r['ok'] for r in ok],[10,50,90]),'iou',np.percentile([r['iou'] for r in ok],[5,10,50,90]),'faces',np.percentile([len(r['planes']) for r in ok],[10,50,90,99]))
