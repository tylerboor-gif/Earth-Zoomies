# Trees that grow: branches reach for points in a crown of the species' shape, get thick by what they carry, and end in real leaves
import numpy as np
from scipy.spatial import cKDTree
from mesh import Mesh
def envelope(kind,h):
    """radius of the crown at height share t (0 at the crown's foot, 1 at the top)"""
    return dict(oval=lambda t:np.sin(np.pi*np.clip(t*.93+.07,0,1)**.75)**.8, round=lambda t:np.sqrt(np.clip(1-(2*t-.86)**2/1.32,0,1)), cone=lambda t:np.clip(1.04-t,0,1)**.85*np.clip(t*9+.55,0,1), vase=lambda t:np.clip(.35+t*1.25,0,1)*np.sqrt(np.clip(1-np.clip((t-.62)/.38,0,1)**2,0,1)), tall=lambda t:np.sqrt(np.clip(1-(2*t-1.02)**2/1.06,0,1)))[kind]
def crown_points(rng,sp,n):
    H=sp['h'];z0=sp['bole'];R=sp['r']; f=envelope(sp['shape'],H); P=[]
    lob=rng.normal(size=(7,3)); lob/=np.linalg.norm(lob,axis=1)[:,None]
    while len(P)<n:
        t=rng.random(n*3); a=rng.uniform(0,2*np.pi,n*3); q=np.sqrt(rng.random(n*3)); d=np.c_[np.cos(a),np.sin(a),(t-.5)*1.4]; d/=np.linalg.norm(d,axis=1)[:,None]; w=1+sp.get('lump',.22)*np.max(np.maximum((d@lob.T)-.72,0)/.28,axis=1)-sp.get('lump',.22)*.5
        r=f(t)*R*w; k=rng.random(len(t))<(r/R)**2; P+=np.c_[np.cos(a)*q*r,np.sin(a)*q*r,z0+t*(H-z0)][k].tolist()
    P=np.array(P[:n]); keep=(np.hypot(P[:,0],P[:,1])>sp.get('hollow',.35)*np.interp((P[:,2]-z0)/(H-z0),[0,.2,1],[R*.6,R,R*.0])*rng.random(n)); return P[keep]
def grow(rng,sp):
    """space colonisation: nodes, parents"""
    H=sp['h']; st=sp.get('step',H/42); A=crown_points(rng,sp,sp.get('points',1500)); N=[np.zeros(3)]; par=[-1]; bend=rng.normal(0,.018,2)
    top=sp['bole']*1.02 if sp['shape'] in('round','vase') else H*.80
    while N[-1][2]<top: d=np.array([bend[0]+rng.normal(0,.05),bend[1]+rng.normal(0,.05),1.]); d/=np.linalg.norm(d); N.append(N[-1]+d*st); par.append(len(N)-2)
    N=[np.array(n) for n in N]; di=H*sp.get('reach',.22); dk=st*2.1; dirs=[np.array([0,0,1.])]*len(N)
    for it in range(170):
        if len(A)<8 or len(N)>9000: break
        t=cKDTree(np.array(N)); d,i=t.query(A,distance_upper_bound=di); ok=np.isfinite(d)
        if not ok.any(): di*=1.4; continue
        v=np.zeros((len(N),3)); u=(A[ok]-np.array(N)[i[ok]]); u/=np.maximum(np.linalg.norm(u,axis=1),1e-6)[:,None]; np.add.at(v,i[ok],u); g=np.unique(i[ok]); new=[]
        for j in g:
            if j==0 or N[j][2]<sp['bole']*.92: continue
            w=v[j]/np.linalg.norm(v[j]) if np.linalg.norm(v[j])>1e-6 else dirs[j]; w=w*.72+dirs[j]*.28+np.array([0,0,sp.get('up',.08)])+rng.normal(0,.10,3); w/=np.linalg.norm(w); new.append((j,N[j]+w*st,w))
        if not new: break
        T=cKDTree(np.array(N)); add=0
        for j,p,w in new:
            if T.query(p)[0]>st*.45: N.append(p); par.append(j); dirs.append(w); add+=1
        d,_=cKDTree(np.array(N)).query(A); A=A[d>dk]
        if add==0: break
    return np.array(N),np.array(par)
