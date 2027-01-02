# Looks for holes in the finished houses: where a look from outside meets the back of a surface first, one sees into the house or through it.
#   holes.py <Homes.zsm> [every n-th house]                                             the share of such looks, the worst houses and what one sees there. A good piece has 0.001: the thin edges of ridge caps
#   holes.py <Homes.zsm> <House_n> ex ey ez tx ty tz fov <out.png>                      one house in two seconds, backs in red. Metres in the house's own frame, from its ground
import sys, time, numpy as np, cv2; from zsm import Models; from embreex.rtcore_scene import EmbreeScene; from embreex.mesh_construction import TriangleMesh
A=sys.argv; M=Models(A[1]); rng=np.random.default_rng(1)
TONE=dict(siding=(150,160,170),trim=(240,240,240),shingle=(110,90,80),brick=(70,80,160),glass=(200,150,60),foundation=(120,120,120),paint=(200,220,240),metal=(60,60,60),slab=(190,190,185))
class House:
    def __init__(s,m):
        s.m=m; s.V=m['place']/100*[1,-1,1]; T=m['triangles']; n=m['normal']*[1,-1,1]; g=np.cross(s.V[T[:,1]]-s.V[T[:,0]],s.V[T[:,2]]-s.V[T[:,0]]); way=np.sign((g*n[T].mean(1)).sum(1)); g*=np.where(way==0,1,way)[:,None]
        s.g=g/np.maximum(np.linalg.norm(g,axis=1),1e-12)[:,None]; s.scene=EmbreeScene(); TriangleMesh(s.scene,s.V[T].astype(np.float32))
    def look(s,o,d):
        """which triangle each look meets, -1 for none; whether that is its back; where"""
        r=s.scene.run(o.astype(np.float32),d.astype(np.float32),output=1); k=r['primID']; b=np.zeros(len(k),bool); h=k>=0; b[h]=(s.g[k[h]]*d[h]).sum(1)>0; return k,b,o+d*np.where(h,r['tfar'],0)[:,None]
    def slot(s,k): return s.m['slots'][s.m['wears'][k]]
def around(V,n):
    lo,hi=V.min(0),V.max(0); c=(lo+hi)/2; a=rng.uniform(0,6.283,n); r=np.hypot(*(hi-lo)[:2])/2+rng.uniform(4,14,n); o=np.c_[c[0]+r*np.cos(a),c[1]+r*np.sin(a),np.where(rng.random(n)<.6,1.7,rng.uniform(2,14,n))]; q=lo+(hi-lo)*rng.random((n,3)); q[:,2]=np.maximum(q[:,2],.3); d=q-o; return o,d/np.linalg.norm(d,axis=1,keepdims=True)
if len(A)<5:
    L=[]; t=time.time()
    for i in range(0,len(M),int(A[2]) if len(A)>2 else 10):
        s=House(M[i]); k,b,p=s.look(*around(s.V,20000)); L.append((b.sum()/max((k>=0).sum(),1),s.m['name'],{}))
        for q in k[b]: w=L[-1][2]; w[s.slot(q)]=w.get(s.slot(q),0)+1
    q=np.array([l[0] for l in L]); print(len(L),'houses, share of looks that meet a back: mean %.4f, worst tenth %.4f'%(q.mean(),np.quantile(q,.9)),round(time.time()-t),'s')
    for s,n,w in sorted(L,key=lambda l:-l[0])[:8]: print('%.4f'%s,n,dict(sorted(w.items(),key=lambda a:-a[1])[:3]))
else:
    s=House(next(M[i] for i in range(len(M)) if M[i]['name']==A[2])); e,t=np.array([float(v) for v in A[3:9]]).reshape(2,3); W,H=1300,800; f=(t-e)/np.linalg.norm(t-e); r=np.cross(f,[0,0,1]); r/=np.linalg.norm(r); u=np.cross(r,f); z=np.tan(np.radians(float(A[9])/2))
    x,y=np.meshgrid((np.arange(W)+.5)/W*2-1,1-(np.arange(H)+.5)/H*2); d=f+r*(x*z)[...,None]+u*(y*z*H/W)[...,None]; d=(d/np.linalg.norm(d,axis=2,keepdims=True)).reshape(-1,3); k,b,_=s.look(np.tile(e,(len(d),1)),d); h=k>=0
    im=np.full((len(d),3),(255,200,120),np.float32); tone=np.array([TONE.get(q,(0,200,200)) for q in s.m['slots']],np.float32); im[h]=tone[s.m['wears'][k[h]]]*(.55+.45*np.abs(s.g[k[h]]@np.array([.4,-.5,.77])))[:,None]; im[b]=(0,0,255); cv2.imwrite(A[10],im.reshape(H,W,3).astype(np.uint8)); print('backs',round(b.mean(),5))
