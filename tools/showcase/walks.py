# Sidewalks and footpaths: the strip beside each kerb is unrolled, then the best band of concrete is followed along it, through the shade of trees and across drives
from base import *; import cv2, shapely, numpy as np
from shapely.geometry import Polygon, LineString; from shapely.ops import unary_union
from scipy.ndimage import uniform_filter1d, gaussian_filter1d, median_filter
STEP,FINE=.5,.125
def smoothline(p,s,ring):
    return np.stack([gaussian_filter1d(p[:,i],s,mode='wrap' if ring else 'nearest') for i in range(2)],1)
def unroll(A,E,p,o,d):
    """picture and evidence at p + o*d: rows d, columns along"""
    X=p[None]+o[None]*d[:,None,None]; f=lambda im,k:np.concatenate([cv2.remap(im,((X[:,a:a+8000,0]+EXT)*k-.5).astype(np.float32),((EXT-X[:,a:a+8000,1])*k-.5).astype(np.float32),cv2.INTER_LINEAR,borderValue=0) for a in range(0,len(p),8000)],1)
    return f(A,8).astype(np.float32),f(E,4)
def follow(I,E,d,wide,tau,switch,bend=.12,near=None,lawn=True):
    """I picture, E share of concrete, d distances. The best band, or none, for each step; returns start of the band (nan: none) and its strength. lawn: a walk in a lawn, crossed by drives; else one between a lot and its lawn"""
    L=np.log(I.mean(-1)+12.); L-=uniform_filter1d(cv2.GaussianBlur(L,(1,0),1) if False else L,21,axis=1)*0; g=I[...,2]/(I.sum(-1)+20.)   # blueness: concrete is grey, winter grass is tan
    ref=np.median(L,0,keepdims=True); L=np.clip(L-ref,-1.2,1.2); g=np.clip((g-np.median(g,0,keepdims=True))*22,-1.2,1.2); F=1.1*E+.55*L+.55*g; n=int(round(wide/FINE)); m=int(round(.5/FINE)); c=np.cumsum(np.vstack([np.zeros((1,F.shape[1])),F]),0); B=lambda a,b:(c[b]-c[a])/(b-a); K=len(d)-n-m
    S=np.full((K,F.shape[1]),-1.)
    for k in range(m,K):
        in_,x,y=B(k,k+n),B(k-m,k),B(k+n,k+n+m)
        if lawn: S[k]=np.clip(in_-.75*np.maximum(x,y)-.25*np.minimum(x,y),-.35,.9); S[k]=np.where(np.minimum(np.minimum(x,y),in_)>.75,np.maximum(S[k],tau-.02),S[k])      # where a drive crosses there is no edge to see: that says nothing against a walk
        else: S[k]=np.clip(in_-np.maximum(np.maximum(x,y),.5*(x+y)),-.35,.9)
    S=uniform_filter1d(S,3,axis=1)-tau
    if near is not None: S=S-near[:K,None]
    T=S.shape[1]; V=np.zeros(K+1); back=np.zeros((T,K+1),np.int16); idx=np.arange(K)
    for t in range(T):
        on=V[:K]; up=np.r_[on[1:],-1e9]-bend; dn=np.r_[-1e9,on[:-1]]-bend; st=np.stack([on,up,dn]); a=st.argmax(0); v=st[a,idx]; b=idx+np.array([0,1,-1])[a]; jump=V[K]-switch; w=v<jump; v=np.where(w,jump,v); b=np.where(w,K,b); k=int(on.argmax()); off=max(V[K],on[k]-switch); back[t,:K]=b; back[t,K]=K if V[K]>=on[k]-switch else k; V=np.r_[v+S[:,t],off]
    q=int(V.argmax()); out=np.full(T,np.nan)
    for t in range(T-1,-1,-1):
        if q<K: out[t]=d[q]
        q=back[t,q]
    return out,np.array([S[int(round((v-d[0])/FINE)),i]+tau if v==v else 0 for i,v in enumerate(out)]),F
def band(p,o,start,F,d,wide):
    """polygons of the walk, each stretch with a width of its own"""
    on=~np.isnan(start); ch=np.flatnonzero(np.diff(np.r_[False,on,False].astype(int))); G=[]
    for a,b in zip(ch[::2],ch[1::2]):
        if (b-a)*STEP<9: continue
        j=np.arange(a,b); s=start[a:b]; prof=np.median(np.stack([F[np.clip(np.round((s-d[0]+e)/FINE).astype(int),0,len(F)-1),j] for e in np.arange(-.75,3.4,FINE)]),1); lo=np.median(np.r_[prof[:3],prof[-4:]]); hi=np.median(prof[8:14]); h=prof>(lo+hi)/2; k=10; x=k
        while x<len(h) and h[x]: x+=1
        y=k
        while y>0 and h[y-1]: y-=1
        w=float(np.clip((x-y)*FINE,1.2,3.)); w=1.22 if w<1.4 else 1.52 if w<1.85 else 2.4 if w>2.1 else 1.83; mid=gaussian_filter1d(median_filter(s,15,mode='nearest'),6,mode='nearest')+(-.75+(x+y)/2*FINE); c=LineString(p[a:b]+o[a:b]*mid[:,None]).simplify(.03)
        G.append((c.buffer(w/2,cap_style='flat',join_style='round'),(b-a)*STEP,w,(p[a:b],o[a:b],mid)))
    return G
