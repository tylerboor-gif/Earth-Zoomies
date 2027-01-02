# What lies between a kerb and the houses: a strip of lawn, the walk, lawn again, and drives that cross all three. Where the walk is known, every metre along the kerb is either drive or lawn,
# and a drive has two straight sides from the kerb to the garage. walks.py finds the walk; this finds the drives. The photo's classes alone run together wherever the grass is pale.
from base import *; import cv2, shapely
from shapely.geometry import Polygon; from shapely.ops import unary_union
from scipy.ndimage import uniform_filter1d, percentile_filter
STEP,FINE=.5,.125
def sample(A,E,X):
    f=lambda im,k:np.concatenate([cv2.remap(im,((X[:,a:a+8000,0]+EXT)*k-.5).astype(np.float32),((EXT-X[:,a:a+8000,1])*k-.5).astype(np.float32),cv2.INTER_LINEAR,borderValue=0) for a in range(0,X.shape[1],8000)],1)
    return f(A,8).astype(np.float32),f(E,4)
def two(u,cost):
    """the best row of yes and no for u>0 and u<0, when each change costs"""
    T=len(u); v=np.zeros(2); back=np.zeros((T,2),int)
    for t in range(T):
        n=np.array([max(v[0],v[1]-cost),max(v[1],v[0]-cost)]); back[t]=[0 if v[0]>=v[1]-cost else 1,1 if v[1]>=v[0]-cost else 0]; v=n+np.array([-u[t],u[t]])
    q=int(v.argmax()); out=np.zeros(T,bool)
    for t in range(T-1,-1,-1): out[t]=q; q=back[t,q]
    return out
def drives(side,A,E,dH,at,axis=lambda p:None):
    """side: walks as walks.find() gives them. E: share of concrete, 25 cm. dH: metres to the nearest house. -> pieces of drive from the kerb to the house, and the ground between kerb and walk, which is lawn wherever no drive crosses it"""
    D=[]; zone=[]
    for g in side:
        p,o,mid=g[3]; w=g[2]; n=len(p)
        if n<20: continue
        out=mid+w/2; d=np.arange(0.,out.max()+4.5,FINE); X=p[None]+o[None]*d[:,None,None]; I,e=sample(A,E,X); L=np.log(I.mean(-1)+12.); b=I[...,2]/(I.sum(-1)+20.); rows=d[:,None]; walk=np.abs(rows-mid[None])<w/2-.25; strip=(rows>.45)&(rows<mid[None]-w/2-.25); yard=(rows>out[None]+.4)&(rows<out[None]+4.); S=strip.sum(0)>=5
        # concrete is as light and as even as the walk nearby, lawn like the darker part of strip and yard. The middle value of a column cares little for shade of twigs or a bin
        def column(M,m): return np.nanmedian(np.where(m,M,np.nan),0)
        def level(M,least):
            hi=percentile_filter(column(M,walk),65,41,mode='nearest'); y=column(M,yard); s_=np.where(S,column(M,np.where(S,strip,yard)),y); lo=np.minimum(percentile_filter(y,20,61,mode='nearest'),percentile_filter(s_,20,61,mode='nearest')); k=np.maximum(hi-lo,least); return [np.clip((v-lo)/k,-.3,1.25) for v in (s_,y)]
        with np.errstate(all='ignore'):
            import warnings; warnings.simplefilter('ignore'); l,c,q=level(L,.12),level(b,.008),[column(e,np.where(S,strip,yard)),column(e,yard)]
        us,uy=[.6*l[k]+.15*c[k]+.25*q[k]-.62 for k in (0,1)]; u=.5*us+.5*uy; on=two(uniform_filter1d(u,3,mode='nearest'),.8)
        ch=np.flatnonzero(np.diff(np.r_[False,on,False].astype(int))); zone.append(Polygon(np.r_[p+o*.02,(p+o*out[:,None])[::-1]]).buffer(0))
        for a,c_ in zip(ch[::2],ch[1::2]):
            if (c_-a)*STEP<2.2 or (c_-a)*STEP>22: continue
            c_=min(c_,n-1); q0,q1=p[a]+o[a]*out[a],p[c_]+o[c_]*out[c_]
            for y in inward((q0+q1)/2,o[a:c_+1].mean(0),np.hypot(*(q1-q0)),A,E,dH,at,axis((q0+q1)/2)):
                # its mouth: from its two front corners over walk and strip down to the kerb, a little wider there
                e_=p+o*out[:,None]; k0,k1=sorted(int(np.hypot(*(e_[max(a-8,0):c_+9]-v).T).argmin())+max(a-8,0) for v in y[1])
                if not 2<=(k1-k0)*STEP<1.7*np.hypot(*(y[1][1]-y[1][0]))+1: continue
                t=(p[k1]-p[k0])/max(np.hypot(*(p[k1]-p[k0])),.1); D.append((Polygon([p[k0]-o[k0]*.1-t*.45,*[p[k]-o[k]*.1 for k in range(k0,k1+1)],p[k1]-o[k1]*.1+t*.45,p[k1]+o[k1]*max(mid[k1]-w/2,.5),*[p[k]+o[k]*(out[k]+.1) for k in range(k1,k0-1,-1)],p[k0]+o[k0]*max(mid[k0]-w/2,.5)]).buffer(0),y[0]))
    return D,unary_union(zone+[Polygon()])
