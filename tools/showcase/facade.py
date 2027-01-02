from cams import *; from house import *; import rasterio, cv2, json, pickle, trimesh
from rasterio.windows import Window
CR=json.load(open(D+'crops.json')); CAMS={k:c for k,c in load().items() if CR.get(k)}
OBL=[c for c in CAMS.values() if c.kind!='Color']; NAD=[c for c in CAMS.values() if c.kind=='Color']
_f={}
def patch(c,u0,v0,u1,v1):
    """a piece of a photo, in the photo's own pixels; black outside"""
    a=CR[c.id]; r=_f.get(c.id) or _f.setdefault(c.id,rasterio.open(D+f'crop/{c.id}.tif'))
    x0,y0,x1,y1=max(u0-a[0],0),max(v0-a[1],0),min(u1-a[0],a[2]),min(v1-a[1],a[3]); im=np.zeros((v1-v0,u1-u0,3),np.uint8)
    if x1>x0 and y1>y0: im[y0+a[1]-v0:y1+a[1]-v0,x0+a[0]-u0:x1+a[0]-u0]=r.read(window=Window(x0,y0,x1-x0,y1-y0)).transpose(1,2,0)
    return im
from porch import reach
class Home:
    def __init__(s,r,ov=.32):
        s.r=r; s.c=np.array(r['c']); c_,s_=np.cos(r['th']),np.sin(r['th']); s.M=np.array([[c_,-s_],[s_,c_]]); s.base=r['base']
        s.blocks=[Block(q['r'],q['P'],q.get('ov',ov),q.get('kind','house')) for q in r['blocks']]; level(s.blocks); reach(s.blocks)
    def world(s,p): p=np.asarray(p,float); return np.concatenate([p[...,:2]@s.M.T+s.c,p[...,2:]],-1)
    def solid(s):
        V=[];Fc=[]
        for f in roofs(s.blocks):
            p=s.blocks[f['block']].P[f['plane']]; v,t=trimesh.creation.triangulate_polygon(f['poly'],engine='earcut'); V.append(s.world(np.c_[v,v@p[:2]+p[2]])); Fc.append(t)
        for w in walls(s.blocks,s.base):
            v,t=trimesh.creation.triangulate_polygon(w['poly'],engine='earcut'); q=np.zeros((len(v),3)); q[:,w['axis']]=w['line']; q[:,1-w['axis']]=v[:,0]; q[:,2]=v[:,1]; V.append(s.world(q)); Fc.append(t)
        return trimesh.util.concatenate([trimesh.Trimesh(v,t,process=False) for v,t in zip(V,Fc)])
def wallpoints(h,w,t,z):
    q=np.zeros(np.broadcast(t,z).shape+(3,)); q[...,w['axis']]=w['line']; q[...,1-w['axis']]=t; q[...,2]=z; return h.world(q)
def normal(h,w):
    n=np.zeros(2); n[w['axis']]=w['sign']; return h.M@n
def flip(w):  # seen from outside, does t run to the right?
    return (w['sign']<0) if w['axis']==1 else (w['sign']>0)
def rectify(h,w,scene=None,res=.04,pad=.6,n=4):
    """the wall seen straight on, from the best photos: list of (cam, image, visible mask, score); rows go down, columns left to right from outside"""
    t0,z0,t1,z1=w['poly'].bounds; z0=max(z0,h.base-.8); W=int((t1-t0+2*pad)/res); Hh=int((z1-z0+2*pad)/res); ts=t0-pad+(np.arange(W)+.5)*res; zs=z1+pad-(np.arange(Hh)+.5)*res
    if not flip(w): ts=ts[::-1]
    T,Z=np.meshgrid(ts,zs); P=wallpoints(h,w,T,Z); N=np.r_[normal(h,w),0]; c0=P[Hh//2,W//2]; L=[]
    for c in OBL:
        v=c.C-c0; dist=np.linalg.norm(v); cs=v@N/dist
        if cs<.22: continue
        uv,_=c.project(P[::max(Hh-1,1)][:,[0,-1]].reshape(-1,3)); a=CR[c.id]
        if (uv.min(0)<np.array(a[:2])+4).any() or (uv.max(0)>np.array([a[0]+a[2],a[1]+a[3]])-4).any(): continue
        L.append((cs*1800/dist,c))
    out=[]
    for sc,c in sorted(L,key=lambda a:-a[0])[:n]:
        uv,_=c.project(P); u0,v0=np.floor(uv.reshape(-1,2).min(0)).astype(int)-2; u1,v1=np.ceil(uv.reshape(-1,2).max(0)).astype(int)+3
        im=cv2.remap(patch(c,u0,v0,u1,v1),(uv[...,0]-u0-.5).astype(np.float32),(uv[...,1]-v0-.5).astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT)
        vis=np.ones((Hh,W),bool)
        if scene is not None:
            s=6; Q=P[::s,::s].reshape(-1,3)+N*.05; dv=c.C-Q; dv/=np.linalg.norm(dv,axis=1,keepdims=True); hit=scene.ray.intersects_any(Q,dv); vis=cv2.resize((~hit).reshape(P[::s,::s].shape[:2]).astype(np.uint8),(W,Hh),interpolation=cv2.INTER_NEAREST)>0
        out.append((c,im,vis,sc))
    return out,(ts,zs)
def inside_mask(w,ts,zs):
    T,Z=np.meshgrid(ts,zs); return shapely.contains_xy(w['poly'],T,Z)
