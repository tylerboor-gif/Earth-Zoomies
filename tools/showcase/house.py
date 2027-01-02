# From blocks to clean surfaces: roof pieces, wall panels, eaves. Building frame: u, v along the walls, z in metres (above the sea).
import numpy as np, shapely
from shapely.geometry import Polygon, box, LineString, MultiPolygon
from shapely.ops import unary_union
from shapely.affinity import scale
BIG=200.; CLEAR=.3   # metres: with less between two roofs the lower one would stick in the eaves of the higher
def polys(g,a=1e-4):
    if g.is_empty: return []
    return [p for p in (g.geoms if hasattr(g,'geoms') else [g]) if p.geom_type=='Polygon' and p.area>a]
def half(d):
    """where d.(u,v,1) <= 0"""
    l=np.hypot(d[0],d[1])
    if l<1e-7: return box(-BIG,-BIG,BIG,BIG) if d[2]<=0 else Polygon()
    n=np.array(d[:2])/l; o=-d[2]*n/l; t=np.array([-n[1],n[0]]); return Polygon([o+t*BIG,o-t*BIG,o-t*BIG-n*BIG,o+t*BIG-n*BIG])
class Block:
    def __init__(s,r,P,ov=.32,kind='house'):
        s.r=np.array(r,float); s.P=np.array(P,float); s.ov=np.full(4,ov); s.kind=kind; s.set()
    def set(s):
        s.w=s.r+np.array([1,1,-1,-1])*s.ov; s.R=box(*s.r); s.W=box(*s.w); s.reg=[]
        for i,p in enumerate(s.P):
            g=s.R
            for j,q in enumerate(s.P):
                if j!=i: g=g.intersection(half(p-q-([0,0,1e-9] if j>i else [0,0,0])))
            s.reg.append(g)
    def H(s,uv): uv=np.atleast_2d(uv); return np.min(uv@s.P[:,:2].T+s.P[:,2],axis=1)
def level(blocks,near=.4):
    """walls that were measured nearly in one plane stand in one: the one below the lower roof moves, for a gable and the eaves beside it are one wall"""
    L=[b for b in blocks if b.kind not in('porch','chimney')]; top=[b.P[:,2].max() if len(b.P)<2 else max(float(b.H(np.array([[x,y]]))[0]) for x in np.linspace(b.r[0],b.r[2],9) for y in np.linspace(b.r[1],b.r[3],9)) for b in L]
    for i in np.argsort(top,kind='stable'):             # the lowest first, each to the nearest plane of a higher one
        b=L[i]; new=b.ov.copy()
        for k,(ax,sg) in enumerate(SIDE):
            o=1-ax; best=near
            for j,c in enumerate(L):
                if j==i or (top[j],-j)<=(top[i],-i) or min(b.w[o+2],c.w[o+2])-max(b.w[o],c.w[o])<-.05: continue
                d=(b.w[k]-c.w[k])*sg
                if abs(d)<best and b.ov[k]+d>.02: best=abs(d); new[k]=b.ov[k]+d
        if (new!=b.ov).any(): b.ov=new; b.set()
def profile(b,k,line,z0,rect):
    """the block seen in the plane of a wall: polygon in (t,z) of what lies under its roof along that line. k=0: line u=const, 1: v=const"""
    o=1-k; t0,t1=rect[o],rect[o+2]
    if not(rect[k]-1e-6<=line<=rect[k+2]+1e-6): return None
    ts={t0,t1}
    a=b.P[:,o]; c=b.P[:,k]*line+b.P[:,2]
    for i in range(len(a)):
        for j in range(i):
            if abs(a[i]-a[j])>1e-7:
                t=(c[j]-c[i])/(a[i]-a[j])
                if t0<t<t1: ts.add(t)
    ts=sorted(ts); z=[float(np.min(a*t+c)) for t in ts]
    if max(z)<=z0: return None
    return Polygon([(t0,z0),(t1,z0)]+[(t,max(v,z0)) for t,v in zip(ts[::-1],z[::-1])]).buffer(0)
SIDE=[(0,-1),(1,-1),(0,1),(1,1)]   # rect index -> axis, outward sign
def walls(blocks,base,thick=.17):
    """visible wall panels: dict(block,k side index,axis,line,sign,poly in (t,z))"""
    out=[]
    for bi,b in enumerate(blocks):
        if b.kind in('porch','chimney'): continue
        for k,(ax,sg) in enumerate(SIDE):
            line=b.w[k]; o=1-ax; p=profile(b,ax,line,base-1.2,b.w)
            if p is None: continue
            p=p.intersection(box(-BIG,-1e4,BIG,1e4)); 
            top=thick*1.0; p=shapely.transform(p,lambda c:np.c_[c[:,0],np.where(c[:,1]>base-1.1,c[:,1]-top,c[:,1])]).buffer(0)
            for ci,c in enumerate(blocks):
                if ci==bi or c.kind in('porch','chimney'): continue
                eps=1e-3*(1 if ci<bi else -1)           # of two walls in one plane, keep the first
                q=profile(c,ax,line+sg*(.004+eps*0)+(0 if ci<bi else 0),base-1.3,c.w)
                if q is None:
                    if abs(line-c.w[k])<.004 and ci<bi: q=profile(c,ax,c.w[k],base-1.3,c.w)
                if q is not None: p=p.difference(shapely.transform(q,lambda z:np.c_[z[:,0],np.where(z[:,1]>base-1.1,z[:,1]-top,z[:,1])]).buffer(1e-4))
                if p.is_empty: break
            for g in polys(p,.08):
                m=g.buffer(-.04).buffer(.04,join_style=2)
                for g2 in polys(m,.12): out.append(dict(block=bi,k=k,axis=ax,line=float(line),sign=sg,poly=g2.simplify(.004)))
    return out
def ahead(b,c):
    """what lies in front of those walls of c that no wall of b stands before"""
    return [box(*((c.w[0],-BIG) if ax else (-BIG,c.w[1])),c.w[2],c.w[3]) if sg<0 else box(c.w[0],c.w[1],*((c.w[2],BIG) if ax else (BIG,c.w[3]))) for k,(ax,sg) in enumerate(SIDE) if (b.w[k]-c.w[k])*sg<.02]
def roofs(blocks):
    """visible roof pieces: dict(block, plane, poly in (u,v))"""
    out=[]
    for bi,b in enumerate(blocks):
        for i,g in enumerate(b.reg):
            if g.is_empty: continue
            for ci,c in enumerate(blocks):
                if ci==bi: continue
                for j,h in enumerate(c.reg):
                    if h.is_empty or not g.intersects(h): continue
                    d=b.P[i]-c.P[j]; d=d-np.array([0,0,1e-6 if ci<bi else -1e-6])
                    x=h.intersection(half(d))
                    # Out beyond its walls the higher roof only hangs over: what lies well below it there can be seen, or one looks into the house.
                    # But no strip of the lower one's eaves runs along in front of a wall that both share: the higher one ends it.
                    if not x.is_empty and c.kind not in('porch','chimney'): x=x.difference(half(d+[0,0,CLEAR]).difference(unary_union([c.W,*ahead(b,c)])))
                    if not x.is_empty: g=g.difference(x)
                if g.is_empty: break
            for q in polys(g,.01): out.append(dict(block=bi,plane=i,poly=q))
    return out
