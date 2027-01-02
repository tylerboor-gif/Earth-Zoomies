# What people leave by their doors: pots with flowers, a mat, a wreath, rocking chairs and a bench on the porch, a bin beside the garage, the flag, a basketball hoop by the drive.
# The same kind of pieces as in kit.py: x to the right, z up, d towards the viewer; 0,0,0 is the middle of the foot. 'trim' and 'paint' take the two colours that a copy brings.
import numpy as np
from mesh import Mesh
from kit import W, IRON, STEEL, p, turned, cap
def bar(m,x0,z0,x1,z1,d0,d1,slot='paint',c=W): m.box(slot,'detail',p(x0,z0,d1),[x1-x0,0,0],[0,d1-d0,0],[0,0,z1-z0],c)
def beam(m,a,b,w,h,slot='paint',c=W,side=(1.,0,0)):
    """a lath from a to b, w wide along `side`, h thick"""
    a,b,s=np.asarray(a,float),np.asarray(b,float),np.asarray(side,float); d=b-a; s=s-d*(s@d)/(d@d); s/=np.linalg.norm(s); u=np.cross(s,d/np.linalg.norm(d)); m.box(slot,'detail',a-s*w/2-u*h/2,*((s*w,d,u*h) if np.cross(s,d)@u>0 else (d,s*w,u*h)),c)
def leaves(m,rng,P,out,leaf,which,tone=(0.,1.)):
    import trees
    n=len(P); up=out*.8+np.array([0,0,.35])+rng.normal(0,.35,(n,3)); up/=np.linalg.norm(up,axis=1)[:,None]; t=rng.normal(size=(n,3)); t-=up*(t*up).sum(1)[:,None]; t/=np.linalg.norm(t,axis=1)[:,None]; x=np.cross(up,t); L=leaf*rng.uniform(.7,1.3,n); nn=out*.7+up*.4; nn/=np.linalg.norm(nn,axis=1)[:,None]
    trees.foliage(m,P,t,x,up,L,L*.55,nn,np.c_[rng.uniform(*tone,n),rng.uniform(.45,1.,n),np.full(n,.5),np.full(n,(which+.5)/16)])
def dome(rng,n,r,h,z,low=0.):
    d=rng.normal(size=(n,3)); d/=np.linalg.norm(d,axis=1)[:,None]; d[:,2]=np.abs(d[:,2])*(1-low)-low*rng.random(n); q=(1-.5*rng.random(n)**2)*(1+.14*np.sin(d[:,0]*7+1.3)*np.cos(d[:,1]*6)); return d*q[:,None]*[r,r,h]+[0,0,z],d
def blossoms(m,rng,P,d):
    """petunias: round funnels with five soft lobes, darker in the throat, each as wide as a plum"""
    d=d+[0,0,.35]; d/=np.linalg.norm(d,axis=1)[:,None]; i=np.arange(15)
    for o,a in zip(P+d*.012,d):
        a=a+rng.normal(0,.22,3); a/=np.linalg.norm(a); x=np.cross(a,[0,0,1.] if abs(a[2])<.9 else [1.,0,0]); x/=np.linalg.norm(x); y=np.cross(a,x); u=i*2*np.pi/15; w=u+rng.uniform(0,6.3); r=.030*rng.uniform(.75,1.15)*np.where(i%3==2,.86,1.); k=rng.uniform(.72,1.)
        v=np.r_[[o-a*.011],o+np.cos(w)[:,None]*x*r[:,None]+np.sin(w)[:,None]*y*r[:,None]+a*(rng.normal(0,.0022,15)-.004*(i%3==2))[:,None]]; n=np.r_[[a],a+.45*(v[1:]-o)/.03]; c=np.full((16,4),k); c[0]=k*.34; c[:,3]=1.
        m.add('paint','detail',v,n/np.linalg.norm(n,axis=1)[:,None],np.zeros((16,2)),c,np.c_[i*0,i+1,(i+1)%15+1])
