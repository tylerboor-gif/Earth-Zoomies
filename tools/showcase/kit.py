# The shared set: each window, door, garage door, pair of shutters and lamp once, for all houses. A house only says which one goes where, and in which colours.
# So they may be as fine as in a joiner's catalogue: a thousand triangles more cost a thousand triangles, not seven hundred times as many.
# Metres. x to the right as seen from outside, z up, d towards the viewer; 0,0,0 is the middle of the opening's foot on the face of the wall.
# Colours are factors: each copy brings its own for trim and for paint, and its glass a number for the room behind it and how far the blind is down.
import numpy as np, shapely
from shapely.geometry import box
from mesh import Mesh
W=[1.,1.,1.,1.]; BRASS=[.60,.50,.33,1.]; IRON=[.16,.155,.15,1.]; STEEL=[.58,.58,.57,1.]
p=lambda x,z,d:np.array([x,-d,z],float)
N=np.array([0,-1.,0])
def sweep(m,slot,r,prof,c=W,wide=(1,1,1,1),foot=False,skip=()):
    """a moulding led round a rectangle, its corners mitred. prof: (how far inside the edge, how far out), wide: factors for bottom, right, top, left; foot: stands on the ground, no piece below. c: one colour, or one for each step of the moulding"""
    x0,z0,x1,z1=r; b,ri,t,l=wide
    at=lambda a:[(x0+a*l,z0+(0 if foot else a*b)),(x1-a*ri,z0+(0 if foot else a*b)),(x1-a*ri,z1-a*t),(x0+a*l,z1-a*t)]
    C=c if isinstance(c,list) and isinstance(c[0],(list,tuple)) else [c]*len(prof)
    for (a,d),(e,g),c in zip(prof,prof[1:],C):
        O,I=at(a),at(e)
        for i in range(4):
            if (foot and i==0) or i in skip: continue
            j=(i+1)%4; q=np.array([p(*O[i],d),p(*O[j],d),p(*I[j],g),p(*I[i],g)])
            if np.linalg.norm(np.cross(q[2]-q[0],q[3]-q[1]))>1e-9: m.quad(slot,'detail',q,c,n=np.cross(q[2]-q[0],q[3]-q[1]))
def cap(m,slot,P,n,c=W):
    """closes the end of a piece"""
    P=np.asarray(P); k=len(P); t=np.c_[np.zeros(k-2,int),np.arange(1,k-1),np.arange(2,k)]
    if sum(np.cross(P[b]-P[a],P[e]-P[a]) for a,b,e in t)@n<0: t=t[:,::-1]
    m.add(slot,'detail',P,n,np.c_[P[:,0]+P[:,1],P[:,2]],c,t)
def rail(m,slot,x0,x1,prof,c=W):
    """a piece that lies along the wall. prof: (d,z) from the back of its foot round its front to the back of its top"""
    for (d,z),(e,y) in zip(prof,prof[1:]): m.quad(slot,'detail',[p(x0,z,d),p(x1,z,d),p(x1,y,e),p(x0,y,e)],c)
    for x,s in ((x0,-1.),(x1,1.)): cap(m,slot,[p(x,z,d) for d,z in prof],[s,0,0],c)
def post(m,slot,z0,z1,prof,c=W,x=0.):
    """a piece that stands on the wall. prof: (x,d) from its left back round its front to its right back"""
    for (a,d),(b,e) in zip(prof,prof[1:]): m.quad(slot,'detail',[p(x+a,z0,d),p(x+b,z0,e),p(x+b,z1,e),p(x+a,z1,d)],c)
    for z,s in ((z0,-1.),(z1,1.)): cap(m,slot,[p(x+a,z,d) for a,d in prof],[0,0,s],c)
def turned(m,slot,o,axis,prof,c,k=14):
    """turned on a lathe: (how far along the axis, radius)"""
    o,a=np.asarray(o,float),np.asarray(axis,float); x=np.cross(a,[0,0,1.] if abs(a[2])<.9 else [1.,0,0]); x/=np.linalg.norm(x); y=np.cross(a,x); w=np.linspace(0,2*np.pi,k+1); ring=np.cos(w)[:,None]*x+np.sin(w)[:,None]*y; pr=np.array(prof,float); i=np.arange(k)
    for (h,r),(g,s) in zip(pr,pr[1:]):
        if np.hypot(g-h,s-r)<1e-6: continue
        n=ring*(g-h)-a*(s-r); n/=np.linalg.norm(n,axis=1,keepdims=True); P=np.r_[o+a*h+ring*r,o+a*g+ring*s]; t=np.r_[np.c_[i,i+1,i+k+2],np.c_[i,i+k+2,i+k+1]]; m.add(slot,'detail',P,np.r_[n,n],np.r_[np.c_[w*.05,w*0+h],np.c_[w*.05,w*0+g]],c,t)