def whorls(rng,sp):
    """conifers: a straight stem and whorls of boughs that hang a little"""
    H=sp['h']; N=[np.zeros(3)]; par=[-1]; n=int(H/.33); 
    for k in range(1,n+1): N.append(np.array([rng.normal(0,.004)*k,rng.normal(0,.004)*k,H*k/n])); par.append(k-1)
    f=envelope('cone',H); z=sp['bole']
    while z<H*.985:
        t=(z-sp['bole'])/(H-sp['bole']); L=sp['r']*f(t)*1.05+.12; m=rng.integers(5,8); a0=rng.uniform(0,6.3); j=int(round(z/H*n))
        for k in range(m):
            a=a0+2*np.pi*k/m+rng.normal(0,.18); l=L*rng.uniform(.78,1.1); s=max(int(l/.16),2); p=N[j].copy(); p[2]=z+rng.normal(0,.05); q=j; pitch=np.interp(t,[0,.6,1],[-.10,.22,.8]); N.append(p); par.append(q); q=len(N)-1
            for e in range(s):
                b=pitch-.34*(e/s)*(1-t)+.40*(e/s)**2; d=np.array([np.cos(a)*np.cos(b),np.sin(a)*np.cos(b),np.sin(b)]); p=p+d*l/s; N.append(p); par.append(q); q=len(N)-1
                if e>=1 or s<4:      # side twigs, longest in the middle of the bough
                    sd=np.array([-np.sin(a),np.cos(a),0.]); tl=min(l*.42,.95)*np.sin(np.pi*np.clip((e+1.2)/(s+1.4),0,1))**.7*rng.uniform(.7,1.15)
                    for g in (-1,1):
                        u=d*.72+sd*g*.75+np.array([0,0,rng.uniform(-.28,-.02)]); u/=np.linalg.norm(u); v=p; qq=q; ns=max(int(tl/.13),1)
                        for w in range(ns): v=v+(u+np.array([0,0,-.05*w]))*tl/ns; N.append(v); par.append(qq); qq=len(N)-1
        z+=rng.uniform(.75,1.2)*sp.get('gap',.30)*(1.15-.6*t)
    return np.array(N),np.array(par)
def thick(N,par,sp):
    n=len(N); r=np.zeros(n); e=2.35; tip=sp.get('tip',.006); kids=np.zeros(n,int); np.add.at(kids,par[1:],1); a=np.zeros(n)
    for i in range(n-1,-1,-1):
        if kids[i]==0: a[i]=tip**e
        r[i]=a[i]**(1/e)
        if par[i]>=0: a[par[i]]+=a[i]
    want=sp['trunk']; k=np.log(want/tip)/np.log(max(r[0],tip*1.5)/tip); return tip*(r/tip)**k,kids
def limbs(m,N,par,r,kids,sp,rng,big=.045):
    """tubes along the chains, each following its thickest child"""
    n=len(N); ch=[[] for _ in range(n)]
    for i in range(1,n): ch[par[i]].append(i)
    start=[(0,-1)]; bark=np.r_[sp['bark'],1.]
    while start:
        i,p=start.pop(); c=[] if p<0 else [p]; c.append(i)
        while ch[i]:
            k=sorted(ch[i],key=lambda j:-r[j]); start+=[(j,i) for j in k[1:]]; i=k[0]; c.append(i)
        c=np.array(c); P=N[c]; R=r[c].copy(); 
        if p>=0: R[0]=R[1]
        if len(c)<2 or R[0]<sp.get('minr',.0045): continue
        keep=np.ones(len(c),bool)
        if R[0]<.03: keep[1:-1]=np.arange(1,len(c)-1)%2==0
        P=P[keep];R=R[keep]; K=14 if R[0]>.09 else 8 if R[0]>.035 else 5 if R[0]>.012 else 3; T=np.gradient(P,axis=0); T/=np.maximum(np.linalg.norm(T,axis=1),1e-9)[:,None]; x=np.cross(T[0],[1,0,0] if abs(T[0][0])<.9 else [0,1,0]); x/=np.linalg.norm(x); w=np.linspace(0,2*np.pi,K+1); V=[];NN=[];U=[];s=0
        for k in range(len(P)):
            x=x-T[k]*(x@T[k]); x/=np.linalg.norm(x); y=np.cross(T[k],x); q=np.cos(w)[:,None]*x+np.sin(w)[:,None]*y; s+=0 if k==0 else np.linalg.norm(P[k]-P[k-1]); rr=R[k]*(1+ (.35*np.exp(-P[k][2]/.28)*(1+.35*np.cos(w*5+1)) if p<0 else 0)); V.append(P[k]+q*(rr[:,None] if np.ndim(rr) else rr)); NN.append(q); U.append(np.c_[w*R[0],np.full(K+1,s)])
        i=np.arange(K); F=np.concatenate([np.r_[np.c_[i,i+1,i+K+2],np.c_[i,i+K+2,i+K+1]]+k*(K+1) for k in range(len(P)-1)]); m.add('bark','detail',np.concatenate(V),np.concatenate(NN),np.concatenate(U),bark,F)