def pot(kind):
    """ball: clipped box in a glazed pot; flowers: a full bowl that hangs over the rim"""
    rng=np.random.default_rng(11+len(kind)); m=Mesh(); up=[0,0,1.]
    pr=[(0,.100),(.012,.108),(.30,.148),(.305,.166),(.350,.170),(.356,.164),(.350,.150),(.322,.146)] if kind=='ball' else [(0,.120),(.02,.126),(.05,.112),(.09,.130),(.20,.178),(.245,.190),(.262,.196),(.268,.188),(.262,.176),(.240,.172)]
    turned(m,'trim',[0,0,0],up,pr,W,22); turned(m,'metal',[0,0,0],up,[(pr[-1][0]+.004,pr[-1][1]+.002),(pr[-1][0]+.008,0.)],[.07,.05,.035,1.],14)
    if kind=='ball': P,d=dome(rng,1500,.205,.205,.52,.9); P[:,2]=.53+(P[:,2]-.52)*.92; leaves(m,rng,P,d,.026,8); [m.tube('bark','detail',[x,0,.32],[x*3,0,.48],.008,[.3,.25,.2,1.],5,False) for x in (-.02,.02)]; return m
    P,d=dome(rng,800,.235,.23,.27,.25); leaves(m,rng,P,d,.036,13)
    P,d=dome(rng,150,.238,.232,.272,.2); blossoms(m,rng,P,d)
    return m
def mat():
    m=Mesh(); bar(m,-.39,0,.39,.012,-.24,.24); bar(m,-.345,.012,.345,.0145,-.195,.195,c=[.72,.70,.66,1.]); return m
def wreath():
    """0,0 is its middle on the face of the door"""
    rng=np.random.default_rng(5); m=Mesh(); n=1700; a=rng.uniform(0,2*np.pi,n); b=rng.uniform(-1.2,np.pi+1.2,n); e=np.c_[np.cos(a),np.zeros(n),np.sin(a)]; d=e*np.cos(b)[:,None]+np.array([0,-1.,0])*np.sin(b)[:,None]; P=e*.185+d*(.055*rng.uniform(.6,1.15,n))[:,None]+[0,-.045,0]; leaves(m,rng,P,d,.040,9)
    k=np.linspace(0,2*np.pi,15)[:,None]; c=np.c_[.185*np.cos(k),0*k-.045,.185*np.sin(k)]; [beam(m,a,b,.062,.062,'bark',[.17,.20,.11,1.],(0,1.,0)) for a,b in zip(c,c[1:])]        # what the twigs are tied to, dark between them
    for s in (-1,1): beam(m,p(0,-.175,.105),p(s*.085,-.155,.115),.055,.010); beam(m,p(s*.012,-.18,.108),p(s*.055,-.33,.085),.042,.006)        # a bow
    bar(m,-.022,-.198,.022,-.155,.095,.125); return m
def rocker():
    """a porch rocker, 62 cm wide, looking away from the house"""
    m=Mesh(); A=lambda x,z,d:p(x,z,d)
    for s in (-1,1):
        x=s*.27; R=[A(x,.055+.19*(t**2)*.55-.03,t*.42+.02) for t in np.linspace(-1,1,7)]; [beam(m,a,b,.036,.032) for a,b in zip(R,R[1:])]
        beam(m,A(x,.03,.24),A(x,.60,.25),.040,.040); beam(m,A(x,.05,-.22),A(x,1.10,-.34),.040,.040); beam(m,A(x,.615,-.27),A(x,.625,.32),.085,.022); beam(m,A(x,.36,.25),A(x,.34,-.24),.03,.05)
    for d in np.linspace(.235,-.20,7): beam(m,A(-.27,.405-.00+(d+.2)*.10,d),A(.27,.405+(d+.2)*.10,d),.058,.018,side=(0,1.,0))
    for x in np.linspace(-.20,.20,6): beam(m,A(x,.42,-.255),A(x,1.03,-.33),.050,.014)
    beam(m,A(-.30,1.07,-.335),A(.30,1.07,-.335),.10,.026,side=(0,0,1.)); beam(m,A(-.27,.44,-.255),A(.27,.44,-.255),.06,.022,side=(0,0,1.)); return m
