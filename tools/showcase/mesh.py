# A small mesh builder. Slots are materials; every triangle also carries a part: wall, roof, foundation, detail, glass.
import numpy as np, trimesh
PART=dict(wall=0,roof=1,foundation=2,detail=3,glass=4)
class Mesh:
    def __init__(s): s.b={}
    def add(s,slot,part,p,n,uv,c,t):
        """p,n: (k,3) uv: (k,2) c: (4,) or (k,4) 0..1, t: (m,3)"""
        p=np.asarray(p,float); k=len(p); n=np.broadcast_to(np.asarray(n,float),(k,3)); c=np.broadcast_to(np.asarray(c,float),(k,4)); t=np.asarray(t,int)
        if len(t)==0: return
        e=s.b.setdefault(slot,dict(p=[],n=[],uv=[],c=[],t=[],a=[],k=0)); e['p'].append(p); e['n'].append(n); e['uv'].append(np.asarray(uv,float)); e['c'].append(c); e['t'].append(t+e['k']); e['a'].append(np.full(len(t),PART[part],np.uint8)); e['k']+=k
    def quad(s,slot,part,q,c,uv=None,n=None):
        """four corners, counter-clockwise from outside"""
        q=np.asarray(q,float)
        if n is None: n=np.cross(q[1]-q[0],q[2]-q[0]); l=np.linalg.norm(n); 
        if n is not None and np.ndim(n)==1: l=np.linalg.norm(n); n=n/l if l>1e-12 else np.array([0,0,1.])
        if uv is None:
            a=q[1]-q[0]; la=np.linalg.norm(a); a=a/max(la,1e-9); b=np.cross(n,a); uv=np.c_[(q-q[0])@a,(q-q[0])@b]
        s.add(slot,part,q,n,uv,c,[[0,1,2],[0,2,3]])
    def box(s,slot,part,o,x,y,z,c,skip=(),uvs=1.0):
        """a box from corner o along three edge vectors (right-handed)"""
        o,x,y,z=[np.asarray(a,float) for a in (o,x,y,z)]
        F=dict(x0=(o,z,y),x1=(o+x,y,z),y0=(o,x,z),y1=(o+y,z,x),z0=(o,y,x),z1=(o+z,x,y))
        for k,(a,b,d) in F.items():
            if k not in skip: s.quad(slot,part,[a,a+b,a+b+d,a+d],c)
    def flat(s,slot,part,poly,f,n,c,uv=None):
        """a flat polygon with holes; f maps (k,2) to 3D"""
        v,t=trimesh.creation.triangulate_polygon(poly,engine='earcut'); p=f(v); n=np.asarray(n,float)
        if len(t)==0: return
        g=np.cross(p[t[:,1]]-p[t[:,0]],p[t[:,2]]-p[t[:,0]]).sum(0)
        if g@n<0: t=t[:,::-1]
        s.add(slot,part,p,n,v if uv is None else uv(v,p),c,t)
    def tube(s,slot,part,a,b,r,c,k=10,cap=True,r2=None):
        a,b=np.asarray(a,float),np.asarray(b,float); r2=r if r2 is None else r2; d=b-a; L=np.linalg.norm(d); d=d/L; x=np.cross(d,[0,0,1.] if abs(d[2])<.9 else [1.,0,0]); x/=np.linalg.norm(x); y=np.cross(d,x); w=np.linspace(0,2*np.pi,k+1); n=np.cos(w)[:,None]*x+np.sin(w)[:,None]*y
        p=np.r_[a+n*r,b+n*r2]; uv=np.r_[np.c_[w*r,np.zeros(k+1)],np.c_[w*r,np.full(k+1,L)]]; i=np.arange(k); s.add(slot,part,p,np.r_[n,n],uv,c,np.r_[np.c_[i,i+1,i+k+2],np.c_[i,i+k+2,i+k+1]])
        if cap: s.add(slot,part,np.r_[[b],b+n*r2],d,np.zeros((k+2,2)),c,np.c_[np.zeros(k,int),i+1,i+2])
    def done(s):
        out={}
        for k,e in s.b.items(): out[k]={'p':np.concatenate(e['p']).astype(np.float32),'n':np.concatenate(e['n']).astype(np.float32),'uv':np.concatenate(e['uv']).astype(np.float32),'c':np.concatenate(e['c']).astype(np.float32),'t':np.concatenate(e['t']).astype(np.int32),'a':np.concatenate(e['a'])}
        return out
