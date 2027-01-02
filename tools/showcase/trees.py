# Trees that grow: branches reach for points in a crown of the species' shape, get thick by what they carry, and end in real leaves
import numpy as np
from scipy.spatial import cKDTree
from mesh import Mesh
def envelope(kind,h):
    """radius of the crown at height share t (0 at the crown's foot, 1 at the top)"""
    return dict(oval=lambda t:np.sin(np.pi*np.clip(t*.93+.07,0,1)**.75)**.8, round=lambda t:np.sqrt(np.clip(1-(2*t-.86)**2/1.32,0,1)), cone=lambda t:np.clip(1.04-t,0,1)**.85*np.clip(t*9+.55,0,1), vase=lambda t:np.clip(.35+t*1.25,0,1)*np.sqrt(np.clip(1-np.clip((t-.62)/.38,0,1)**2,0,1)), tall=lambda t:np.sqrt(np.clip(1-(2*t-1.02)**2/1.06,0,1)))[kind]
def crown_points(rng,sp,n):
    """where leaves want to be: in clumps, one at the end of every large bough, with sky between them, and never the same on all sides"""
    H=sp['h'];z0=sp['bole'];R=sp['r']; f=envelope(sp['shape'],H); a1,a2=rng.uniform(0,6.283,2); lean=sp.get('uneven',.16)
    side=lambda a,t:1+lean*np.cos(a-a1+t*1.8)+lean*.6*np.cos(2*a-a2-t)
    def some(m,inner=.5):
        t=rng.random(m*4); a=rng.uniform(0,6.283,m*4); r=f(t)*R*side(a,t); k=rng.random(len(t))<(r/(R*1.3))**2; t,a,r=t[k][:m],a[k][:m],r[k][:m]; q=r*rng.random(len(r))**inner; return np.c_[np.cos(a)*q,np.sin(a)*q,z0+t*(H-z0)],q/np.maximum(r,1e-6)
    K=int(sp.get('clumps',18)*2); C,_=some(4000,.33); got=[int(rng.integers(len(C)))]; d=np.linalg.norm((C-C[got[0]])*[1,1,1.25],axis=1)
    while len(got)<K: i=int(np.argmax(d*rng.uniform(.75,1,len(d)))); got.append(i); d=np.minimum(d,np.linalg.norm((C-C[i])*[1,1,1.25],axis=1))
    C=C[got]; size=sp.get('clump',.86)*np.sort(np.linalg.norm((C[:,None]-C[None])*[1,1,1.25],axis=2),axis=1)[:,1]*rng.uniform(.72,1.25,K)
    # a clump is rounder above than below: twigs turn up to the light
    m=max(int(n*1.25/K),30); g=rng.normal(size=(K,m,3)); g/=np.linalg.norm(g,axis=2)[:,:,None]; g[...,2]=np.where(g[...,2]<-.35,-g[...,2],g[...,2]); P=(C[:,None]+g*(size[:,None]*rng.random((K,m))**.42)[...,None]*[1.12,1.12,.74]).reshape(-1,3)
    core,_=some(int(n*.22),.42); P=np.r_[P,core]; P=P[(P[:,2]>z0*.96)&(P[:,2]<H*1.02)]; return P[rng.permutation(len(P))[:n]]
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
# outlines as (along the rib, across), from the stalk around the tip and back; the fold runs from the stalk to the tip
EDGE=dict(oval=[(0,0),(.26,.40),(.62,.42),(1,0),(.62,-.42),(.26,-.40)],maple=[(0,0),(.34,.52),(.50,.30),(1,0),(.50,-.30),(.34,-.52)])
def fans(n,K):
    i=(np.arange(n)*K)[:,None]; h=K//2; return np.concatenate([i+np.array([[0,k,k+1]]) for k in range(1,K-1)])