def beside(lots,A,house):
    """walks between a parking lot and the grass, inside what the photo takes for one paved piece. They are only a little lighter than the lot, so the picture gets four times the contrast"""
    out=[]
    for q in lots:
        for ring in [q.exterior,*q.interiors]:
            if ring.length<40: continue
            s=np.arange(0,ring.length,STEP); p=shapely.get_coordinates(shapely.line_interpolate_point(ring,s)); p=smoothline(p,2,True); t=np.roll(p,-4,0)-np.roll(p,4,0); t/=np.maximum(np.hypot(*t.T),1e-6)[:,None]; o=np.c_[t[:,1],-t[:,0]]; k=shapely.contains_xy(q,*(p+o*.8).T); o=np.where(k[:,None],o,-o); o=smoothline(o,3,True); o/=np.maximum(np.hypot(*o.T),1e-6)[:,None]
            d=np.arange(-1.5,5.,FINE); I,h=unroll(A,house,p,o,d); L=np.maximum(np.median(I[24:].mean(-1),0),60.)[None,:,None]; I=np.clip(I/L,.3,1.25)**4*150; I=median_filter(I,size=(1,7,1)); st,sc,F=follow(I,np.zeros(I.shape[:2],np.float32),d,1.3,.015,TURN,lawn=False,near=.03*np.maximum(np.abs(d-.1)-.4,0)); st[h[:12].max(0)>.3]=np.nan
            out+=band(p,o,st,F,d,1.3)
    return out
TURN=2.5
def find(R,foot,A,E):
    out=[]; polys=lambda g:[q for q in (g.geoms if hasattr(g,'geoms') else [g]) if q.geom_type=='Polygon']
    for q in polys(R):
        for ring in [q.exterior,*q.interiors]:
            if ring.length<60: continue
            s=np.arange(0,ring.length,STEP); p=shapely.get_coordinates(shapely.line_interpolate_point(ring,s)); p=smoothline(p,2,True); t=np.roll(p,-4,0)-np.roll(p,4,0); t/=np.maximum(np.hypot(*t.T),1e-6)[:,None]; o=np.c_[t[:,1],-t[:,0]]; k=shapely.contains_xy(R,*(p+o*.8).T); o=np.where(k[:,None],-o,o); o=smoothline(o,4,True); o/=np.maximum(np.hypot(*o.T),1e-6)[:,None]
            d=np.arange(.0,9.,FINE); I,e=unroll(A,E,p,o,d); X=p[None]+o[None]*d[:,None,None]; dead=shapely.contains_xy(R,X[...,0],X[...,1]); e=np.where(dead,0,e); I=np.where((dead|(I.sum(-1)<3))[...,None],0,I); st,sc,F=follow(I,e,d,1.25,.17,9.,near=.02*np.maximum(d-2.5,0)); st[dead[8:].mean(0)>.6]=np.nan
            out+=band(p,o,st,F,d,1.25)
    side=unary_union([g[0] for g in out]+[Polygon()]); free=[]
    for l in foot:
        l=l.difference(R.buffer(1.)); 
        for l in (l.geoms if hasattr(l,'geoms') else [l]):
            if l.length<12: continue
            s=np.arange(0,l.length,STEP); p=smoothline(shapely.get_coordinates(shapely.line_interpolate_point(l,s)),3,False); t=np.gradient(p,axis=0); t/=np.maximum(np.hypot(*t.T),1e-6)[:,None]; o=np.c_[t[:,1],-t[:,0]]; d=np.arange(-4.5,4.5,FINE); I,e=unroll(A,E,p,o,d); st,sc,F=follow(I,e,d,1.4,.10,14.,near=.02*np.abs(d+.7)); st=np.where(np.isnan(st),np.nan,st)
            free+=band(p,o,st,F,d,1.4)
    free=[g for g in free if g[0].intersection(side.buffer(1.2)).area<.6*g[0].area]
    return out,free
if __name__=='__main__':
    import pickle, sys, time, geopandas as gpd
    t0=time.time(); A=np.load(O+'mosaic.npy'); P=np.load(O+'prob.npy',mmap_mode='r'); print('classes',[round(float(P[::16,::16,c].astype(np.float32).mean()),3) for c in range(8)]); M=np.load(O+'masks.npz'); E=cv2.GaussianBlur((M['conc']&~M['hm']).astype(np.float32),(0,0),.6)
    R=pickle.load(open(O+'plan.pkl','rb'))['R']; R=R if hasattr(R,'geom_type') else unary_union(R); R=R.simplify(.04); sg=gpd.read_parquet(O+'streets.parquet'); foot=[q for g in sg.geometry[sg['class']=='footway'] for q in (g.geoms if hasattr(g,'geoms') else [g])]
    side,free=find(R,foot,A,E); print('sidewalks',round(sum(g[1] for g in side)),'m in',len(side),'widths',{w:round(sum(g[1] for g in side if g[2]==w)) for w in (1.22,1.52,1.83,2.4)},'footpaths',round(sum(g[1] for g in free)),'m',round(time.time()-t0)); pickle.dump((side,free),open('/tmp/walks.pkl','wb'))