def face(m,slot,r,holes,d,c=W):
    g=box(*r).difference(shapely.union_all([box(*h) for h in holes])) if holes else box(*r)
    for q in (g.geoms if hasattr(g,'geoms') else [g]): m.flat(slot,'detail',q,lambda v:np.c_[v[:,0],np.full(len(v),-d),v[:,1]],N,c)
def pane(m,r,d,kind=0.):
    """kind: 0 takes the blind as the copy has it, .25 the upper half of a window, .5 the lower one; a door's light has none (.75)"""
    x0,z0,x1,z1=r; m.add('glass','glass',[p(x0,z0,d),p(x1,z0,d),p(x1,z1,d),p(x0,z1,d)],N,[[0,0],[x1-x0,0],[x1-x0,z1-z0],[0,z1-z0]],[0.,kind,min((x1-x0)/4,1),min((z1-z0)/4,1)],[[0,1,2],[0,2,3]])
def bars(m,r,d,nx,nz,slot='trim',w=.010,h=.011,c=W):
    """glazing bars with slanted sides"""
    x0,z0,x1,z1=r
    for i in range(1,nx): u=x0+(x1-x0)*i/nx; [m.quad(slot,'detail',[p(u+a,z0,d+e),p(u+b,z0,d+g),p(u+b,z1,d+g),p(u+a,z1,d+e)],c) for (a,e),(b,g) in zip(((-w,0),(-w*.5,h),(w*.5,h)),((-w*.5,h),(w*.5,h),(w,0)))]
    for j in range(1,nz): v=z0+(z1-z0)*j/nz; [m.quad(slot,'detail',[p(x0,v+a,d+e),p(x1,v+a,d+e),p(x1,v+b,d+g),p(x0,v+b,d+g)],c) for (a,e),(b,g) in zip(((-w,0),(-w*.5,h),(w*.5,h)),((-w*.5,h),(w*.5,h),(w,0)))]
CASING=[(-.092,0),(-.092,.019),(-.087,.025),(-.078,.027),(-.070,.021),(-.030,.019),(-.022,.022),(-.012,.022),(-.004,.016),(0,.012)]        # a back band, a flat and a bead: what a house with boards has round its openings
def casing(m,r,dep,foot=False):
    sweep(m,'trim',r,CASING+[(0,dep)],foot=foot,skip=(0,))
def head(m,r,high=.0):
    """the cap over a casing, thrown out so that rain drips off; high: a frieze below it"""
    x0,_,x1,z1=r; z=z1+.092
    if high: rail(m,'trim',x0-.088,x1+.088,[(0,z-.004),(.021,z-.004),(.021,z+high),(0,z+high)]); rail(m,'trim',x0-.10,x1+.10,[(0,z+.004),(.034,z+.004),(.036,z+.016),(.021,z+.026),(0,z+.026)]); z+=high
    rail(m,'trim',x0-.100,x1+.100,[(0,z-.002),(.028,z-.002),(.033,z+.010),(.046,z+.022),(.052,z+.024),(.052,z+.036),(.046,z+.040),(0,z+.052)])
def sill(m,r,dep):
    x0,z0,x1,_=r; rail(m,'trim',x0-.110,x1+.110,[(0,z0-.036),(.046,z0-.036),(.050,z0-.042),(.056,z0-.036),(.060,z0-.030),(.060,z0-.014),(.055,z0-.009),(0,z0+.001)]); m.quad('trim','detail',[p(x0,z0,0),p(x1,z0,0),p(x1,z0+.010,dep),p(x0,z0+.010,dep)],W)
    rail(m,'trim',x0-.088,x1+.088,[(0,z0-.108),(.010,z0-.108),(.018,z0-.098),(.018,z0-.036),(0,z0-.036)])
