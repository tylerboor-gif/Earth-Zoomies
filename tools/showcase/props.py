# Things that stand in many copies: fences, mailboxes, street lamps, air conditioners, bins. Metres, z up, standing on the origin
import numpy as np
from mesh import Mesh
X,Y,Z=np.eye(3)
def bx(m,slot,x0,y0,z0,x1,y1,z1,c,part='detail'): m.box(slot,part,[x0,y0,z0],[x1-x0,0,0],[0,y1-y0,0],[0,0,z1-z0],c)
def privacy(seed=0,L=2.44,h=1.83,col=(.62,.52,.40)):
    r=np.random.default_rng(seed); m=Mesh(); c=np.array(col); n=17; w=L/n
    for i in range(n):
        x=-L/2+i*w+.004; t=np.r_[np.clip(c*r.uniform(.78,1.16)*[1,r.uniform(.96,1.03),r.uniform(.92,1.05)],0,1),r.random()]; H=h+r.normal(0,.006); y=-.010+r.normal(0,.0015); a,b,d=x,x+w-.008,.022; e=.028
        P=np.array([[a,y,.04],[b,y,.04],[b,y,H-e],[b-e,y,H],[a+e,y,H],[a,y,H-e]]); T=[[0,1,2],[0,2,5],[5,2,3],[5,3,4]]; uv=np.c_[P[:,0]+i*.31,P[:,2]]; m.add('wood','detail',P,[0,-1,0],uv,t,T); Q=P+[0,d,0]; m.add('wood','detail',Q,[0,1,0],uv,t,np.array(T)[:,::-1])
        for p,q in ((0,5),(5,4),(4,3),(3,2),(2,1)): m.quad('wood','detail',[P[q],P[p],Q[p],Q[q]][::-1],t)
    for z in (.25,.92,1.58): bx(m,'wood',-L/2,.012,z,L/2,.052,z+.09,np.r_[c*.85,.4])
    bx(m,'wood',-L/2-.045,.012,-.3,-L/2+.045,.10,h-.06,np.r_[c*.9,.7]); return m.done()
def rails(L=2.44,col=(.085,.08,.075)):
    m=Mesh(); c=np.r_[col,.5]
    for z in (.18,.48,.78,1.08): bx(m,'wood',-L/2,-.02,z,L/2,.008,z+.145,c)
    bx(m,'wood',-L/2-.05,.008,-.3,-L/2+.05,.10,1.34,c); return m.done()
def pickets(L=2.44,h=1.37,col=(.03,.03,.032)):
    m=Mesh(); c=np.r_[col,1.]
    for z in (.10,h-.32,h-.12): bx(m,'metal',-L/2,-.013,z,L/2,.013,z+.03,c)
    for i in range(19): x=-L/2+(i+.5)*L/19; bx(m,'metal',x-.008,-.008,.05,x+.008,.008,h,c)
    bx(m,'metal',-L/2-.03,-.03,-.3,-L/2+.03,.03,h+.05,c); bx(m,'metal',-L/2-.036,-.036,h+.05,-L/2+.036,.036,h+.065,c); return m.done()
def mailbox():
    m=Mesh(); k=[.045,.045,.05,1.]; bx(m,'wood',-.05,-.05,-.3,.05,.05,1.02,[.10,.095,.09,.5]); bx(m,'wood',-.05,-.32,.92,.05,.22,1.0,[.10,.095,.09,.5]); w=.085; n=10; a=np.linspace(0,np.pi,n+1); pr=[(w,1.0),(w,1.12)]+[(w*np.cos(t),1.12+w*np.sin(t)) for t in a[1:-1]]+[(-w,1.12),(-w,1.0)]; y0,y1=-.36,.14
    for (x,z),(u,v) in zip(pr,pr[1:]+pr[:1]): m.quad('metal','detail',[[x,y0,z],[x,y1,z],[u,y1,v],[u,y0,v]],k)
    c=[0,1.1]
    for y,s in ((y0,-1),(y1,1)):
        P=np.array([[0,y,1.09]]+[[x,y,z] for x,z in pr]); K=len(pr); T=[[0,i+1,(i+1)%K+1] for i in range(K)]; m.add('metal','detail',P,[0,s,0],P[:,[0,2]],k,np.array(T) if s<0 else np.array(T)[:,::-1])
    bx(m,'paint',.087,-.12,1.10,.094,-.10,1.26,[.6,.06,.05,1]); bx(m,'paint',.087,-.12,1.21,.094,-.03,1.26,[.6,.06,.05,1]); return m.done()
def lamp():
    m=Mesh(); k=[.055,.055,.055,1.]; m.tube('metal','detail',[0,0,0],[0,0,.25],.16,k,12,True,.11); m.tube('metal','detail',[0,0,.25],[0,0,7.4],.075,k,12,True,.05); p=np.array([0,0,7.2]); 
    for i in range(8): q=np.array([0,-1.6*np.sin(np.pi/2*(i+1)/8),7.2+.55*(1-np.cos(np.pi/2*(i+1)/8))*1.]) if False else np.array([0,-.2*(i+1),7.2+.42*np.sin(np.pi/2*(i+1)/8)]); m.tube('metal','detail',p,q,.03,k,8,False); p=q
    bx(m,'metal',-.13,-2.2,7.56,.13,-1.5,7.68,k); bx(m,'frost',-.09,-2.1,7.545,.09,-1.65,7.56,[.95,.92,.8,1.]); return m.done()