def leaves(m,N,par,r,kids,sp,rng):
    """sprays of leaves near the ends of the twigs, turned to the light; each leaf is two or four folded triangles"""
    tips=np.flatnonzero(r<sp.get('leafy',.011)); n=sp['leaves']; j=rng.choice(tips,n); D=N[j]-N[np.maximum(par[j],0)]; D/=np.maximum(np.linalg.norm(D,axis=1),1e-6)[:,None]; c=N.mean(0); s=sp['leaf']; L=s*rng.uniform(.7,1.25,n)
    off=rng.normal(size=(n,3)); off/=np.linalg.norm(off,axis=1)[:,None]; P=N[j]-D*rng.random(n)[:,None]*sp.get('along',.12)+off*rng.random(n)[:,None]**.6*sp['spray']; out=P-[c[0],c[1],sp['bole']+(sp['h']-sp['bole'])*.42]; out/=np.maximum(np.linalg.norm(out,axis=1),1e-6)[:,None]
    up=out*.45+np.array([0,0,.75])+rng.normal(0,.42,(n,3)); up/=np.linalg.norm(up,axis=1)[:,None]; d=off*.7+D*.5+np.array([0,0,sp.get('hang',-.25)]); d-=up*(d*up).sum(1)[:,None]; d/=np.maximum(np.linalg.norm(d,axis=1),1e-6)[:,None]; x=np.cross(d,up); W=L*sp.get('wide',.62)
    a=P; b=P+d*(L*.45)[:,None]+x*(W*.5)[:,None]+up*(L*.06)[:,None]; e=P+d*(L*.45)[:,None]-x*(W*.5)[:,None]+up*(L*.06)[:,None]; t=P+d*L[:,None]-up*(L*.10)[:,None]; V=np.stack([a,b,t,e],1).reshape(-1,3); nn=out*.62+up*.5; nn/=np.linalg.norm(nn,axis=1)[:,None]; NN=np.repeat(nn,4,0); NN[1::4]+=x*.25; NN[3::4]-=x*.25; NN/=np.linalg.norm(NN,axis=1)[:,None]
    rad=np.hypot(P[:,0],P[:,1])/sp['r']; dep=np.clip(np.linalg.norm((P-[0,0,(sp['h']+sp['bole'])/2])/[sp['r'],sp['r'],(sp['h']-sp['bole'])/2],axis=1),0,1.15)/1.15; tone=rng.random(n); C=np.repeat(np.c_[tone,dep,np.clip((P[:,2]-sp['bole'])/(sp['h']-sp['bole']),0,1),np.ones(n)],4,0); i=np.arange(n)*4; m.add('leaves','detail',V,NN,np.tile([[.5,0],[1,.45],[.5,1],[0,.45]],(n,1)),C,np.r_[np.c_[i,i+1,i+2],np.c_[i,i+2,i+3]])