def sash(m,r,d,grid,kind,foot=1.):
    """one of the two halves that slide. Its foot is higher than its other sides"""
    sweep(m,'trim',r,[(0,d-.034),(0,d-.002),(.002,d),(.029,d),(.034,d-.005),(.040,d-.016),(.042,d-.018)],[[k,k,k,1.] for k in (.45,.70,1.,.90,.74,.62)],wide=(foot,1,1,1)); x0,z0,x1,z1=r; g=(x0+.042,z0+.042*foot,x1-.042,z1-.042); pane(m,g,d-.018,kind)
    if grid: bars(m,g,d-.018,max(2,int(round((g[2]-g[0])/.27))),max(1,int(round((g[3]-g[1])/.36))))
def window(w,h,brick,grid):
    m=Mesh(); r=(-w/2,0.,w/2,h); x0,z0,x1,z1=r
    if brick:          # set back behind the bricks, with a moulding in the corner
        dep=-.098; sweep(m,'trim',r,[(0,dep-.04),(0,dep+.022),(.004,dep+.028),(.012,dep+.030),(.020,dep+.024),(.034,dep+.022),(.040,dep+.014),(.044,dep),(.046,dep-.06)],[[k,k,k,1.] for k in (.6,.82,.95,1.,.95,.9,.78,.6)]); f=.046
        rail(m,'trim',x0+.002,x1-.002,[(dep,.002),(dep+.046,-.001),(dep+.050,.004),(dep+.050,.018),(dep+.044,.024),(dep,.034)])
    else: dep=-.030; casing(m,r,dep); sill(m,r,dep); head(m,r); sweep(m,'trim',r,[(0,dep),(.034,dep),(.038,dep-.004),(.042,dep-.008),(.042,dep-.085)]); f=.042
    a,b,c,d=x0+f,z0+f*.7,x1-f,z1-f
    if h>1.0 and h>1.05*w:
        mid=(b+d)/2; sash(m,(a,mid-.008,c,d),dep-.014,grid,.25); sash(m,(a,b,c,mid+.034),dep-.046,grid,.5,1.55)
        rail(m,'metal',-.032,.032,[(dep-.046,mid+.034),(dep-.022,mid+.034),(dep-.020,mid+.040),(dep-.028,mid+.050),(dep-.046,mid+.050)],STEEL)        # the lock where they meet
    else: sash(m,(a,b,c,d),dep-.022,grid,0.,1.3)
    return m
def shutter(w,h,kind):
    """one leaf: louvred, or with two raised panels"""
    m=Mesh(); r=(-w/2,0.,w/2,h); s=.052; mid=h*.46; holes=[(r[0]+s,.085,r[2]-s,mid-.035),(r[0]+s,mid+.035,r[2]-s,h-.065)]; d=.034
    sweep(m,'paint',r,[(0,.004),(0,d-.004),(.004,d)]); face(m,'paint',(r[0]+.004,.004,r[2]-.004,h-.004),holes,d)
    for q in holes:
        if kind: panel(m,'paint',q,d,.020); continue
        sweep(m,'paint',q,[(0,d),(.004,d-.004),(.004,.010)]); x0,z0,x1,z1=q; n=int((z1-z0)/.040); face(m,'paint',q,[],.008,[.35,.35,.35,1.])
        for i in range(n): z=z0+(z1-z0)*i/n; a,b=x0+.003,x1-.003; m.quad('paint','detail',[p(a,z+.002,.031),p(b,z+.002,.031),p(b,z+.041,.012),p(a,z+.041,.012)],W); m.quad('paint','detail',[p(a,z-.004,.027),p(b,z-.004,.027),p(b,z+.002,.031),p(a,z+.002,.031)],W); m.quad('paint','detail',[p(b,z-.004,.027),p(a,z-.004,.027),p(a,z+.035,.008),p(b,z+.035,.008)],[.6,.6,.6,1.])
    for z in (.18,h-.18):        # what holds it
        for x in (r[0]+.010,): rail(m,'metal',x-.016,x+.030,[(0,z-.012),(d+.003,z-.012),(d+.005,z),(d+.003,z+.012),(0,z+.012)],IRON)
    return m
