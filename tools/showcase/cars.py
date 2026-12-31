# Parked cars: the game's own models (public/world/cars), and where they stand by rule
import numpy as np, json, re, os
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
        out[slot]=dict(p=p[u].astype(np.float32),n=nn[u].astype(np.float32),uv=st[u].astype(np.float32),c=c.astype(np.float32),t=w.reshape(-1,3).astype(np.uint32),a=np.full(len(t),3,np.uint8))
    return out
VERB=False; ST=np.uint16; STK=1/65535
if __name__=='__main__':
    VERB=True
    for c in catalog(): g=parts(c); print(c['name'],{k:len(e['t']) for k,e in g.items()},{k:(e['uv'].min(0).round(2).tolist(),e['uv'].max(0).round(2).tolist()) for k,e in g.items()})