def needles(m,N,par,r,kids,sp,rng):
    """conifer boughs: side twigs both ways with flat brushes of needles"""
    b=np.flatnonzero((r<sp.get('leafy',.03))&(par>=0)); b=b[np.hypot(N[b,0],N[b,1])>.10]; T=[];n=sp['leaves']; j=rng.choice(b,n); D=N[j]-N[par[j]]; D/=np.maximum(np.linalg.norm(D,axis=1),1e-6)[:,None]; sd=np.cross(D,[0,0,1.]); sd/=np.maximum(np.linalg.norm(sd,axis=1),1e-6)[:,None]; g=rng.choice([-1.,1.],n); rad=np.hypot(N[j,0],N[j,1]); fr=np.clip(1.15-rad/np.maximum(sp['r']*envelope('cone',1)(np.clip((N[j,2]-sp['bole'])/(sp['h']-sp['bole']),0,1)),.2),.25,1)
    l=sp['spray']*rng.uniform(.5,1.15,n)*(.6+.5*fr); d=D*.75+sd*(g*rng.uniform(.15,.8,n))[:,None]+np.array([0,0,-.16])+rng.normal(0,.16,(n,3)); d/=np.linalg.norm(d,axis=1)[:,None]; P=N[j]-D*rng.random(n)[:,None]*.16; up=np.cross(np.cross(d,[0,0,1.]),d); up/=np.maximum(np.linalg.norm(up,axis=1),1e-6)[:,None]; tw=rng.normal(0,.8,n); x=np.cross(d,up); x2=x*np.cos(tw)[:,None]+up*np.sin(tw)[:,None]; w=sp['leaf']*rng.uniform(.7,1.3,n)
    V=np.stack([P-x2*(w*.35)[:,None],P+x2*(w*.35)[:,None],P+d*(l*.6)[:,None]+x2*(w*.5)[:,None],P+d*l[:,None],P+d*(l*.6)[:,None]-x2*(w*.5)[:,None]],1).reshape(-1,3); out=N[j]*[1,1,0]; out/=np.maximum(np.linalg.norm(out,axis=1),1e-6)[:,None]; nn=out*.55+up*.6+rng.normal(0,.12,(n,3)); nn/=np.linalg.norm(nn,axis=1)[:,None]; dep=np.clip(rad/np.maximum(sp['r']*envelope('cone',1)(np.clip((N[j,2]-sp['bole'])/(sp['h']-sp['bole']),0,1)),.2),0,1)
    C=np.repeat(np.c_[rng.random(n),dep,np.clip(P[:,2]/sp['h'],0,1),np.ones(n)],5,0); C[2::5,2]=1.; i=np.arange(n)*5; m.add('leaves','detail',V,np.repeat(nn,5,0),np.tile([[.3,0],[.7,0],[1,.6],[.5,1],[0,.6]],(n,1)),C,np.r_[np.c_[i,i+1,i+2],np.c_[i,i+2,i+4],np.c_[i+4,i+2,i+3]])
SPECIES=dict(
 pear_a=dict(shape='oval',h=9.,bole=1.7,r=2.9,trunk=.13,leaf=.105,wide=.72,leaves=52000,spray=.22,bark=(.36,.33,.30),up=.55,points=2200),
 pear_b=dict(shape='oval',h=10.5,bole=1.9,r=3.6,trunk=.16,leaf=.11,wide=.72,leaves=64000,spray=.24,bark=(.35,.32,.29),up=.5,points=2400),
 maple_a=dict(shape='round',h=9.5,bole=2.2,r=3.9,trunk=.15,leaf=.125,wide=.95,leaves=52000,spray=.24,bark=(.42,.39,.36),up=.1,points=2200),
 maple_b=dict(shape='round',h=13.,bole=2.6,r=5.4,trunk=.22,leaf=.12,wide=.95,leaves=70000,spray=.27,bark=(.40,.37,.34),points=3000,lump=.32),
 oak_a=dict(shape='oval',h=12.,bole=2.,r=4.2,trunk=.19,leaf=.13,wide=.75,leaves=64000,spray=.25,bark=(.33,.30,.27),up=.04,points=2600,lump=.3),
 locust=dict(shape='vase',h=11.,bole=2.5,r=4.8,trunk=.16,leaf=.11,wide=.5,leaves=76000,spray=.38,bark=(.34,.30,.26),points=2200,hang=-.5),
 tall_a=dict(shape='tall',h=18.,bole=5.5,r=4.2,trunk=.25,leaf=.135,wide=.9,leaves=62000,spray=.32,bark=(.46,.43,.38),points=2600,lump=.36),
 tall_b=dict(shape='tall',h=21.,bole=6.5,r=5.2,trunk=.31,leaf=.14,wide=.85,leaves=78000,spray=.36,bark=(.40,.37,.33),points=3000,lump=.4),
 crab=dict(shape='round',h=4.6,bole=1.1,r=2.3,trunk=.07,leaf=.065,wide=.6,leaves=24000,spray=.15,bark=(.35,.29,.26),points=1300,tip=.004,leafy=.008),
 spruce_a=dict(conifer=1,shape='cone',h=9.,bole=.25,r=2.5,trunk=.13,leaf=.05,leaves=62000,spray=.17,bark=(.33,.27,.23),gap=.34),
 spruce_b=dict(conifer=1,shape='cone',h=12.,bole=.5,r=3.0,trunk=.17,leaf=.055,leaves=80000,spray=.19,bark=(.33,.27,.23),gap=.42),
 pine=dict(conifer=1,shape='cone',h=11.,bole=1.4,r=3.4,trunk=.18,leaf=.075,leaves=56000,spray=.26,bark=(.36,.30,.26),gap=.62))