def panel(m,slot,r,d,deep=.011,c=W):
    """a raised panel in its frame: a bead, a groove, a slope, a field. Little light falls into the groove, and it comes from the sky: what faces up in there is paler than what faces down. On a wall in the shade nothing else shows that there is a panel"""
    dim=lambda k:[c[0]*k,c[1]*k,c[2]*k,c[3]]; e=m.b.get(slot); was=len(e['c']) if e else 0
    sweep(m,slot,r,[(0,d),(.004,d-.001),(.009,d-.005),(.013,d-deep),(.022,d-deep),(.036,d-deep*.62),(.058,d-.002),(.061,d-.002)],[dim(k) for k in (.96,.86,.74,.70,.84,.96,1.)]); e=m.b[slot]
    for i in range(was,len(e['c'])): e['c'][i]=np.asarray(e['c'][i],float).copy(); e['c'][i][:,:3]*=np.clip(1+.42*np.asarray(e['n'][i])[:,2:3],.5,1.25)
    x0,z0,x1,z1=r; face(m,slot,(x0+.061,z0+.061,x1-.061,z1-.061),[],d-.002,c)
def light(m,slot,r,d,nx=1,nz=1,c=W):
    """a pane in a door with its beading"""
    sweep(m,slot,r,[(0,d),(0,d+.008),(.006,d+.012),(.016,d+.010),(.022,d+.003),(.024,d-.004)],c); x0,z0,x1,z1=r; g=(x0+.024,z0+.024,x1-.024,z1-.024); pane(m,g,d-.004,.75); bars(m,g,d-.004,nx,nz,slot,c=c)
def knob(m,x,z,d,c=BRASS):
    turned(m,'metal',p(x,z,d),N,[(0,.033),(.004,.033),(.008,.029),(.010,.014),(.030,.011),(.036,.017),(.043,.026),(.052,.0285),(.061,.026),(.068,.017),(.071,.0)],c,18); turned(m,'metal',p(x,z+.14,d),N,[(0,.030),(.006,.030),(.012,.026),(.016,.018),(.018,.0)],c,18); rail(m,'metal',x-.010,x+.010,[(d+.016,z+.136),(d+.024,z+.136),(d+.024,z+.144),(d+.016,z+.144)],c)
def door(w,h,kind,grand):
    """six panels, a craftsman's with three lights, or one large light; grand: pilasters and an entablature"""
    m=Mesh(); dep=-.075; r=(-w/2,0.,w/2,h); casing(m,r,dep,True)
    if grand:
        for s in (-1,1):
            x=s*(w/2+.105); post(m,'trim',.0,h+.07,[(-.080,0),(-.080,.045),(-.058,.045),(-.052,.039),(-.030,.039),(-.024,.045),(-.009,.045),(-.004,.039),(.004,.039),(.009,.045),(.024,.045),(.030,.039),(.052,.039),(.058,.045),(.080,.045),(.080,0)],x=x)
            post(m,'trim',0.,.17,[(-.092,0),(-.092,.058),(.092,.058),(.092,0)],x=x); post(m,'trim',h+.03,h+.085,[(-.094,0),(-.094,.060),(.094,.060),(.094,0)],x=x)
        e=w/2+.20; z=h+.085
        for a,q in ((0.,[(0,z),(.050,z),(.050,z+.145),(0,z+.145)]),(.012,[(0,z+.045),(.058,z+.045),(.062,z+.058),(.050,z+.070),(0,z+.070)]),(.0,[(0,z+.145),(.060,z+.145),(.070,z+.160),(.095,z+.178),(.118,z+.186),(.118,z+.212),(.108,z+.220),(0,z+.245)])): rail(m,'trim',-e-a,e+a,q)
    else: head(m,r,.075)
    sweep(m,'trim',r,[(0,dep),(.022,dep),(.022,dep-.03)],foot=True); rail(m,'metal',r[0],r[2],[(dep-.03,0.),(.012,0.),(.014,.006),(.004,.014),(dep-.03,.024)],[.50,.48,.45,1.])
    dd=dep-.016; a,b,c,d=r[0]+.022,.022,r[2]-.022,h-.022; g=.118; i=.050; L=(a+g,-i); R=(i,c-g); pl=[]; li=[]
    if kind=='six': pl=[(x[0],z0,x[1],z1) for x in (L,R) for z0,z1 in ((.24,.80),(.97,1.56),(1.67,h-.145))]
    elif kind=='craft': t=(c-a-2*g)/3; li=[(a+g+j*t+.004,1.52,a+g+(j+1)*t-.004,h-.145) for j in range(3)]; pl=[(x[0],.24,x[1],1.34) for x in ((a+g,-.034),(.034,c-g))]
    else: li=[(a+g+.005,.82,c-g-.005,h-.145)]; pl=[(x[0],.24,x[1],.68) for x in (L,R)]
    face(m,'paint',(a,b,c,d),pl+li,dd); [panel(m,'paint',q,dd,.012) for q in pl]; [light(m,'paint',q,dd,*((1,1) if kind=='craft' else (3,4))) for q in li]
    if kind=='craft': rail(m,'paint',a+.045,c-.045,[(dd,1.43),(dd+.020,1.43),(dd+.034,1.452),(dd+.040,1.456),(dd+.040,1.474),(dd,1.480)]); [rail(m,'paint',x-.016,x+.016,[(dd,1.398),(dd+.018,1.398),(dd+.018,1.43),(dd,1.43)]) for x in np.linspace(a+.09,c-.09,9)]
    if kind=='six': rail(m,'metal',a+.03,c-.03,[(dd,.045),(dd+.002,.045),(dd+.002,.195),(dd,.195)],BRASS); knob(m,c-.070,.93,dd)
    for z in (.20,h/2,h-.20): turned(m,'metal',p(a+.002,z-.05,dd+.006),[0,0,1.],[(0,0),(0,.008),(.1,.008),(.1,0)],BRASS,8)
    return m