def bench():
    m=Mesh(); A=lambda x,z,d:p(x,z,d)
    for s in (-1,1): x=s*.60; beam(m,A(x,0,.24),A(x,.64,.24),.055,.055); beam(m,A(x,0,-.22),A(x,.92,-.28),.055,.055); beam(m,A(x,.655,-.27),A(x,.655,.28),.07,.028); beam(m,A(x,.37,.24),A(x,.37,-.22),.04,.07)
    for d in np.linspace(.225,-.19,6): beam(m,A(-.60,.425,d),A(.60,.425,d),.070,.020,side=(0,1.,0))
    for z in (.52,.90): beam(m,A(-.60,z,-.225-.055*z),A(.60,z,-.225-.055*z),.07,.026,side=(0,0,1.))
    for x in np.linspace(-.53,.53,12): beam(m,A(x,.53,-.255),A(x,.89,-.275),.045,.014)
    bar(m,-.57,.34,.57,.41,.215,.24); return m
def bin_():
    """a wheeled bin, 96 gallons; its lid opens away from the house"""
    m=Mesh(); O=lambda a,f,b,z:[p(-a,z,f),p(a,z,f),p(a,z,-b),p(-a,z,-b)]; R=[O(.235,.26,.22,.04),O(.285,.335,.285,.93),O(.305,.355,.305,.935),O(.305,.355,.305,.985)]
    for a,b in zip(R,R[1:]):
        for i in range(4): j=(i+1)%4; m.quad('paint','detail',[a[i],a[j],b[j],b[i]],W)
    L=[O(.315,.37,.33,.985),O(.315,.37,.33,1.005),O(.255,.29,.27,1.055)]
    for a,b in zip(L,L[1:]):
        for i in range(4): j=(i+1)%4; m.quad('paint','detail',[a[i],a[j],b[j],b[i]],[.9,.9,.9,1.])
    m.quad('paint','detail',L[-1],[.9,.9,.9,1.]); m.tube('paint','detail',p(-.25,.99,-.37),p(.25,.99,-.37),.016,W,8); [beam(m,p(s*.25,.96,-.30),p(s*.25,.99,-.37),.03,.03) for s in (-1,1)]; bar(m,-.20,.30,.20,.34,.25,.300)
    for s in (-1,1): turned(m,'metal',p(s*.245,.13,-.235),[s*1.,0,0],[(0,0),(0,.128),(.012,.132),(.052,.132),(.062,.120),(.058,.085),(.050,0)],[.10,.10,.10,1.],18)
    return m
def hoop():
    """a hoop on wheels; the board looks along d"""
    m=Mesh(); D=[.13,.13,.14,1.]; B=[(-.40,-1.05),(.40,-1.05),(.33,-.10),(-.33,-.10)]; T=[(-.33,-.98),(.33,-.98),(.27,-.17),(-.27,-.17)]; lo=[p(x,0,d) for x,d in B][::-1]; hi=[p(x,.19,d) for x,d in T][::-1]
    for i in range(4): j=(i+1)%4; m.quad('metal','detail',[lo[j],lo[i],hi[i],hi[j]],D)
    cap(m,'metal',hi,[0,0,1.],D); m.tube('metal','detail',p(0,.12,-.35),p(0,2.95,-.62),.048,D,12); m.tube('metal','detail',p(-.24,.10,-.85),p(0,1.0,-.44),.014,D,6); m.tube('metal','detail',p(.24,.10,-.85),p(0,1.0,-.44),.014,D,6)
    for s in (-1,1): [m.tube('metal','detail',p(s*.03,z,-.60),p(s*.22,z+.34,-.035),.014,D,6) for z in (2.45,2.80)]
    Z=2.90; bar(m,-.56,Z,.56,Z+.74,-.03,0,'trim',[.97,.97,.98,1.])
    for a,b,c,d in ((-.57,Z-.01,.57,Z+.025),(-.57,Z+.715,.57,Z+.75),(-.57,Z,-.535,Z+.74),(.535,Z,.57,Z+.74)): bar(m,a,b,c,d,-.035,.006,'metal',D)
    for a,b,c,d in ((-.235,Z+.15,.235,Z+.185),(-.235,Z+.56,.235,Z+.595),(-.235,Z+.15,-.20,Z+.595),(.20,Z+.15,.235,Z+.595)): bar(m,a,b,c,d,0,.003,'metal',[.45,.09,.05,1.])
    w=np.linspace(0,2*np.pi,19); zr=Z+.15; R=[p(.228*np.cos(a),zr,.38+.228*np.sin(a)) for a in w]; [m.tube('metal','detail',a,b,.009,[.62,.16,.04,1.],6,False) for a,b in zip(R,R[1:])]; bar(m,-.08,zr-.07,.08,zr+.01,0,.155,'metal',[.62,.16,.04,1.])
    for i in range(12):
        a=2*np.pi*i/12
        for s in (-1,1):
            q=[p(k*np.cos(a+s*g),zr-h,.38+k*np.sin(a+s*g)) for k,g,h in ((.225,0,0),(.175,.26,.14),(.140,.52,.28),(.125,.78,.42))]; [m.tube('trim','detail',u,v,.0035,[.9,.9,.9,1.],3,False) for u,v in zip(q,q[1:])]
    return m
