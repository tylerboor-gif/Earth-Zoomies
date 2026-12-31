# Patches of grass, half a metre square: single blades that bend, opaque, three to seven triangles each
import numpy as np
from mesh import Mesh
def patch(n,h,w,seed,lean=.5,size=.5,dry=.06):
    r=np.random.default_rng(seed); m=Mesh(); P=[];N=[];U=[];C=[];T=[]; k=0; q=int(np.ceil(np.sqrt(n))); g=np.stack(np.meshgrid(np.arange(q),np.arange(q)),-1).reshape(-1,2)[:n]
    for i in range(n):
        x=((g[i]+r.random(2))/q-.5)*size*1.04; a=r.uniform(0,2*np.pi); H=h*r.uniform(.6,1.25); W=w*r.uniform(.7,1.3); d=np.array([np.cos(a),np.sin(a)]); s=np.array([-d[1],d[0]]); b=lean*r.uniform(.3,1.4)*H; t=np.array([0,.4,.75,1.]) if h>.09 else np.array([0,.55,1.]); wd=W*np.array([1,.85,.5,0]) if h>.09 else W*np.array([1,.8,0])
        shade=r.uniform(.78,1.12); dr=r.random()<dry; j=0
        for e,(tt,ww) in enumerate(zip(t,wd)):
            c=np.r_[x+d*b*tt**2,H*tt*(1-.12*lean*tt)]; nn=np.r_[-d*1.,.55+.5*tt]; nn/=np.linalg.norm(nn)
            for sg in ((-1,1) if ww>0 else (0,)):
                P.append(c+np.r_[s*sg*ww/2,0]); N.append(.45*nn+.55*np.array([0,0,1.])+.25*sg*np.r_[s,0]); U.append([sg*.5+.5,tt]); C.append([shade,float(dr),.45+.55*tt,r.random() if False else tt])
        L=len(t); base=k
        for e in range(L-2): a0=base+2*e; T+=[[a0,a0+1,a0+3],[a0,a0+3,a0+2]]
        T.append([base+2*(L-2),base+2*(L-2)+1,base+2*(L-1)]); k+=2*(L-1)+1
    N=np.array(N); N/=np.linalg.norm(N,axis=1,keepdims=True); m.add('grass','detail',np.array(P),N,np.array(U),np.clip(np.array(C),0,1),np.array(T)); return m.done()