def slider(w,h):
    """two large panes, the right one runs in front; a screen's frame outside"""
    m=Mesh(); dep=-.045; r=(-w/2,0.,w/2,h); casing(m,r,dep,True); head(m,r); sweep(m,'trim',r,[(0,dep),(.038,dep),(.040,dep-.004),(.040,dep-.09)],wide=(.8,1,1,1)); a,b,c,d=-w/2+.040,.032,w/2-.040,h-.040
    for x0,x1,e in ((a,.035,dep-.046),(-.035,c,dep-.012)):
        q=(x0,b,x1,d); sweep(m,'trim',q,[(0,e-.030),(0,e-.002),(.002,e),(.060,e),(.066,e-.006),(.072,e-.014)],wide=(1.55,1,1,1)); pane(m,(x0+.072,b+.1116,x1-.072,d-.072),e-.014,0.)
    x=-.035+.030; post(m,'metal',.90,1.18,[(-.012,dep-.012),(-.012,dep+.002),(.012,dep+.002),(.012,dep-.012)],IRON,x); post(m,'metal',.93,1.15,[(-.009,dep+.030),(-.006,dep+.036),(.006,dep+.036),(.009,dep+.030),(.0,dep+.026)],IRON,x); [rail(m,'metal',x-.008,x+.008,[(dep,z),(dep+.030,z),(dep+.030,z+.016),(dep,z+.016)],IRON) for z in (.935,1.13)]
    rail(m,'metal',a,c,[(dep-.05,.0),(.006,.0),(.006,.010),(dep-.05,.026)],STEEL); return m
