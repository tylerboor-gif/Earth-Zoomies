# Chimneys: small flat things in the laser scan that stand higher than the roof. Beside a wall they come up from the ground. -> chimneys.pkl {house: [dict]} in the house's own frame
from facade import *; from build_house import *; from scipy.spatial import cKDTree; import collections, time
def roof(h,q): # height of the roof over each point; nan beside the house
    z=np.full(len(q),-1e9)
    for b in h.blocks:
        k=(q[:,0]>b.r[0])&(q[:,0]<b.r[2])&(q[:,1]>b.r[1])&(q[:,1]<b.r[3]); z[k]=np.maximum(z[k],b.H(q[k]))
    return z
def of(h,P):
    """P: points of the scan around the house"""
    q=np.c_[(P[:,:2]-h.c)@h.M,P[:,2]]; U=shapely.union_all([box(*b.w) for b in h.blocks]); ps=walls(h.blocks,h.base); out=[]
    near=shapely.points(q[:,:2]); d=shapely.distance(U,near); k=(d<1.4)&(q[:,2]>h.base+2.6); q,near=q[k],near[k]
    if len(q)<8: return out
    # beside the house count from the nearest spot on the roof
    c=np.array([[p.x,p.y] for p in shapely.get_point(shapely.shortest_line(U.buffer(-.05),near),0)]); z=roof(h,c); e=q[:,2]-z; hi=np.flatnonzero((e>.35)&(e<4.5))
    if len(hi)<3: return out
    T=cKDTree(q[hi,:2]); lab=np.full(len(hi),-1); n=0
    for s in range(len(hi)):
        if lab[s]>=0: continue
        st=[s]; lab[s]=n
        while st:
            for j in T.query_ball_point(q[hi[st.pop()],:2],.62):
                if lab[j]<0: lab[j]=n; st.append(j)
        n+=1
    for j in range(n):
        g=hi[lab==j]; p=q[g]; top=np.percentile(p[:,2],90); t=p[p[:,2]>top-.35]
        if len(t)<3: continue
        lo,up=t[:,:2].min(0),t[:,:2].max(0); s=up-lo; a,b=max(s),min(s)
        if a>2.6 or b>1.7 or a<.3: continue
        m=(lo+up)/2; f=len(t)/len(p); ez=top-roof(h,np.array([[q_.x,q_.y] for q_ in [shapely.get_point(shapely.shortest_line(U.buffer(-.05),shapely.Point(m)),0)]]))[0]
        ring=np.hypot(*(q[:,:2]-m).T); r=(ring>1.5)&(ring<3.); tree=float((e[r]>.6).mean()) if r.any() else 0.
        w=(ring<2.4)&((q[:,:2]<lo-.35)|(q[:,:2]>up+.35)).any(1); high=float((q[w,2]>top-.5).mean()) if w.any() else 0.   # a step in the roof has as much beside it, a chimney stands alone
        o=float(shapely.distance(U,shapely.Point(m))); ins=float(shapely.distance(U.boundary,shapely.Point(m))) if o==0 else -o
        if high>=.16 or tree>.12 or ez<.9 or t[:,2].std()>=.25 or w.sum()<6 or ins<-.65: continue   # what is left out here were steps in roofs and pointed evergreens
        out.append(dict(m=m,s=s,top=float(top),e=float(ez),n=len(t),flat=float(t[:,2].std()),share=f,tree=tree,high=high,around=int(w.sum()),inside=ins,world=h.world(np.r_[m,top])[:2]))
    keep=[]
    for c in sorted(out,key=lambda c:-c['n']):
        if all(np.hypot(*(c['m']-k['m']))>1.8 for k in keep): keep.append(c)
    for c in keep:                      # beside a wall, or through the roof
        c['i']=None; near=[]
        for i,w in enumerate(ps):
            fr=Frame(w); x=c['m'][fr.o]*fr.f; off=(c['m'][fr.ax]-fr.line)*fr.sg; g=fr.poly(w['poly']); x0,z0,x1,z1=g.bounds
            if x0+.3<x<x1-.3 and z0<h.base+1. and -.75<off<1.1: near.append((abs(off-.3),i,float(np.clip(x,x0+.75,x1-.75) if x1-x0>1.6 else x)))
        if near: _,c['i'],c['x']=min(near)
        c['w']=float(np.clip(max(c['s'])+.35,1.1,1.75))
    return keep
if __name__=='__main__':
    t0=time.time(); R=pickle.load(open(O+'blocks2.pkl','rb')); L=np.load(O+'lidar.npy'); L=L[np.isin(L[:,3],[1,6,20])][:,:3].astype(float); T=cKDTree(L[:,:2]); res={}
    for i,r in R.items():
        if not isinstance(r,dict): continue
        h=Home(r); w=np.array([b.w for b in h.blocks]); rad=np.hypot(*np.maximum(abs(w[:,:2].min(0)),abs(w[:,2:].max(0))))+1.5
        res[i]=of(h,L[T.query_ball_point(h.c,rad)])
    pickle.dump({i:c for i,c in res.items() if c},open(O+'chimneys.pkl','wb')); A=[(i,c) for i,l in res.items() for c in l]; print(len(res),'houses',len(A),'chimneys on',len({i for i,_ in A}),'beside a wall',sum(c['i'] is not None for _,c in A),round(time.time()-t0))
    for k in ('e','n','flat','share','tree','high','inside'): print(k,np.percentile([c[k] for _,c in A],[5,25,50,75,95]).round(2))
