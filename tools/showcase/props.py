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
    """An air conditioner: slats with the dark coil behind them, corner posts, the fan under its grille, the pipe into the wall"""
    m=Mesh(); c=[.40,.39,.345,1.]; k=[.035,.035,.035,1.]; s=.37; bx(m,'concrete',-.5,-.5,-.05,.5,.5,.05,[.62,.61,.58,1.]); bx(m,'metal',-s+.03,-s+.03,.10,s-.03,s-.03,.80,k)
    for i in range(17):
        z=.145+i*.038
        for a,b in (((-s,-s),(s,-s)),((s,-s),(s,s)),((s,s),(-s,s)),((-s,s),(-s,-s))): d=np.array(b)-a; n=np.array([d[1],-d[0]])/np.linalg.norm(d); a=np.array(a);b=np.array(b); m.quad('metal','detail',[np.r_[a+n*.010,z],np.r_[b+n*.010,z],np.r_[b-n*.010,z+.022],np.r_[a-n*.010,z+.022]],c)
    for x in (-1,1):
        for y in (-1,1): bx(m,'metal',x*(s-.01)-.025,y*(s-.01)-.025,.05,x*(s-.01)+.025,y*(s-.01)+.025,.80,c)
    bx(m,'metal',-s-.015,-s-.015,.05,s+.015,s+.015,.13,c); bx(m,'metal',-s-.02,-s-.02,.79,s+.02,s+.02,.85,c); bx(m,'metal',.02,-s-.018,.50,.24,-s-.008,.72,[.30,.29,.26,1.])
    m.tube('metal','detail',[0,0,.845],[0,0,.856],.315,k,24)
    for R in (.10,.17,.24,.31):
        a=np.linspace(0,2*np.pi,25)
        for u,v in zip(a,a[1:]): m.tube('metal','detail',[R*np.cos(u),R*np.sin(u),.868],[R*np.cos(v),R*np.sin(v),.868],.005,c,4,False)
    for i in range(4): m.tube('metal','detail',[.32*np.cos(i*np.pi/4),.32*np.sin(i*np.pi/4),.862],[-.32*np.cos(i*np.pi/4),-.32*np.sin(i*np.pi/4),.862],.006,c,4,False)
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
def bale():
    """hay, rolled: a metre and a half high"""
    r=np.random.default_rng(4); m=Mesh(); R,W=.74,.62; n=40; a=np.linspace(0,2*np.pi,n+1); P=np.c_[np.cos(a)*R,np.sin(a)*R+R-.05]; c=lambda t,h=.5:[t,1.,h,.02]
    for i in range(n): m.quad('grass','detail',[[P[i,0],-W,P[i,1]],[P[i+1,0],-W,P[i+1,1]],[P[i+1,0],W,P[i+1,1]],[P[i,0],W,P[i,1]]][::-1],c(r.uniform(.42,.6)))
    for s in (-1,1):
        for k in range(9):      # the roll shows as rings at both ends
            r0,r1=R*k/9,R*(k+1)/9
            for i in range(n): q=[[np.cos(a[i])*r0,s*(W-.012*(k%2)),np.sin(a[i])*r0+R-.05],[np.cos(a[i])*r1,s*(W-.012*(k%2)),np.sin(a[i])*r1+R-.05],[np.cos(a[i+1])*r1,s*(W-.012*(k%2)),np.sin(a[i+1])*r1+R-.05],[np.cos(a[i+1])*r0,s*(W-.012*(k%2)),np.sin(a[i+1])*r0+R-.05]]; m.quad('grass','detail',q if s<0 else q[::-1],c(.36+.2*(k%2)+r.uniform(-.04,.04)))
    for _ in range(5200):       # loose straws along the roll
        t=r.uniform(0,2*np.pi); y=r.uniform(-W,W); l=r.uniform(.06,.22); o=np.array([np.cos(t),0,np.sin(t)]); d=np.array([-np.sin(t),r.normal(0,.35),np.cos(t)]); d/=np.linalg.norm(d); e=np.cross(o,d)*r.uniform(.003,.006); p=o*(R+.004)+[0,y,R-.05]; q=p+d*l+o*r.uniform(0,.035); V=np.array([p-e,p+e,q]); m.add('grass','detail',V,o,V[:,:2],c(r.uniform(.45,1.)),[[0,1,2]])
    return m.done()