def flag():
    """the flag on a short staff at a slant, as it hangs beside many a garage or porch: 0,0 is its socket on the wall"""
    m=Mesh(); e=np.array([0,-.72,.694]); A,B=.68,1.44; m.tube('trim','detail',[0,-.02,0],e*1.5,.013,[.93,.92,.90,1.],8); turned(m,'metal',e*1.5,e,[(0,0),(.006,.018),(.028,.024),(.046,.014),(.052,0)],[.55,.42,.12,1.],10); turned(m,'metal',[0,0,0],[0,-1.,0],[(0,.032),(.012,.032),(.014,0)],IRON,10)
    def cloth(s,t):        # s along the staff, 1 at its tip; t along the stripes, which gravity pulls down in folds
        s,t=np.broadcast_arrays(np.asarray(s,float),np.asarray(t,float)); w=t*1.16; q=e*(A+(B-A)*s)[...,None]; f=.085*np.sin(7.5*s+2.2*t+.6)*np.minimum(t*2.2,1)+.05*np.sin(3.1*t+1.)*t
        return q+np.stack([f+.10*t,-(.05-.34*(1-s))*np.minimum(t*1.4,1)*.9,-w*.97+.10*w*(1-s)],-1)
    def sheet(s0,s1,t0,t1,ns,nt,c,lift=0.):
        S,T=np.meshgrid(np.linspace(s0,s1,ns+1),np.linspace(t0,t1,nt+1),indexing='ij'); P=cloth(S,T); h=1e-3; n=np.cross(cloth(S+h,T)-P,cloth(S,T+h)-P); n/=np.linalg.norm(n,axis=-1)[...,None]; k=np.arange((ns+1)*(nt+1)).reshape(ns+1,nt+1); a,b,d,g=k[:-1,:-1].ravel(),k[1:,:-1].ravel(),k[1:,1:].ravel(),k[:-1,1:].ravel(); P,n=P.reshape(-1,3),n.reshape(-1,3); uv=np.c_[S.ravel(),T.ravel()]
        for z,F in ((1,np.r_[np.c_[a,b,d],np.c_[a,d,g]]),(-1,np.r_[np.c_[a,d,b],np.c_[a,g,d]])): m.add('trim','detail',P+n*z*(.0015+lift),n*z,uv,[*c,1.],F)
    R,N_,V=(.62,.07,.13),(.07,.09,.27),(.95,.94,.91)
    for i in range(13):        # the first and the last one red; the blue field lies over the upper seven
        sheet(i/13,(i+1)/13,.40 if i>5 else 0.,1.,1,10 if i>5 else 16,R if i%2==0 else V)
    sheet(6/13,1.,0.,.40,6,6,N_)
    for r in range(9):
        for c in range(6 if r%2==0 else 5):
            s_,t_=6/13+7/13*(r+1)/10,.40*((c+.5)/6 if r%2==0 else (c+1)/6); o=cloth(s_,t_); u=cloth(s_+.01,t_)-o; v=cloth(s_,t_+.01)-o; n=np.cross(u,v); n/=np.linalg.norm(n); u/=np.linalg.norm(u); v=np.cross(n,u); a=np.arange(10)*np.pi/5; q=np.where(np.arange(10)%2,.009,.021)[:,None]
            for z in (1,-1): P=np.r_[[o],o+(np.cos(a)[:,None]*u+np.sin(a)[:,None]*v)*q]+n*z*.004; i=np.arange(10); f=np.c_[i*0,i+1,(i+1)%10+1]; m.add('trim','detail',P,n*z,np.zeros((11,2)),[*V,1.],f if z>0 else f[:,::-1])
    return m