def leaves(m,N,par,r,kids,sp,rng):
    """sprays of leaves near the ends of the twigs, turned to the light; each leaf is two or four folded triangles"""
    tips=np.flatnonzero(r<sp.get('leafy',.011)); n=sp['leaves']; j=rng.choice(tips,n); D=N[j]-N[np.maximum(par[j],0)]; D/=np.maximum(np.linalg.norm(D,axis=1),1e-6)[:,None]; c=N.mean(0); s=sp['leaf']; L=s*rng.uniform(.7,1.25,n)
    off=rng.normal(size=(n,3)); off/=np.linalg.norm(off,axis=1)[:,None]; P=N[j]-D*rng.random(n)[:,None]*sp.get('along',.12)+off*rng.random(n)[:,None]**.6*sp['spray']; out=P-[c[0],c[1],sp['bole']+(sp['h']-sp['bole'])*.42]; out/=np.maximum(np.linalg.norm(out,axis=1),1e-6)[:,None]
    up=out*.45+np.array([0,0,.75])+rng.normal(0,.42,(n,3)); up/=np.linalg.norm(up,axis=1)[:,None]; d=off*.7+D*.5+np.array([0,0,sp.get('hang',-.25)]); d-=up*(d*up).sum(1)[:,None]; d/=np.maximum(np.linalg.norm(d,axis=1),1e-6)[:,None]; x=np.cross(d,up); W=L*sp.get('wide',.62)
    e=EDGE['maple' if sp.get('wide',.62)>=.85 else 'oval']; V=np.stack([P+d*(L*u)[:,None]+x*(W*v)[:,None]+up*(L*(.13*abs(v)-.10*u*u))[:,None] for u,v in e],1).reshape(-1,3); K=len(e); nn=out*.62+up*.5; nn/=np.linalg.norm(nn,axis=1)[:,None]; NN=np.repeat(nn,K,0)
    for i,(u,v) in enumerate(e): NN[i::K]+=x*(.5*v)
    NN/=np.linalg.norm(NN,axis=1)[:,None]
    rad=np.hypot(P[:,0],P[:,1])/sp['r']; dep=np.clip(np.linalg.norm((P-[0,0,(sp['h']+sp['bole'])/2])/[sp['r'],sp['r'],(sp['h']-sp['bole'])/2],axis=1),0,1.15)/1.15; tone=rng.random(n); C=np.repeat(np.c_[tone,dep,np.clip((P[:,2]-sp['bole'])/(sp['h']-sp['bole']),0,1),np.ones(n)],K,0); m.add('leaves','detail',V,NN,np.tile([[.5+v,u] for u,v in e],(n,1)),C,fans(n,K))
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
 maple_c=dict(shape='oval',h=11.5,bole=2.,r=4.4,trunk=.19,leaf=.125,wide=.95,leaves=62000,spray=.25,bark=(.41,.38,.35),up=.2,points=2600,clumps=22),
 oak_b=dict(shape='round',h=11.,bole=2.1,r=6.2,trunk=.27,leaf=.13,wide=.7,leaves=78000,spray=.27,bark=(.31,.28,.25),up=.0,points=3200,clumps=24,uneven=.2),
 linden=dict(shape='cone',h=10.5,bole=1.6,r=3.5,trunk=.16,leaf=.115,wide=.85,leaves=60000,spray=.23,bark=(.35,.32,.29),up=.22,points=2400,clumps=20,uneven=.10),
 column=dict(shape='oval',h=10.,bole=1.2,r=1.75,trunk=.13,leaf=.10,wide=.7,leaves=40000,spray=.2,bark=(.40,.38,.35),up=.8,points=1900,clumps=16,uneven=.08),
 crimson=dict(shape='round',h=9.,bole=2.,r=3.7,trunk=.15,leaf=.125,wide=.95,leaves=54000,spray=.24,bark=(.34,.31,.29),up=.12,points=2300,clumps=18),
 plum=dict(shape='round',h=4.8,bole=1.1,r=2.2,trunk=.075,leaf=.07,wide=.6,leaves=26000,spray=.15,bark=(.27,.22,.21),points=1400,tip=.004,leafy=.008,clumps=13),
 tall_c=dict(shape='tall',h=19.,bole=4.5,r=3.6,trunk=.26,leaf=.13,wide=.8,leaves=62000,spray=.32,bark=(.38,.35,.31),points=2600,clumps=20,uneven=.24),
 crab=dict(shape='round',h=4.6,bole=1.1,r=2.3,trunk=.07,leaf=.065,wide=.6,leaves=24000,spray=.15,bark=(.35,.29,.26),points=1300,tip=.004,leafy=.008),
 spruce_a=dict(conifer=1,shape='cone',h=9.,bole=.25,r=2.5,trunk=.13,leaf=.05,leaves=62000,spray=.17,bark=(.33,.27,.23),gap=.34),
 spruce_b=dict(conifer=1,shape='cone',h=12.,bole=.5,r=3.0,trunk=.17,leaf=.055,leaves=80000,spray=.19,bark=(.33,.27,.23),gap=.42),
 pine=dict(conifer=1,shape='cone',h=11.,bole=1.4,r=3.4,trunk=.18,leaf=.075,leaves=56000,spray=.26,bark=(.36,.30,.26),gap=.62))
