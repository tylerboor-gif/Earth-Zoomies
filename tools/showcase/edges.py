# The lawn's edge. Blades in squares along the grid stop short of a slanting slab in steps and leave a bare strip, the one thing that gave a lawn away from close by. So a row of its own
# runs along every slab, kerb and planted bed, each patch turned as the edge runs; the squares of the grid fill what lies behind it.
from facade import *; import pack, cv2, struct
from scipy.spatial import cKDTree
STEP,DEEP=.24,.125      # metres from patch to patch, and from the edge to a patch's middle
def outline():
    """what no blade grows on, as drawn: slabs, the street with its kerb, bark"""
    q=pickle.load(open(O+'areas.pkl','rb')); b=[p[1] for p in pickle.load(open(O+'beds.pkl','rb'))] if os.path.exists(O+'beds.pkl') else []
    return shapely.union_all([q['C'],q['R'].buffer(.13),*b]).simplify(.01)
def rings(g): return [np.asarray(l.coords) for p in polys(g,0) for p in [shapely.geometry.polygon.orient(p)] for l in (p.exterior,*p.interiors)]
def steps(c,step,least=.5):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; n=max(int(round(d[-1]/step)),1)
    if d[-1]<least: return None
    s=(np.arange(n)+.5)*d[-1]/n; return np.c_[np.interp(s,d,c[:,0]),np.interp(s,d,c[:,1])],np.clip(np.searchsorted(d,s,side='right')-1,0,len(c)-2)
class Edge:
    def __init__(s):
        s.G=outline(); P=[];N=[]
        for c in rings(s.G):
            q=steps(c,.06,.1)
            if q is None: continue
            e=np.diff(c,axis=0); e/=np.maximum(np.hypot(*e.T),1e-9)[:,None]; P.append(q[0]); N.append(np.c_[e[:,1],-e[:,0]][q[1]])      # outward: the area lies to the left
        s.P=np.concatenate(P); s.N=np.concatenate(N); s.T=cKDTree(s.P)
    def off(s,q,far=.7):
        """how far outside each point lies, metres, negative inside; nan where no edge is near"""
        d,i=s.T.query(q,distance_upper_bound=far,workers=3); k=np.isfinite(d); out=np.full(len(q),np.nan); j=i[k]; side=((q[k]-s.P[j])*s.N[j]).sum(1); out[k]=np.where(d[k]<.05,side,np.sign(side)*d[k]); return out
    def rows(s,good):
        """runs of patches: lists of points of the photo's grid, one after the other along the edge. good(points) says where there is lawn"""
        out=[]
        C=[q[0] for c in rings(s.G.buffer(DEEP,quad_segs=3)) if (q:=steps(c,STEP)) is not None]; k=good(np.concatenate(C)); a=0
        for c in C:
            g=np.flatnonzero(np.diff(np.r_[0,k[a:a+len(c)].astype(np.int8),0])); a+=len(c); out+=[c[i:j] for i,j in zip(g[::2],g[1::2]) if j-i>1]
        return out
def packed(runs):
    """for the layout: centimetres from the middle, east and south; the first point of each run, how many, then steps of one byte each way"""
    R=[np.rint((r@pack.TE.T)*np.array([100,-100])).astype(np.int32) for r in runs]; n=sum(len(r) for r in R); d=np.concatenate([np.diff(r,axis=0) for r in R]) if R else np.zeros((0,2),int); assert abs(d).max(initial=0)<128
    return struct.pack('<II',len(R),n)+np.array([r[0] for r in R],'<i4').reshape(-1,2).tobytes()+np.array([len(r) for r in R],'<i4').tobytes()+d.astype(np.int8).tobytes()