def basket():
    """a basket of flowers on three chains; 0,0 is the hook above it"""
    rng=np.random.default_rng(21); m=Mesh(); z=-.60; turned(m,'bark',[0,0,z],[0,0,1.],[(0,.03),(.01,.07),(.05,.115),(.10,.145),(.15,.160),(.165,.160),(.160,.140)],[.24,.16,.09,1.],18)
    for a in np.arange(3)*2*np.pi/3+.4: m.tube('metal','detail',[.155*np.cos(a),.155*np.sin(a),z+.155],[0,0,-.06],.0035,IRON,5,False)
    m.tube('metal','detail',[0,0,-.07],[0,0,.01],.005,IRON,6,False)
    # a low mound over the soil, and shoots that arch over the rim and hang down around the bowl, each leaf and flower on its shoot
    P,d=dome(rng,330,.20,.15,z+.14,.15); leaves(m,rng,P,d,.036,13); P,d=dome(rng,70,.205,.16,z+.145,.1); blossoms(m,rng,P,d); L=[]; B=[]
    for a in (np.arange(64)+rng.uniform(-.4,.4,64))*2*np.pi/64:
        l=rng.uniform(.14,.40); t=np.linspace(0,1,8); q=.13+rng.uniform(.045,.085)*(1-np.exp(-4*t*l/.25))+.03*rng.random()*t; h=z+.175+.05*np.sin(np.pi*np.minimum(t*l/.16,1))-np.maximum(t*l-.10,0)*.95; w=a+.25*rng.normal()*t
        S=np.c_[q*np.cos(w),q*np.sin(w),h]; [m.tube('bark','detail',b,c,.0022,[.10,.17,.05,1.],4,False) for b,c in zip(S,S[1:])]; n=int(l/.021); k=np.linspace(.08,1,n)
        C=np.c_[[np.interp(k,t,S[:,i]) for i in range(3)]].T; o=np.c_[np.cos(a+1.3*(-1.)**np.arange(n)),np.sin(a+1.3*(-1.)**np.arange(n)),np.full(n,.15)]+[.7*np.cos(a),.7*np.sin(a),0]; o/=np.linalg.norm(o,axis=1)[:,None]; L.append((C+o*.012,o))
        f=rng.random(n)<.24; B.append((C[f]+o[f]*.022,o[f]*[.6,.6,1]+[np.cos(a),np.sin(a),.1]))
    leaves(m,rng,*map(np.concatenate,zip(*L)),.040,13); P,d=map(np.concatenate,zip(*B)); blossoms(m,rng,P,d/np.linalg.norm(d,axis=1)[:,None]); return m