def span(g,wide,w0=.0,near=None,hold=0.):
    """the stretch of a profile around the middle that is concrete: most of what is above nothing, as wide as the mouth when in doubt"""
    n=len(g); k=n//2; c=np.cumsum(np.r_[0,g])*FINE; l=np.arange(0,k+9); r=np.arange(k-8,n+1); S=c[r][None]-c[l][:,None]; W=(r[None]-l[:,None])*FINE; S=S-.12*np.abs(W-wide)-1e3*(W<w0)
    if near is not None: S=S-hold*(np.abs((l[:,None]-k)*FINE-near[0])+np.abs((r[None]-k)*FINE-near[1]))
    a,b=np.unravel_index(S.argmax(),S.shape); return (l[a]-k)*FINE,(r[b]-k)*FINE,float(S[a,b])
def inward(c,d,wide,A,E,dH,at,axis=None):
    """from the walk to the house: the way and the width that hold most concrete, one for the near half and one for the far half, so that a drive may widen towards its garage"""
    d=d/np.hypot(*d); v=np.arange(-8,8.01,FINE); best=None; turns=[(t,.012*abs(t)) for t in range(-30,31,5)]
    if axis is not None:
        t=np.degrees(np.arctan2(axis[1],axis[0])-np.arctan2(d[1],d[0])); t=(t+45)%90-45
        if abs(t)<32: turns.append((t,.003*abs(t)))
    for turn,cost in turns:
        a=np.radians(turn); e=np.array([d[0]*np.cos(a)-d[1]*np.sin(a),d[0]*np.sin(a)+d[1]*np.cos(a)]); o=np.array([-e[1],e[0]]); us=np.arange(.2,30.,.35); P=c+e*us[:,None,None]+o*v[None,:,None]; mid=np.abs(v)<1.1; near=at(dH,P[:,mid].reshape(-1,2)).reshape(len(us),-1).mean(1)<.45; n=int(np.argmax(near)) if near.any() else 0
        I,q=sample(A,E,P.transpose(1,0,2)); I,q=I.transpose(1,0,2),q.T; L=np.log(I.mean(-1)+12.)
        if not n:                                    # no house ahead: as far as the concrete goes
            m=np.flatnonzero(uniform_filter1d(q[:,mid].mean(1),5)<.35); n=int(m[0]) if len(m) else len(us)
        if n<(6 if near.any() else 20): continue            # a drive that leads to no house in sight has to be long
        H=at(dH,P[:n].reshape(-1,2)).reshape(n,-1)<.2; hi=np.median(L[:6][:,mid]); lo=np.percentile(L[:n],20); z=.65*q[:n]+.35*np.clip((L[:n]-lo)/max(hi-lo,.08),-.2,1.2); z=np.where(H,.35,z)-.55; l,r,s=span(z.mean(0),wide,2.2); s-=cost*4
        if best is None or s>best[0]: best=(s,e,o,us[:n],z,l,r)
    if best is None or best[0]<.1: return []
    _,e,o,us,z,l,r=best; h=len(us)//2; U=us[-1]+.35; parts=[(l,r)]; n=len(v)//2
    if r-l>7:                                       # two drives side by side have lawn between them
        a_,b_=int(round(l/FINE))+n,int(round(r/FINE))+n; g=np.r_[False,two(uniform_filter1d(z[:,a_:b_].mean(0),5,mode='nearest'),1.1),False]; ch=np.flatnonzero(np.diff(g.astype(int))); parts=[((a-n+a_)*FINE,(b-n+a_)*FINE) for a,b in zip(ch[::2],ch[1::2]) if (b-a)*FINE>2.2] or parts
    got=[]
    for l,r in parts:
        if len(us)<10 or len(parts)>1: l0=l; r0=r; b=(0.,0.)
        else:
            l0,r0,_=span(z[:h].mean(0),wide,2.2,(l,r),.35); l1,r1,_=span(z[h:].mean(0),r-l,2.2,(l,r),.35); b=((l1-l0)/(U/2),(r1-r0)/(U/2)); b=tuple(0. if abs(x)<.06 else float(np.clip(x,-.3,.3)) for x in b)
            if b[0]==0: l0=l
            if b[1]==0: r0=r
        f=lambda u:(c+e*u+o*(l0+b[0]*(u-U/4)),c+e*u+o*(r0+b[1]*(u-U/4))); p0,q0=f(-.3); p1,q1=f(U+.3); got.append((Polygon([p0,p1,q1,q0]).buffer(0),(p0,q0)))
    return got