def shrub(rng,h,r,leaf,n,flat=0.,box=False):
    """a shrub as a shell of leaves around short stems"""
    m=Mesh(); d=rng.normal(size=(n,3)); d/=np.linalg.norm(d,axis=1)[:,None]; d[:,2]=np.abs(d[:,2]); lob=rng.normal(size=(9,3)); lob[:,2]=np.abs(lob[:,2]); lob/=np.linalg.norm(lob,axis=1)[:,None]; w=1+(.06 if box else .20)*(np.max(np.maximum(d@lob.T-.8,0)/.2,axis=1)-.4); q=(1-.45*rng.random(n)**2.2)*w
    P=d*q[:,None]*[r,r,h]; P[:,2]=np.maximum(P[:,2],.02+.12*h*rng.random(n)); L=leaf*rng.uniform(.7,1.3,n); up=d*.8+np.array([0,0,.4])+rng.normal(0,.35,(n,3)); up/=np.linalg.norm(up,axis=1)[:,None]; t=rng.normal(size=(n,3)); t-=up*(t*up).sum(1)[:,None]; t/=np.linalg.norm(t,axis=1)[:,None]; x=np.cross(t,up); W=L*.55
    V=np.stack([P,P+t*(L*.45)[:,None]+x*(W*.5)[:,None],P+t*L[:,None],P+t*(L*.45)[:,None]-x*(W*.5)[:,None]],1).reshape(-1,3); nn=d*.7+up*.4; nn/=np.linalg.norm(nn,axis=1)[:,None]; C=np.repeat(np.c_[rng.random(n),np.clip(q,0,1),np.clip(P[:,2]/h,0,1),np.ones(n)],4,0); i=np.arange(n)*4; m.add('leaves','detail',V,np.repeat(nn,4,0),np.tile([[.5,0],[1,.45],[.5,1],[0,.45]],(n,1)),C,np.r_[np.c_[i,i+1,i+2],np.c_[i,i+2,i+3]])
    for _ in range(7): a=rng.uniform(0,6.3); m.tube('bark','detail',[0,0,0],[np.cos(a)*r*.55,np.sin(a)*r*.55,h*.7],.012,[.3,.25,.2,1],5,False,.004)
    return m.done()
SHRUBS=dict(box=dict(h=.75,r=.52,leaf=.035,n=9000,box=True),yew=dict(h=1.15,r=.8,leaf=.055,n=9000),bush=dict(h=1.35,r=.95,leaf=.075,n=8000),low=dict(h=.45,r=.55,leaf=.05,n=4500))
def make(name,seed=0):
    rng=np.random.default_rng(seed+sum(map(ord,name)))
    if name in SHRUBS: return shrub(rng,**SHRUBS[name])
    sp=SPECIES[name]; N,par=(whorls if sp.get('conifer') else grow)(rng,sp); r,k=thick(N,par,sp); m=Mesh(); limbs(m,N,par,r,k,sp,rng); (needles if sp.get('conifer') else leaves)(m,N,par,r,k,sp,rng); return m.done()