def window_box():
    """a trough of flowers, 92 cm long, that hangs below a window; 0,0 is the middle of its upper edge on the wall"""
    rng=np.random.default_rng(23); m=Mesh(); O=lambda a,f,z:[p(-a,z,f),p(a,z,f),p(a,z,.0),p(-a,z,.0)]; R=[O(.43,.15,-.20),O(.46,.19,-.02),O(.475,.205,-.02),O(.475,.205,.0)]
    for a,b in zip(R,R[1:]):
        for i in range(4): j=(i+1)%4; m.quad('trim','detail',[a[i],a[j],b[j],b[i]],W)
    cap(m,'trim',R[0][::-1],[0,0,-1.],W); bar(m,-.44,-.02,.44,-.012,.01,.18,'bark',[.10,.07,.05,1.]); bar(m,-.30,-.30,-.27,-.18,.0,.10,'trim'); bar(m,.27,-.30,.30,-.18,.0,.10,'trim')
    for n,r,f in ((1500,1.,0),(230,1.06,1)):
        P,d=dome(rng,n,1.,1.,0.,.35); P=P*[.455*r,.125*r,.20*r]+[0,-.115,.0]; P[:,2]-=.45*np.maximum(-P[:,1]-.19,0); P[:,1]=np.minimum(P[:,1],-.005); d=d*[.5,1.,1.]; d/=np.linalg.norm(d,axis=1)[:,None]; (blossoms(m,rng,P,d) if f else leaves(m,rng,P,d,.034,13))
    return m
def meter():
    """the electric meter in its box, the pipe that brings the line, and the grey box of the telephone company; 0,0 is the middle of the glass"""
    m=Mesh(); G=[.34,.35,.35,1.]; bar(m,-.14,-.27,.14,.14,0,.11,'metal',G); bar(m,-.15,.13,.15,.15,0,.125,'metal',G); bar(m,-.115,-.25,.115,-.12,.11,.116,'metal',[.30,.31,.31,1.])
    turned(m,'metal',[0,-.108,0],[0,-1.,0],[(0,.098),(.018,.098),(.020,.084)],[.42,.43,.43,1.],20); turned(m,'metal',[0,-.125,0],[0,-1.,0],[(0,.082),(.055,.080),(.078,.066),(.086,.04),(.088,0)],[.10,.11,.11,1.],20); bar(m,-.045,-.018,.045,.025,.205,.2145,'metal',[.50,.52,.47,1.])
    m.tube('metal','detail',p(0,.14,.055),p(0,1.55,.055),.026,G,10); m.tube('metal','detail',p(-.06,-1.45,.05),p(-.06,-.26,.05),.022,G,10); [bar(m,-.045,z,.045,z+.025,0,.085,'metal',G) for z in (.55,1.25)]
    bar(m,.34,-.34,.58,-.02,0,.085,'metal',[.46,.45,.41,1.]); bar(m,.355,-.325,.565,-.035,.085,.093,'metal',[.48,.47,.43,1.]); m.tube('metal','detail',p(.46,-1.45,.03),p(.46,-.33,.03),.010,[.08,.08,.08,1.],6); return m