def garage(w,h,kind,lights):
    """four sections on hinges. short: small raised panels, long: wide ones, carriage: like the two leaves of a barn"""
    m=Mesh(); dep=-.11; r=(-w/2,0.,w/2,h); casing(m,r,dep,True); head(m,r,.06); sweep(m,'trim',r,[(0,dep),(0,dep+.030),(.016,dep+.030),(.022,dep+.022),(.022,dep)],foot=True)        # the seal along its edge
    a,c=r[0]+.004,r[2]-.004; H=h/4; n=max(4,int(round(w/.61))) if kind=='short' else 4 if w>3 else 2; u=(c-a)/n
    for s in range(4):
        z0,z1=s*H+.004,(s+1)*H-.004; cells=[(a+i*u+.040,z0+.062,a+(i+1)*u-.040,z1-.062) for i in range(n)]; top=s==3 and lights
        if kind=='carriage' and not top: cells=[]
        if top: cells=[(q[0]-.008,q[1]-.012,q[2]+.008,q[3]+.012) for q in cells]
        face(m,'paint',(a,z0,c,z1),cells,dep); rail(m,'paint',a,c,[(dep-.012,z1),(dep,z1),(dep-.010,z1+.004),(dep-.010,z1+.008)],[.55,.55,.55,1.])
        for q in cells:
            if top: light(m,'paint',q,dep,max(1,int(round((q[2]-q[0])/.24))) if kind!='long' else 1,2 if kind=='carriage' else 1)
            else: panel(m,'paint',q,dep,.013)
    if kind=='carriage':
        k=2 if w>3 else 1; e=(c-a)/k
        for i in range(k):
            x0,x1=a+i*e,a+(i+1)*e; mid=(x0+x1)/2; f=lambda X0,Z0,X1,Z1,t=.014:(sweep(m,'paint',(X0,Z0,X1,Z1),[(0,dep),(0,dep+t-.003),(.003,dep+t)]),face(m,'paint',(X0+.003,Z0+.003,X1-.003,Z1-.003),[],dep+t))
            top=3*H-.02 if lights else h-.03; f(x0+.03,.02,x1-.03,.13); f(x0+.03,top-.10,x1-.03,top); [f(x,.13,x+.10,top-.10) for x in (x0+.03,x1-.13,mid-.105,mid+.005)]
            for l,q in ((x0+.13,mid-.105),(mid+.105,x1-.13)):        # a brace from corner to corner in each leaf
                A,B=np.array([l,.13]),np.array([q,top-.10]);
                if l>mid: A,B=np.array([q,.13]),np.array([l,top-.10])
                d=(B-A)/np.linalg.norm(B-A); o=np.array([-d[1],d[0]])*.045; g=shapely.Polygon([A-o-d*.2,A+o-d*.2,B+o+d*.2,B-o+d*.2]).intersection(box(l,.13,q,top-.10)); C=np.array(shapely.geometry.polygon.orient(g).exterior.coords)[:-1]; t=dep+.011; cap(m,'paint',[p(x,z,t) for x,z in C],N)
                for s in range(len(C)): v,y=C[s],C[(s+1)%len(C)]; m.quad('paint','detail',[p(*v,dep),p(*y,dep),p(*y,t),p(*v,t)],W)
            for z in (.30,top-.24):
                for s,x in ((1,x0+.02),(-1,x1-.02)): cap(m,'metal',[p(x,z-.022,dep+.020),p(x+s*.34,z-.012,dep+.020),p(x+s*.40,z,dep+.020),p(x+s*.34,z+.012,dep+.020),p(x,z+.022,dep+.020)],N,IRON); [turned(m,'metal',p(x+s*v,z,dep+.020),N,[(0,.008),(.004,.006),(.006,0)],IRON,8) for v in (.05,.17,.29)]
            for x in (mid-.055,mid+.055): [turned(m,'metal',p(x,z,dep+.014),N,[(0,.014),(.030,.010),(.034,.010),(.036,0)],IRON,8) for z in (.95,1.17)]; post(m,'metal',.94,1.18,[(-.009,dep+.044),(-.006,dep+.054),(.006,dep+.054),(.009,dep+.044),(0,dep+.040)],IRON,x)
    else: rail(m,'metal',-.06,.06,[(dep,.13),(dep+.030,.135),(dep+.034,.145),(dep+.030,.155),(dep,.16)],STEEL)
    rail(m,'metal',a,c,[(dep-.02,.0),(dep+.006,.0),(dep+.006,.016),(dep-.02,.020)],[.08,.08,.08,1.]); return m
def lamp():
    """a coach lamp: 0,0 is the middle of its plate"""
    m=Mesh(); c=IRON; turned(m,'metal',p(0,0,0),N,[(0,.055),(.006,.055),(.014,.046),(.018,.020),(.022,0)],c,16)
    for (a,b),(e,f) in zip(((.01,.0),(.05,.035),(.10,.05)),((.05,.035),(.10,.05),(.13,.035))): m.tube('metal','detail',p(0,b,a),p(0,f,e),.008,c,8)
    o=np.array(p(0,0,.13)); up=[0,0,1.]; turned(m,'metal',o+[0,0,-.205],up,[(0,0),(.004,.014),(.018,.018),(.030,.050),(.036,.056),(.046,.056),(.048,0)],c,6); turned(m,'metal',o+[0,0,.0],up,[(-.004,0),(-.002,.082),(.006,.084),(.018,.066),(.046,.030),(.056,.014),(.068,.016),(.078,.010),(.084,0)],c,6)
    for k in range(6): w=k*np.pi/3; d=np.array([np.cos(w),np.sin(w),0]); m.tube('metal','detail',o+d*.054+[0,0,-.162],o+d*.072+[0,0,0.],.0045,c,6,False)
    turned(m,'frost',o+[0,0,-.160],up,[(0,.030),(.03,.038),(.13,.046),(.155,.040)],[.95,.90,.78,1.],12); return m