def semi():
    """an American truck with its trailer, x to the nose, y left. The cab wears the paint that each copy brings"""
    m=Mesh(); W=np.array([.93,.93,.92,1.]); D=[.06,.06,.065,1.]; K=[.16,.16,.17,1.]; CH=[.78,.78,.80,1.]; P0=[1.,1.,1.,1.]
    def skin(slot,S,c,end=(True,True)):
        """a hull through cross sections: x, half width, bottom, top, how far the upper corners are cut"""
        R=[np.array([[x,-w,z0],[x,-w,z1-k],[x,-w+k,z1],[x,w-k,z1],[x,w,z1-k],[x,w,z0]]) for x,w,z0,z1,k in S]
        for A,B in zip(R,R[1:]):
            for i in range(5): m.quad(slot,'detail',[A[i],A[i+1],B[i+1],B[i]],c)
        for r,on,turn in ((R[0],end[0],False),(R[-1],end[1],True)):
            if on: f=[r[0],r[5],r[4],r[3],r[2],r[1]]; f=f[::-1] if turn else f; V=np.array(f); m.add(slot,'detail',V,[1. if turn else -1.,0,0],V[:,1:],c,[[0,i,i+1] for i in range(1,5)])
    def wheel(x,y,out,wide=.28):
        a=np.array([x,y-wide/2,.51]); b=np.array([x,y+wide/2,.51]); m.tube('metal','detail',a,b,.51,D,20); m.tube('metal','detail',b,a,.51,D,20); s=1 if out>0 else -1; e=np.array([x,y+s*(wide/2+.004),.51]); m.tube('metal','detail',e-[0,s*.02,0],e+[0,s*.012,0],.30,CH,16); m.tube('metal','detail',e,e+[0,s*.10,0],.11,CH,10)
    # the box: 16.2 m, rails along its edges, two doors, low skirts
    x0,x1=-10.9,5.3; bx(m,'paint',x0,-1.28,1.18,x1,1.28,4.08,W)
    for y in (-1.285,1.285):
        bx(m,'metal',x0,y-.012,1.10,x1,y+.012,1.26,CH); bx(m,'metal',x0,y-.012,4.0,x1,y+.012,4.10,CH)
        for x in np.arange(x0+.6,x1,.61): bx(m,'paint',x-.02,y-.008,1.27,x+.02,y+.008,4.0,W*[.9,.9,.9,1])
        bx(m,'paint',-5.6,y*.97-.01,.42,3.2,y*.97+.01,1.12,W)
        for x in np.arange(x0+.5,x1,2.6): bx(m,'paint',x,y-.016,1.14,x+.55,y+.016,1.19,[.75,.08,.06,1])
    for y in (-1.,-.45,.45,1.): bx(m,'metal',x0-.05,y-.02,1.25,x0-.01,y+.02,4.0,CH)
    bx(m,'metal',x0-.02,-.012,1.2,x0-.008,.012,4.05,D); bx(m,'metal',x0,-1.2,.50,x0+.1,1.2,.62,W)
    for y in (-1.08,1.08): bx(m,'paint',x0-.03,y-.14,1.02,x0-.005,y+.14,1.12,[.7,.04,.03,1])
    bx(m,'metal',x0,-.55,.85,x1+.2,.55,1.12,K); bx(m,'metal',2.6,-.9,.28,2.75,-.75,1.1,K); bx(m,'metal',2.6,.75,.28,2.75,.9,1.1,K)
    # the tractor
    bx(m,'metal',3.2,-.48,.72,10.0,.48,.98,K); skin('carpaint',[(5.75,1.22,.95,3.72,.16),(7.05,1.22,.95,3.80,.16),(7.55,1.20,.95,3.35,.16),(8.15,1.16,.95,2.35,.10)],P0); skin('carpaint',[(8.15,1.02,.95,2.12,.20),(9.3,.95,.95,1.96,.24),(10.05,.80,.95,1.78,.26)],P0)
    g=.012; A=np.array([[7.60,-1.02,3.22],[7.60,1.02,3.22],[8.16,1.02,2.38],[8.16,-1.02,2.38]])+[g,0,g]; m.quad('carglass','glass',[A[0],A[3],A[2],A[1]],[0,0,0,1.])
    for s in (-1,1):
        y=s*(1.2+.016); q=[[6.95,y,2.2],[7.95,y*.975,2.2],[7.55,y*.99,3.05],[6.95,y,3.1]]; m.quad('carglass','glass',q if s<0 else q[::-1],[0,0,0,1.]); bx(m,'metal',7.9,s*1.42-.09,2.1,8.02,s*1.42+.09,2.85,D); bx(m,'metal',7.93,min(s*1.15,s*1.4),2.45,7.97,max(s*1.15,s*1.4),2.5,D)
        m.tube('metal','detail',[5.62,s*1.05,1.],[5.62,s*1.05,3.95],.075,CH,10); m.tube('metal','detail',[5.0,s*.95,.72],[7.6,s*.95,.72],.31,CH,16); m.tube('metal','detail',[7.6,s*.95,.72],[5.0,s*.95,.72],.31,CH,16)
        skin('carpaint',[(8.35,.0,.9,.95,.0),(8.36,.20,.72,1.18,.08),(9.0,.22,1.05,1.32,.10),(9.75,.20,.72,1.16,.08)],P0) if False else None
        bx(m,'carpaint',8.35,min(s*.84,s*1.22),1.04,9.72,max(s*.84,s*1.22),1.22,P0); bx(m,'paint',9.80,min(s*.62,s*.98),1.0,9.98,max(s*.62,s*.98),1.24,[.95,.95,.9,1])
        for x in (-9.9,-8.65,3.75,5.05):
            for o in (.84,1.14): wheel(x,s*o,s)
        wheel(9.05,s*1.03,s,.30)
    bx(m,'metal',9.95,-1.2,.42,10.25,1.2,.86,CH); bx(m,'metal',10.03,-.55,.95,10.10,.55,1.68,CH)
    for z in np.arange(1.,1.65,.09): bx(m,'metal',10.09,-.52,z,10.12,.52,z+.03,D)
    for y in (-.7,-.35,0,.35,.7): bx(m,'paint',7.2,y-.05,3.80,7.3,y+.05,3.86,[.9,.45,.05,1])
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
ALL=dict(Mulch=(mulch,('nanite',)),HayBale=(bale,('nanite','solid')),Car_semi=(semi,('nanite','solid')),FencePrivacy=(privacy,('nanite','solid')),FenceGrey=(lambda:privacy(3,col=(.53,.495,.445)),('nanite','solid')),FenceRails=(rails,('nanite','solid')),FencePickets=(pickets,('nanite','solid')),Mailbox=(mailbox,('nanite','solid')),StreetLamp=(lamp,('nanite','solid')),Cooler=(cooler,('nanite','solid')),RoofVent=(vent,('nanite','nofield')),RoofPipe=(pipe,('nanite','nofield')),Trampoline=(trampoline,('nanite','solid')))