def hose():
    """a garden hose wound on its holder, its end hanging down to the tap's side; 0,0 is the middle of the coil"""
    m=Mesh(); rng=np.random.default_rng(3); g=[.035,.16,.06,1.]; bar(m,-.07,-.05,.07,.17,0,.02,'metal',IRON); bar(m,-.10,.10,.10,.125,0,.19,'metal',IRON); bar(m,-.10,.10,.10,.19,.18,.195,'metal',IRON)
    for i in range(9):
        r=.155+.019*(i//3)+rng.uniform(-.004,.004); d=.045+.045*(i%3); a=np.linspace(0,2*np.pi,21); q=[p(r*np.cos(t)*.94,r*np.sin(t)*1.12-.04-.01*(i//3),d+.006*np.sin(3*t+i)) for t in a]; [m.tube('metal','detail',u,v,.0095,g,6,False) for u,v in zip(q,q[1:])]
    q=[p(.17,-.06,.10),p(.20,-.30,.12),p(.19,-.52,.13),p(.15,-.62,.14)]; [m.tube('metal','detail',u,v,.0095,g,6) for u,v in zip(q,q[1:])]; m.tube('metal','detail',q[-1],p(.13,-.69,.145),.013,[.55,.42,.12,1.],8)
    m.tube('metal','detail',p(-.34,-.42,0),p(-.34,-.42,.075),.012,[.50,.38,.13,1.],8); m.tube('metal','detail',p(-.34,-.42,.07),p(-.34,-.49,.085),.011,[.50,.38,.13,1.],8); turned(m,'metal',p(-.34,-.40,.05),[0,0,1.],[(0,.006),(.03,.006),(.03,.028),(.040,.028),(.040,0)],[.42,.05,.04,1.],12); return m
def catalogue(): return dict(Basket=basket(),WindowBox=window_box(),Meter=meter(),Hose=hose(),Pot_ball=pot('ball'),Pot_flowers=pot('flowers'),Mat=mat(),Wreath=wreath(),Rocker=rocker(),Bench=bench(),Bin=bin_(),Hoop=hoop(),Flag=flag())
GLAZE=[(.10,.11,.12),(.40,.25,.18),(.62,.60,.55),(.10,.16,.24),(.23,.25,.22)]; BLOOM=[(.70,.17,.27),(.86,.80,.82),(.64,.12,.10),(.90,.62,.12),(.50,.22,.62)]; MATS=[(.34,.25,.15),(.16,.15,.14),(.28,.20,.13)]; BINS=[(.07,.16,.11),(.08,.13,.24),(.13,.13,.14),(.24,.20,.15)]; CHAIRS=[(.90,.90,.88),(.90,.90,.88),(.10,.10,.11),(.33,.20,.12)]
def one(rng,L): return L[int(rng.integers(len(L)))]
def by_the_door(m,fr,o,under):
    """a mat, a pot on one side or both, now and then a wreath"""
    rng=np.random.default_rng([int(o['seed']*1e6),int(abs(o['r'][0])*1e3)]); x0,z0,x1,_=o['r']; x=(x0+x1)/2; lay=lambda n,x,z,d,a=W,b=W:m.put(n,fr,x,z,a,b,d=d)
    if rng.random()<.8: lay('Mat',x+rng.normal(0,.02),z0,.37,b=one(rng,MATS))
    n=int(rng.choice(3,p=[.38,.22,.40])); k,a,b=one(rng,('Pot_ball','Pot_flowers','Pot_flowers')),one(rng,GLAZE),one(rng,BLOOM); e=.86 if under else .57
    for s in ((-1,1) if n==2 else (one(rng,(-1,1)),) if n else ()): lay(k,x+s*e,z0-(.02 if under and e>.8 else 0.),.30 if under else .215,a,b)
    if rng.random()<.2: lay('Wreath',x,z0+1.50,-.045,b=(.47,.09,.09))
def bin_spot(w,o):
    """where a bin stands beside a garage door, or None: the same answer for the house and for the bed, which leaves it room"""
    from build_house import Frame
    rng=np.random.default_rng([int(o['seed']*1e6),7]); a,_,b,_=Frame(w).poly(w['poly']).bounds
    if rng.random()>.42: return None
    for s in (1,-1) if rng.random()<.5 else (-1,1):
        x=(o['r'][2]+.66) if s>0 else (o['r'][0]-.66)
        if a+.38<x<b-.38 and not any(q is not o and q['r'][0]-.45<x<q['r'][2]+.45 and q['kind'] in('door','slider','garage') for q in w['openings']): return x
    return None
def by_the_garage(m,fr,w,o,ground):
    """a bin beside the door, at one house in seven the flag, and at one in nine a hoop where the drive ends"""
    G=lambda x,d:float(ground(m.home.world(np.array([[*fr.p(x,0.,d)[:2],0.]]))[:,:2])[0]); x=bin_spot(w,o); rng=np.random.default_rng([int(o['seed']*1e6),8])
    if x is not None and abs(G(x,.45)-o['r'][1])<.6: m.put('Bin',fr,x,G(x,.45)-.01,W,one(rng,BINS),d=.47)
    if rng.random()<.15: q=one(rng,(-1,1)); m.put('Flag',fr,(o['r'][2]+.065) if q>0 else (o['r'][0]-.065),o['r'][3]-.22,(1.,1.,1.),d=.035)        # on the door's frame, above every head
    if rng.random()<.11:
        s=one(rng,(-1,1)); x=(o['r'][2]+.35) if s>0 else (o['r'][0]-.35); g=G(x+s*.45,4.6)
        if abs(g-o['r'][1])<.7: T=float(np.arctan2(fr.T[1],fr.T[0])); m.kit.append(('Hoop',fr.p(x,g-.01,4.6),T-s*np.pi/2,1.,1.,(*W[:3],*W[:3],.5,0.)))
def on_the_porch(m,panels,near,z,top,deep,seed):
    """two rockers or a bench where the wall is free"""
    from build_house import Frame; import shapely
    rng=np.random.default_rng([seed,9]); F=[]
    if deep<1.45 or rng.random()>.62: return
    for w in panels:
        fr=Frame(w)
        for a,b,*q in w.get('port',()):
            if not near.contains(shapely.Point(fr.p((a+b)/2,0.,.3)[:2])): continue
            cut=sorted((o['r'][0]-(.75 if o['kind']=='door' else .25),o['r'][2]+(.75 if o['kind']=='door' else .25)) for o in w['openings'] if o['kind'] in('door','slider','garage')); u=a+.15
            for c,e in [*cut,(b-.15,b)]: F.append((min(c,b-.15)-u,u,fr)); u=max(u,e)
    if not F: return
    L,u,fr=max(F,key=lambda f:f[0]); c=one(rng,CHAIRS)
    if L>=1.85 and rng.random()<.65: [m.put('Rocker',fr,u+L/2+s*min(.52,L/2-.34),top,W,c,d=.50) for s in (-1,1)]
    elif L>=1.45: m.put('Bench',fr,u+L/2,top,W,one(rng,CHAIRS),d=.33)
    elif L>=.8: m.put('Rocker',fr,u+L/2,top,W,c,d=.50)
def lot(h,k): c=getattr(h,'c',(0.,0.)); return np.random.default_rng([int(abs(c[0])*100),int(abs(c[1])*100),k])
def below_the_window(m,fr,w,o,trim):
    """at one house in eleven troughs of flowers below the windows that face the street on the ground floor"""
    rng=lot(m.home,1); x0,z0,x1,_=o['r']
    if w['face']<.5 or rng.random()>.09 or not .62<x1-x0<1.3 or not .55<z0-m.home.base<1.7: return
    m.put('WindowBox',fr,(x0+x1)/2,z0-.13,trim,one(rng,BLOOM),d=.03,across=(x1-x0+.16)/.95)
def on_the_side(m,panels,ground):
    """the meter, and now and then a hose, on a wall that turns away from the street, near its front"""
    from build_house import Frame,g_in
    h=m.home; rng=lot(h,2); side=one(rng,(-1,1)); F=[w for w in panels if w['face']>.5]; S=[]
    if not F: return
    n=np.zeros(2); n[F[0]['axis']]=F[0]['sign']
    for w in panels:
        if abs(w['face'])>.5: continue
        fr=Frame(w); a,_,b,_=fr.poly(w['poly']).bounds
        if b-a<3.: continue
        for x in np.arange(a+1.,b-.7,.45):
            g=float(ground(h.world(np.array([[*fr.p(x,0.,.3)[:2],0.]]))[:,:2])[0])
            if all(g_in(fr,w,x+s,g+z) for s in (-.3,.65) for z in (.35,3.)) and not any(o['r'][0]-.75<x<o['r'][2]+.45 and o['r'][1]<g+2.9 for o in w['openings']): S.append((float(fr.p(x,0.,0.)[:2]@n)+(1.5 if w['sign']==side else 0.),x,g,fr))
    S.sort(key=lambda q:-q[0])
    if not S: return
    _,x,g,fr=S[0]; m.put('Meter',fr,x,g+1.5,(1.,1.,1.),d=.0); R=[q for q in S if q[3].ax==fr.ax and (q[3].sg!=fr.sg or abs(q[1]-x)>1.3)]
    if R and rng.random()<.4: _,x,g,fr=R[0]; m.put('Hose',fr,x,g+.78,(1.,1.,1.))