def vent():
    """louvres in a gable"""
    m=Mesh(); r=(-.20,0.,.20,.52); sweep(m,'trim',r,CASING+[(0,-.02)]); face(m,'trim',r,[],-.03,[.16,.16,.16,1.])
    for i in range(10): z=.008+i*.051; m.quad('trim','detail',[p(-.2,z,.010),p(.2,z,.010),p(.2,z+.048,-.020),p(-.2,z+.048,-.020)],W); m.quad('trim','detail',[p(-.2,z-.006,.006),p(.2,z-.006,.006),p(.2,z,.010),p(-.2,z,.010)],W)
    return m
WIDE,DEEP=2.84,1.45
def balcony():
    """floor, posts and railings round a pair of sliding doors; 0,0 is the foot of the doors"""
    m=Mesh(); a,b,D=-WIDE/2,WIDE/2,DEEP; c=[.62,.60,.57,1.]
    def bar(x0,z0,x1,z1,d0,d1,slot='trim',c=W):
        m.box(slot,'detail',p(x0,z0,d1),[x1-x0,0,0],[0,d1-d0,0],[0,0,z1-z0],c)
    bar(a,-.24,b,-.03,0,D,'concrete',c); bar(a-.01,-.20,b+.01,-.06,D,D+.03)
    for x in (a,b-.16): bar(x,-.03,x+.16,2.62,D-.18,D-.02); bar(x-.015,2.50,x+.175,2.62,D-.195,D-.005); bar(x-.012,-.03,x+.172,.10,D-.192,D-.008)
    for z,t in ((.07,.045),(1.0,.055)):
        bar(a+.16,z,b-.16,z+t,D-.13,D-.07); [bar(x,z,x+.06,z+t,0,D-.18) for x in (a+.05,b-.11)]
    n=int((b-a-.32)/.115); [bar(a+.16+(b-a-.32)*i/n-.010,.115,a+.16+(b-a-.32)*i/n+.010,1.0,D-.11,D-.09) for i in range(1,n)]
    for x in (a+.08,b-.08): [bar(x-.01,.115,x+.01,1.0,i*.115-.01,i*.115+.01) for i in range(1,int((D-.18)/.115)+1)]
    return m
POST,TAPER,RAIL=2.30,1.35,.92
def column(kind):
    """what holds up a porch, 0,0 is the middle of its foot. square: with a framed panel on each side; round: turned, fuller below; taper: short and slender upwards, for a pier of bricks"""
    m=Mesh(); H=TAPER if kind=='taper' else POST
    def ring(z0,a0,z1,a1,c=W):
        for k in range(4):
            w=k*np.pi/2; u=np.array([np.cos(w),np.sin(w),0]); v=np.array([-u[1],u[0],0]); m.quad('trim','detail',[-v*a0+u*a0+[0,0,z0],v*a0+u*a0+[0,0,z0],v*a1+u*a1+[0,0,z1],-v*a1+u*a1+[0,0,z1]],c)
    def lid(z,a): m.quad('trim','detail',[[-a,-a,z],[a,-a,z],[a,a,z],[-a,a,z]],W)
    def lath(pr):
        for (z,a),(y,b) in zip(pr,pr[1:]): ring(z,a,y,b) if y-z>1e-6 or abs(a-b)>1e-6 else None
    if kind=='round':
        lath([(0,.135),(.07,.135),(.07,.0)]); lath([(H-.055,0),(H-.055,.135),(H,.135)])
        turned(m,'trim',[0,0,0],[0,0,1.],[(.07,.118),(.085,.126),(.105,.126),(.12,.116),(.13,.108),(.145,.108),(.16,.114),(.172,.108),(.18,.101),(.8,.101),(1.5,.095),(H-.20,.085),(H-.19,.092),(H-.175,.092),(H-.165,.086),(H-.13,.086),(H-.10,.104),(H-.075,.122),(H-.055,.126)],W,26); return m
    a,b=(.125,.085) if kind=='taper' else (.082,.082); foot=.11 if kind=='taper' else .19; f=a+.022
    lath([(0,f),(foot-.02,f),(foot,a+.006),(foot+.012,a)]); lath([(H-.17,b),(H-.17,b+.014),(H-.145,b+.014),(H-.145,b)]); lath([(H-.085,b),(H-.06,b+.030),(H,b+.030)])
    z0,z1=foot+.012,H-.085
    if kind=='taper': ring(z0,a,z1,b); return m
    for k in range(4):        # the shaft: a frame of boards round a flat field that lies deeper
        w=k*np.pi/2; u=np.array([np.cos(w),np.sin(w),0]); v=np.array([-u[1],u[0],0]); P=lambda x,z,d:v*x+u*(a+d)+[0,0,z]; i=.026; y0,y1=z0+.05,H-.22
        for q in ((-a,z0,-a+i,z1),(a-i,z0,a,z1),(-a+i,z0,a-i,y0),(-a+i,y1,a-i,z1)): m.quad('trim','detail',[P(q[0],q[1],0),P(q[2],q[1],0),P(q[2],q[3],0),P(q[0],q[3],0)],W)
        e=a-i; g=e-.008; O=[(-e,y0),(e,y0),(e,y1),(-e,y1)]; I=[(-g,y0+.008),(g,y0+.008),(g,y1-.008),(-g,y1-.008)]
        for q in range(4): r=(q+1)%4; m.quad('trim','detail',[P(*O[q],0),P(*O[r],0),P(*I[r],-.010),P(*I[q],-.010)],W)
        m.quad('trim','detail',[P(*q,-.010) for q in I],W)
    return m
