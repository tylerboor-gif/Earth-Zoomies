# Parked cars: the game's own models (public/world/cars), and where they stand by rule
import numpy as np, json, re, os
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
CARS_DIR=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../public/world/cars'); CATALOG=os.path.join(os.path.dirname(CARS_DIR),'../../src/cars/catalog.js')
def catalog():
    s=open(CATALOG).read(); return [json.loads(re.sub(r',\s*$','',l.strip())) for l in s.splitlines() if l.strip().startswith('{"name"')]
def parts(car):
    """slot -> arrays, metres, x to the nose, y left, z up"""
    b=open(f"{CARS_DIR}/{car['name']}.bin",'rb').read(); s=car['sizes'][0]; n=s['corners']; V=np.frombuffer(b,np.uint8,n*20,s['at']).reshape(n,20); I=np.frombuffer(b,np.uint32 if s['wide'] else np.uint16,s['indices'],s['at']+n*20).astype(np.int64).reshape(-1,3)
    p=V[:,:6].copy().view(np.int16).reshape(n,3)*1e-4; part=V[:,6]; opened=V[:,7]/255.; q=V[:,8:12].copy().view(np.int16).reshape(n,2)/32767.; st=V[:,12:16].copy().view(ST).reshape(n,2)*STK; tone=V[:,16:20]/255.
    nn=np.c_[q,1-abs(q).sum(1)]; f=np.maximum(-nn[:,2],0); nn[:,0]+=np.where(nn[:,0]>=0,-f,f); nn[:,1]+=np.where(nn[:,1]>=0,-f,f); nn/=np.linalg.norm(nn,axis=1)[:,None]; out={}
    for k,slot in ((0,'carpaint'),(1,'car1_'+car['name']),(2,'carglass'),(4,'car4_'+car['name'])):
        t=I[part[I[:,0]]==k]
        if not len(t): continue
        u,w=np.unique(t,return_inverse=True); c=tone[u].copy(); 
        if k in(1,4): c=np.c_[opened[u],c[:,1:]]
        a,b_,d=p[t[:,0]],p[t[:,1]],p[t[:,2]]; fn=np.cross(b_-a,d-a); same=(fn*nn[t].sum(1)).sum(1); print(car['name'],slot,len(t),'facing along',round((same>0).mean(),2)) if VERB else None
        if k==2: c=panes(p[u],w.reshape(-1,3),p)
        out[slot]=dict(p=p[u].astype(np.float32),n=nn[u].astype(np.float32),uv=st[u].astype(np.float32),c=c.astype(np.float32),t=w.reshape(-1,3).astype(np.uint32),a=np.full(len(t),3,np.uint8))
    return out
def panes(q,t,p):
    """What the glass of a car covers, told to the material in the colour of its corners: a cabin (sill, roof, half width, each halved; 1), or a lamp (place across, place up, width by height over eight; a half in front, nothing behind)"""
    _,w=np.unique(np.round(q*500).astype(int),axis=0,return_inverse=True); w=w.ravel(); m=w.max()+1; a=w[t]; l=connected_components(coo_matrix((np.ones(len(a)*2),(np.r_[a[:,0],a[:,1]],np.r_[a[:,1],a[:,2]])),shape=(m,m)),directed=False)[1][w]
    c=np.zeros((len(q),4)); cab=np.zeros(len(q),bool); side=cab.copy(); long=np.ptp(p[:,0])
    for i in np.unique(l):
        k=l==i; lo,hi=q[k].min(0),q[k].max(0)
        if hi[2]<1.28 and abs(lo[0]+hi[0])/2>.36*long and hi[2]-lo[2]<.45:
            e=q[k][:,:2]-q[k][:,:2].mean(0); d=np.linalg.svd(e,full_matrices=False)[2][0]; d=d*np.sign(d[1] if abs(d[1])>.2 else 1); u=e@d; g=np.ptp(u); h=hi[2]-lo[2]; c[k]=np.c_[(u-u.min())/max(g,1e-3),(q[k][:,2]-lo[2])/max(h,1e-3),np.full(k.sum(),min(g/max(h,1e-3)/8,1)),np.full(k.sum(),.5 if lo[0]>0 else 0.)]
        else: cab|=k; side|=k&(hi[2]-lo[2]>.2)&(hi[0]-lo[0]>.25)&(abs(lo[1]+hi[1])>.8)
    if cab.any():
        c[cab]=[np.percentile(q[side,2],4)/2,p[:,2].max()/2,np.percentile(abs(q[side,1]),50)/2,1.]
    return c
VERB=False; ST=np.uint16; STK=1/65535
if __name__=='__main__':
    VERB=True
    for c in catalog(): g=parts(c); print(c['name'],{k:len(e['t']) for k,e in g.items()},{k:(e['uv'].min(0).round(2).tolist(),e['uv'].max(0).round(2).tolist()) for k,e in g.items()})