if __name__=='__main__':
    import pickle, sys, time; from scipy.spatial import cKDTree; import walks; t0=time.time(); A=np.load(O+'mosaic.npy'); F=np.load(O+'masks.npz'); hm=F['hm']>0; E=cv2.GaussianBlur((F['conc']&~hm).astype(np.float32),(0,0),.6); r=.25
    def at(m,p): p=np.atleast_2d(p); i=np.floor((p[:,0]+EXT)/r).astype(int); j=np.floor((EXT-p[:,1])/r).astype(int); k=(i>=0)&(j>=0)&(i<N25)&(j<N25); return np.where(k,m[np.clip(j,0,N25-1),np.clip(i,0,N25-1)],0)
    R=pickle.load(open(O+'plan.pkl','rb'))['R'].simplify(.04); S,_=walks.find(R,[],A,E); dH=cv2.distanceTransform((~hm).astype(np.uint8),cv2.DIST_L2,5)*r; B2=[v for v in pickle.load(open(O+'blocks2.pkl','rb')).values() if isinstance(v,dict)]; HK=cKDTree([h['c'] for h in B2]); axis=lambda p:(lambda t:(np.cos(t),np.sin(t)))(B2[HK.query(p)[1]]['th'])
    t1=time.time(); D,Z=drives(S,A,E,dH,at,axis); print(len(S),'walks',round(sum(s[1] for s in S)),'m',len(D),'drives',round(time.time()-t1),'s, wide',np.percentile([q.area/max(shapely.hausdorff_distance(q,q.centroid),1) for _,q in D],[10,50,90]).round(1)); pickle.dump([((0,255,0),[s[0] for s in S]),((0,160,255),[m for m,_ in D]),((255,0,255),[q for _,q in D])],open('/tmp/front.pkl','wb'))