def rails():
    """a length of railing: eight balusters between two rails; 0,0 its middle at the floor"""
    m=Mesh(); l=RAIL/2
    for z,pr in ((.085,[(-.030,0),(-.030,.030),(-.022,.040),(.022,.040),(.030,.030),(.030,0)]),(.86,[(-.024,0),(-.032,.018),(-.040,.030),(-.040,.046),(-.026,.060),(0,.064),(.026,.060),(.040,.046),(.040,.030),(.032,.018),(.024,0)])):
        q=pr+[pr[0]]
        for (a,y),(b,w) in zip(q,q[1:]): m.quad('trim','detail',[p(-l,z+y,b) if False else p(-l,z+y,a),p(-l,z+w,b),p(l,z+w,b),p(l,z+y,a)],W)
    for i in range(8):
        x=-l+(i+.5)*RAIL/8; m.box('trim','detail',[x-.016,-.016,.115],[.032,0,0],[0,.032,0],[0,0,.752],W,skip=('z0','z1'))
    return m
WINDOWS=((.9,1.6),(.9,1.5),(.9,1.4),(.64,.85)); GARAGES=(4.88,2.62); DOOR=(.96,2.07); SLIDER=(1.84,2.05)
def name_window(w,h,brick,grid): return f'Window_{round(w*100)}_{round(h*100)}{"_brick" if brick else ""}{"_grid" if grid else ""}'
def catalogue():
    """name -> model"""
    K={name_window(w,h,b,g):window(w,h,b,g) for w,h in WINDOWS for b in (0,1) for g in (0,1)}
    K.update({f'Shutter_{round(h*100)}_{k}':shutter(.38,h+.02,k) for _,h in WINDOWS[:3] for k in (0,1)})
    K.update({f'Door_{k}{"_grand" if g else ""}':door(*DOOR,k,g) for k in ('six','craft','light') for g in (0,1)})
    K.update({f'Garage_{round(w*100)}_{k}{"_lights" if l else ""}':garage(w,2.15,k,l) for w in GARAGES for k,l in (('short',0),('short',1),('long',0),('long',1),('carriage',1))})
    K.update({f'Post_{k}':column(k) for k in ('square','round','taper')},Rail=rails()); K.update(Balcony=balcony(),Slider=slider(*SLIDER),Lamp=lamp(),GableVent=vent()); import life; K.update(life.catalogue()); return {k:m.done() for k,m in K.items()}
if __name__=='__main__':
    K=catalogue(); print(len(K),'pieces',sum(len(e['t']) for g in K.values() for e in g.values()),'triangles'); [print(f'{k:24}',sum(len(e['t']) for e in g.values()),{s:len(e['t']) for s,e in g.items()}) for k,g in K.items()]