def cooler():
    m=Mesh(); c=[.62,.61,.57,1.]; s=.38; bx(m,'concrete',-.5,-.5,-.05,.5,.5,.05,[.8,.8,.77,1.])
    for i in range(24):
        z=.12+i*.028
        for a,b in (((-s,-s),(s,-s)),((s,-s),(s,s)),((s,s),(-s,s)),((-s,s),(-s,-s))): d=np.array(b)-a; n=np.array([d[1],-d[0]])/np.linalg.norm(d); a=np.array(a);b=np.array(b); m.quad('metal','detail',[np.r_[a+n*.012,z],np.r_[b+n*.012,z],np.r_[b,z+.026],np.r_[a,z+.026]],c)
    bx(m,'metal',-s,-s,.05,s,s,.12,c); bx(m,'metal',-s-.01,-s-.01,.79,s+.01,s+.01,.86,c); m.tube('metal','detail',[0,0,.86],[0,0,.875],.30,[.07,.07,.07,1.],20); 
    for i in range(6): m.tube('metal','detail',[.29*np.cos(i*np.pi/3),.29*np.sin(i*np.pi/3),.88],[-.29*np.cos(i*np.pi/3),-.29*np.sin(i*np.pi/3),.885],.006,[.3,.3,.3,1],4,False)
    return m.done()
def vent():
    m=Mesh(); bx(m,'metal',-.16,-.16,-.05,.16,.16,.10,[.14,.14,.14,1]); bx(m,'metal',-.21,-.21,.10,.21,.21,.13,[.14,.14,.14,1]); return m.done()
def pipe(): m=Mesh(); m.tube('metal','detail',[0,0,-.1],[0,0,.38],.045,[.75,.75,.73,1],10); return m.done()
def trampoline():
    m=Mesh(); k=[.05,.05,.055,1]; a=np.linspace(0,2*np.pi,33); R=2.1
    for i in range(32): m.tube('metal','detail',[R*np.cos(a[i]),R*np.sin(a[i]),.85],[R*np.cos(a[i+1]),R*np.sin(a[i+1]),.85],.09,[.10,.22,.42,1],6,False)
    P=np.r_[[[0,0,.83]],np.c_[R*np.cos(a),R*np.sin(a),0*a+.85]]; i=np.arange(32); m.add('paint','detail',P,[0,0,1],P[:,:2],k,np.c_[0*i,i+1,i+2]); 
    for j in range(8): c,s=np.cos(j*np.pi/4),np.sin(j*np.pi/4); m.tube('metal','detail',[R*c,R*s,-.05],[R*c,R*s,.85],.03,[.6,.6,.6,1],6,False); m.tube('metal','detail',[(R+.05)*c,(R+.05)*s,.85],[(R+.05)*c,(R+.05)*s,2.65],.025,k,6)
    return m.done()
def mulch():
    """the ring of bark chips around a planted tree"""
    r=np.random.default_rng(4); m=Mesh(); R=.78; k=26; f=lambda q:.075*np.clip(1-q**3,0,1)-.02*np.exp(-(q/.22)**2)-.03*(q>=1); V=[];C=[]
    for q in (.0,.3,.55,.78,.93,1.):
        t=np.arange(k)/k*2*np.pi; w=q*(1+.05*np.sin(3*t+1)+.03*np.sin(7*t)); V+=list(np.c_[R*w*np.cos(t),R*w*np.sin(t),np.full(k,f(q))]); C+=[[.17,.115,.08,.3]]*k
    T=[[a*k+i,(a+1)*k+i,(a+1)*k+(i+1)%k] for a in range(5) for i in range(k)]+[[a*k+i,(a+1)*k+(i+1)%k,a*k+(i+1)%k] for a in range(1,5) for i in range(k)]; V=np.array(V); m.add('wood','detail',V,[0,0,1],V[:,:2]*3,np.array(C),np.array(T))
    n=1500; q=np.sqrt(r.random(n))*1.04; t=r.random(n)*2*np.pi; P=np.c_[R*q*np.cos(t),R*q*np.sin(t),f(np.minimum(q,.99))+.008+r.random(n)*.012]; a=r.random(n)*2*np.pi; l=r.uniform(.02,.055,n)[:,None]; b=r.uniform(.006,.014,n)[:,None]; d=np.c_[np.cos(a),np.sin(a),r.normal(0,.28,n)]; s=np.c_[-np.sin(a),np.cos(a),r.normal(0,.35,n)]
    V=np.stack([P-d*l-s*b,P+d*l-s*b,P+d*l*.85+s*b,P-d*l*.9+s*b],1).reshape(-1,3); N=np.cross(d,s); N/=np.linalg.norm(N,axis=1)[:,None]; c=np.array([.27,.175,.115])*r.uniform(.5,1.45,n)[:,None]*np.c_[np.ones(n),r.uniform(.9,1.08,n),r.uniform(.85,1.1,n)]; i=np.arange(n)*4
    m.add('wood','detail',V,np.repeat(N,4,0),V[:,:2]*3,np.repeat(np.c_[np.clip(c,0,1),r.random(n)],4,0),np.r_[np.c_[i,i+1,i+2],np.c_[i,i+2,i+3]]); return m.done()
ALL=dict(Mulch=(mulch,('nanite',)),FencePrivacy=(privacy,('nanite','solid')),FenceGrey=(lambda:privacy(3,col=(.53,.495,.445)),('nanite','solid')),FenceRails=(rails,('nanite','solid')),FencePickets=(pickets,('nanite','solid')),Mailbox=(mailbox,('nanite','solid')),StreetLamp=(lamp,('nanite','solid')),Cooler=(cooler,('nanite','solid')),RoofVent=(vent,('nanite','nofield')),RoofPipe=(pipe,('nanite','nofield')),Trampoline=(trampoline,('nanite','solid')))