def foliage(m,P,d,x,up,L,W,nn,C,edge='oval'):
    e=EDGE[edge]; n,K=len(P),len(e); m.add('leaves','detail',np.stack([P+d*(L*u)[:,None]+x*(W*v)[:,None]+up*(L*(.13*abs(v)-.10*u*u))[:,None] for u,v in e],1).reshape(-1,3),np.repeat(nn,K,0),np.tile([[.5+v,u] for u,v in e],(n,1)),np.repeat(C,K,0),fans(n,K))
def wild(rng,h,r,leaf,n,stems=12):
    """what grows where nobody cuts: long stems that arch outwards, shoots along them, leaves in loose sprays with gaps between"""
    m=Mesh(); S=[]
    for i in range(stems):
        a=6.283*(i+rng.uniform(-.4,.4))/stems; k=rng.uniform(.62,1.05); o=np.array([np.cos(a),np.sin(a),0]); w=np.array([-o[1],o[0],0])*rng.uniform(-.25,.25); T=np.linspace(0,1,6)[:,None]; reach=r*rng.uniform(.25,.95); p=o*rng.uniform(.05,.35)+(o+w)*reach*T**1.5+np.array([0,0,1.])*h*k*(1.25*T-.25*T**2.4); S.append((p,1.))
        for x,y,q in zip(p[:-1],p[1:],np.linspace(.024,.008,5)): m.tube('bark','detail',x,y,q,[.30,.25,.20,1],5,False,q*.8)
        for _ in range(7):
            t=rng.uniform(.25,.95); j=min(int(t*5),4); f=t*5-j; b=p[j]*(1-f)+p[j+1]*f; g=rng.normal(size=3)*[1,1,.45]+[0,0,.35]; g/=np.linalg.norm(g); l=rng.uniform(.35,.8)*r*.75; S.append((b+g*np.linspace(0,1,4)[:,None]*l-np.array([0,0,.18])*l*np.linspace(0,1,4)[:,None]**2,.45)); m.tube('bark','detail',b,b+g*l*.8,.006,[.30,.25,.20,1],3,False,.003)
    w=np.array([q*np.linalg.norm(np.diff(p,axis=0),axis=1).sum() for p,q in S]); j=rng.choice(len(S),n,p=w/w.sum()); t=rng.random(n)**.75; P=np.empty((n,3)); D=np.empty((n,3))
    for i,(p,q) in enumerate(S):
        k=np.flatnonzero(j==i); a=(.12+.88*t[k])*(len(p)-1); b=np.minimum(a.astype(int),len(p)-2); P[k]=p[b]+(p[b+1]-p[b])*(a-b)[:,None]; D[k]=(p[b+1]-p[b])/np.linalg.norm(p[b+1]-p[b],axis=1)[:,None]
    off=rng.normal(size=(n,3)); off/=np.linalg.norm(off,axis=1)[:,None]; P+=off*(rng.random(n)**.6*.17*r/1.7)[:,None]; ok=P[:,2]>.05; P,D,off=P[ok],D[ok],off[ok]; n=len(P); out=P-[0,0,h*.35]; out/=np.maximum(np.linalg.norm(out,axis=1),1e-6)[:,None]
    up=out*.4+np.array([0,0,.8])+rng.normal(0,.4,(n,3)); up/=np.linalg.norm(up,axis=1)[:,None]; d=off*.7+D*.6+np.array([0,0,-.2]); d-=up*(d*up).sum(1)[:,None]; d/=np.maximum(np.linalg.norm(d,axis=1),1e-6)[:,None]; L=leaf*rng.uniform(.65,1.25,n); nn=out*.6+up*.5; nn/=np.linalg.norm(nn,axis=1)[:,None]
    foliage(m,P,d,np.cross(d,up),up,L,L*.6,nn,np.c_[rng.random(n),np.clip(np.hypot(P[:,0],P[:,1])/r*.6+P[:,2]/h*.45,0,1),np.clip(P[:,2]/h,0,1),np.ones(n)]); return m.done()
def shrub(rng,h,r,leaf,n,box=False):
    """a shrub: several mounds grown into each other, leaves over and in them, shoots that stick out, and a dark heart, so that no wall shines through. box: clipped to a ball"""
    m=Mesh(); K=1 if box else 9; a=2.4*np.arange(K)+rng.uniform(0,6.3); q=np.zeros(K) if box else r*.50*np.sqrt((np.arange(K)+.3)/K); w=rng.uniform(.9,1.1,K)
    C=np.c_[np.cos(a)*q,np.sin(a)*q,h*(.46 if box else .40-.16*(q/r)+rng.uniform(-.03,.05,K))]; A=np.c_[(r if box else r*.52*w),(r if box else r*.52*w),(h*.54 if box else (h-C[:,2])*rng.uniform(.80,1.,K))]
    if not box: C[0,2]=h*.45; A[0,2]=h*.55
    def depth(P):        # 1 on the outside, less further in
        g=np.linalg.norm((P[:,None]-C)/A,axis=2)
        return (((P[:,None]-C)/A)**4).sum(2).min(1)**.25*.55+g.min(1)*.45 if box else g.min(1)
    P=np.zeros((0,3)); D=np.zeros((0,3)); u=A[:,0]*A[:,2]; u=u/u.sum()
    while len(P)<n:
        k=rng.choice(K,n*2,p=u); d=rng.normal(size=(n*2,3)); d/=np.linalg.norm(d,axis=1)[:,None]; t=1.02-.34*rng.random(n*2)**1.7+(.07*np.sin(9*d[:,0]+k)*np.cos(8*d[:,1])+.06*np.sin(17*d[:,1]+2*k)*np.cos(15*d[:,2]+k) if not box else 0); g=d*A[k]*t[:,None]
        if box: g*=(1/np.maximum((np.abs(d)**4).sum(1)**.25,.5)*.90)[:,None]
        x=C[k]+g; ok=(x[:,2]>.015)&((depth(x)>=np.minimum(t,1.)-.06)|box); P=np.r_[P,x[ok]]; D=np.r_[D,d[ok]]
    P,D=P[:n],D[:n]; g=np.clip((depth(P)-.66)/.36,0,1); L=leaf*rng.uniform(.65,1.25,n)*(1.15-.25*g); up=D*.75+np.array([0,0,.45])+rng.normal(0,.38,(n,3)); up/=np.linalg.norm(up,axis=1)[:,None]; t=rng.normal(size=(n,3))+D*.5; t-=up*(t*up).sum(1)[:,None]; t/=np.linalg.norm(t,axis=1)[:,None]; x=np.cross(up,t)
    nn=D*.7+up*.4; nn/=np.linalg.norm(nn,axis=1)[:,None]; foliage(m,P,t,x,up,L,L*(.62 if box else .50),nn,np.c_[rng.random(n),g,np.clip(P[:,2]/h,0,1),np.ones(n)])
    for c,e in zip(C,A):                             # the heart
        i,j=np.meshgrid(np.arange(6),np.arange(11),indexing='ij'); f=i/5*np.pi*.62; o=j/10*2*np.pi; d=np.stack([np.sin(f)*np.cos(o),np.sin(f)*np.sin(o),np.cos(f)],-1).reshape(-1,3); q=np.arange(5)[:,None]*11+np.arange(10); q=q.ravel(); v=c+d*e*(.80 if box else .70); v[:,2]=np.maximum(v[:,2],.01); m.add('bark','detail',v,d,d[:,:2],[.20,.23,.13,1.],np.r_[np.c_[q,q+11,q+12],np.c_[q,q+12,q+1]])
    if box: return m.done()
    S=int(150*min(1,h)); k=rng.choice(K,S,p=u); d=rng.normal(size=(S,3)); d[:,2]=abs(d[:,2])+.25; d/=np.linalg.norm(d,axis=1)[:,None]; o=C[k]+d*A[k]*.93; ok=depth(o)>.86; o,d=o[ok],d[ok]        # this year's shoots
    for p,v in zip(o,d):
        v=v+np.array([0,0,.55])+rng.normal(0,.15,3); v/=np.linalg.norm(v); l=rng.uniform(.10,.24)*min(h,1.2); m.tube('bark','detail',p,p+v*l,.0035,[.32,.30,.18,1],4,False,.0015); c=int(5+l/leaf*1.3); y=np.linspace(.2,1.,c); w=rng.uniform(0,6.3)+np.arange(c)*2.4; e=np.cross(v,[1.,0,0]); e/=np.linalg.norm(e); f=np.cross(v,e); T=(np.cos(w)[:,None]*e+np.sin(w)[:,None]*f)*.85+v*.55; T/=np.linalg.norm(T,axis=1)[:,None]; U=v-T*(T@v)[:,None]; U/=np.linalg.norm(U,axis=1)[:,None]
        foliage(m,p+v*l*y[:,None],T,np.cross(U,T),U,leaf*rng.uniform(.6,1.,c)*(1.1-.4*y),leaf*.45*np.ones(c),U,np.c_[rng.uniform(.4,1,c),np.ones(c),np.full(c,.9),np.ones(c)])
    return m.done()
SHRUBS=dict(box=dict(h=.75,r=.52,leaf=.030,n=13000,box=True),yew=dict(h=1.15,r=.8,leaf=.034,n=24000),bush=dict(h=1.35,r=.95,leaf=.044,n=25000),low=dict(h=.45,r=.55,leaf=.031,n=13000))
WILD=dict(wild_a=dict(h=3.,r=1.7,leaf=.075,n=17000),wild_b=dict(h=2.1,r=1.5,leaf=.06,n=13000,stems=16))
def make(name,seed=0):
    rng=np.random.default_rng(seed+sum(map(ord,name)))
    if name in SHRUBS: return shrub(rng,**SHRUBS[name])
    if name in WILD: return wild(rng,**WILD[name])
    sp=SPECIES[name]
    if not sp.get('conifer'): sp=dict(sp,spray=sp['spray']*1.5,leaf=sp['leaf']*1.12,points=int(sp['points']*1.7))
    N,par=(whorls if sp.get('conifer') else grow)(rng,sp); r,k=thick(N,par,sp); m=Mesh(); limbs(m,N,par,r,k,sp,rng); (needles if sp.get('conifer') else leaves)(m,N,par,r,k,sp,rng); return m.done()
