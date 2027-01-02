# The finished house: every board, pane and gutter, from the blocks and a description of its walls. Building frame, metres, z from the base.
# What stands in its openings comes from the shared set (kit.py): here is only the shell, and a list of which piece goes where.
from house import *; from mesh import Mesh; import kit, life
from shapely.geometry import MultiLineString
W4=lambda c:np.r_[np.asarray(c,float)[:3],1.]
class Frame:
    """a wall: t runs to the right as seen from outside, z up, d outwards"""
    def __init__(s,w):
        s.ax=w['axis']; s.o=1-s.ax; s.sg=w['sign']; s.line=w['line']; s.f=1 if ((w['sign']<0) if s.ax==1 else (w['sign']>0)) else -1
        s.N=np.zeros(3); s.N[s.ax]=s.sg; s.T=np.zeros(3); s.T[s.o]=s.f; s.Z=np.array([0,0,1.])
    def p(s,x,z,d=0.):
        x,z,d=np.broadcast_arrays(np.asarray(x,float),z,d); q=np.zeros(x.shape+(3,)); q[...,s.o]=x*s.f; q[...,s.ax]=s.line+s.sg*d; q[...,2]=z; return q
    def poly(s,g): return shapely.transform(g,lambda c:np.c_[c[:,0]*s.f,c[:,1]]) if s.f<0 else g
class Shell(Mesh):
    def __init__(s): super().__init__(); s.kit=[]
    def put(s,name,fr,x,z,trim,paint=(1.,1.,1.),seed=.5,blind=0.,across=1.,up=1.,d=0.):
        """a piece of the set: its foot's middle at x,z on a wall"""
        s.kit.append((name,fr.p(x,z,d),float(np.arctan2(fr.T[1],fr.T[0])),across,up,(*trim[:3],*paint[:3],seed,blind)))
def vbox(m,fr,slot,part,x0,z0,x1,z1,d0,d1,c,back=False):
    """a board on the wall, from depth d0 to d1"""
    if x1-x0<1e-4 or z1-z0<1e-4: return
    A=lambda x,z,d:fr.p(x,z,d); 
    m.quad(slot,part,[A(x0,z0,d1),A(x1,z0,d1),A(x1,z1,d1),A(x0,z1,d1)],c)
    m.quad(slot,part,[A(x0,z0,d0),A(x0,z0,d1),A(x0,z1,d1),A(x0,z1,d0)],c); m.quad(slot,part,[A(x1,z0,d1),A(x1,z0,d0),A(x1,z1,d0),A(x1,z1,d1)],c)
    m.quad(slot,part,[A(x0,z1,d1),A(x1,z1,d1),A(x1,z1,d0),A(x0,z1,d0)],c); m.quad(slot,part,[A(x0,z0,d0),A(x1,z0,d0),A(x1,z0,d1),A(x0,z0,d1)],c)
def reveal(m,fr,slot,part,x0,z0,x1,z1,d0,d1,c,bottom=True):
    """the four inner sides of an opening"""
    A=fr.p; m.quad(slot,part,[A(x0,z0,d1),A(x0,z0,d0),A(x0,z1,d0),A(x0,z1,d1)],c); m.quad(slot,part,[A(x1,z0,d0),A(x1,z0,d1),A(x1,z1,d1),A(x1,z1,d0)],c)
    m.quad(slot,part,[A(x0,z1,d0),A(x1,z1,d0),A(x1,z1,d1),A(x0,z1,d1)],c)
    if bottom: m.quad(slot,part,[A(x0,z0,d1),A(x1,z0,d1),A(x1,z0,d0),A(x0,z0,d0)],c)
def glass(m,fr,x0,z0,x1,z1,d,seed,blind=0.):
    """uv: metres in the pane's own room, colour: a number for the room, how far the blind is down, size of the room"""
    m.add('glass','glass',fr.p([x0,x1,x1,x0],[z0,z0,z1,z1],d),fr.N,[[0,0],[x1-x0,0],[x1-x0,z1-z0],[0,z1-z0]],[seed,blind,min((x1-x0)/4,1),min((z1-z0)/4,1)],[[0,1,2],[0,2,3]])
def hole(m,fr,r,deep,brick,c,back=None,e=.012):
    """the shell closes behind each piece, so nobody looks or flies into the house. Under a casing it stays a finger's breadth away, or the two would flicker"""
    x0,z0,x1,z1=r
    if brick:            # the bricks turn into the opening, their rows go on
        A=fr.p; zero=m.zero; t=-deep
        for x,a,b in ((x0,0.,t),(x1,t,0.)): m.quad('brick','wall',[A(x,z0,a),A(x,z0,b),A(x,z1,b),A(x,z1,a)],c*[.82,.82,.82,1],uv=[[x+a,z0-zero],[x+b,z0-zero],[x+b,z1-zero],[x+a,z1-zero]])
        m.quad('brick','wall',[A(x0,z1,t),A(x1,z1,t),A(x1,z1,0.),A(x0,z1,0.)],c*[.6,.6,.6,1]); m.quad('brick','wall',[A(x0,z0,0.),A(x1,z0,0.),A(x1,z0,t),A(x0,z0,t)],c)
    else: x0,z0,x1,z1=x0-e,z0-e,x1+e,z1+e; reveal(m,fr,'trim','detail',x0,z0,x1,z1,-deep,0.,c)
    if back is None: return x0,z0,x1,z1
    m.quad('paint','detail',[fr.p(x0,z0,-deep),fr.p(x1,z0,-deep),fr.p(x1,z1,-deep),fr.p(x0,z1,-deep)],back)
def soldiers(m,fr,x0,x1,z0,z1,d,c,zero=.0016):
    """bricks on end, side by side: each lies in an even row of the pattern, where no joint cuts it in two"""
    n=max(int(round((x1-x0)/.0677)),1); h=min(z1-z0,.2)
    for i in range(n): a,b=x0+(x1-x0)*i/n,x0+(x1-x0)*(i+1)/n; v=.0677*(2*i+40); m.quad('brick','detail',[fr.p(a,z0,d),fr.p(b,z0,d),fr.p(b,z1,d),fr.p(a,z1,d)],c,uv=[[zero,v],[zero,v+.0677],[zero+h,v+.0677],[zero+h,v]])
def sash_window(m,fr,w,o,st):
    x0,z0,x1,z1=o['r']; brick=o['brick']; seed=o['seed']; bl=o.get('blind',0); x=(x0+x1)/2; W,H=min(kit.WINDOWS,key=lambda q:abs(q[0]-(x1-x0))+abs(q[1]-(z1-z0))); a,u=(x1-x0)/W,(z1-z0)/H
    D=.165 if brick else .125; hole(m,fr,o['r'],D,brick,W4(st['wallc'] if brick else st['trim'])); glass(m,fr,x0-.012,z0-.012,x1+.012,z1+.012,.001-D,seed,bl); m.put(kit.name_window(W,H,brick,st['grid']),fr,x,z0,st['trim'],seed=seed,blind=bl,across=a,up=u)
    if brick:
        c=W4(st['sill']); stone=st.get('stone')
        if stone is not None: vbox(m,fr,'concrete','detail',x0-.10,z0-.14,x1+.10,z0,0,.055,stone)
        else: vbox(m,fr,'brick','detail',x0-.07,z0-.10,x1+.07,z0,0,.040,c); soldiers(m,fr,x0-.07,x1+.07,z0-.10,z0,.0412,c)
        high=next((q for q in (.2032,.155,.11) if g_in(fr,w,x0-.14,z1+q+.03) and g_in(fr,w,x1+.14,z1+q+.03)),0.)       # as tall as the wall has room above
        if high and stone is not None and w['face']>.5: vbox(m,fr,'concrete','detail',x0-.13,z1,x1+.13,z1+high,0,.022,stone)
        elif high: soldiers(m,fr,x0-.0677,x1+.0677,z1,z1+high,.003,W4(st['wallc']))
    life.below_the_window(m,fr,w,o,st['trim'])
    if o.get('shutters') and H>1.: [m.put(f'Shutter_{round(H*100)}_{st["leaf"]}',fr,x+s*((x1-x0)/2+(.03 if brick else .098)+.19),z0-.01,st['trim'],st['shutter'],up=u) for s in (-1,1)]
def door(m,fr,w,o,st):
    x0,z0,x1,z1=o['r']; c=o.get('color') if o.get('color') is not None else st['door']; W,H=kit.DOOR; x=(x0+x1)/2; hole(m,fr,o['r'],.115,False,W4(st['trim']),W4(c))
    under=any(a<x<b for a,b,_,_ in w.get('port',())); room=fr.poly(w['poly']).buffer(-.05).contains(box(x0-.36,z0,x1+.36,z1+.36)) and not any(q is not o and q['r'][0]<x1+.5 and q['r'][2]>x0-.5 and q['r'][1]<z1+.4 for q in w['openings'])
    grand=room and not under and st['grand']; m.put(f'Door_{st["leafs"]}{"_grand" if grand else ""}',fr,x,z0,st['trim'],c,across=(x1-x0)/W,up=(z1-z0)/H)
    if under: vbox(m,fr,'concrete','detail',x0-.32,z0-.5,x1+.32,z0,0,.62,[.86,.85,.82,1.])
    else: stoop(m,fr,w,x,z0)
    if w['face']>.5: life.by_the_door(m,fr,o,under)
    beside(m,fr,w,[x1+(.42 if grand else .34)],z0+1.72)
def stoop(m,fr,w,x,z0):
    """a landing one can stand on, steps down to the lawn, and where there are three or more of them an iron rail on both sides"""
    from hints import ground; import porch
    D,n,g,_=porch.stoop(m.home,fr,x,z0,ground); H=.82; top=[.86,.85,.82,1.]; mat=w['mat'].get('low') or w['mat']; brick=mat['kind']=='brick'; slot,c=('brick',W4(mat['color'])) if brick else ('concrete',[.80,.79,.76,1.]); low=min(g,z0)-.4
    for i in range(n+1):          # the landing first, each step below it; a slab of concrete on each, a finger wider than what carries it
        z=z0-(z0-g)/(n+1)*i; a,b=(0.,D) if i==0 else (D+(i-1)*.3-.02,D+i*.3); vbox(m,fr,slot,'detail',x-H,low,x+H,z-.05,a,b,c); vbox(m,fr,'concrete','detail',x-H-.02,z-.05,x+H+.02,z,a,b+.02,top)
    if z0-g<.5: return
    iron=[.045,.045,.05,1.]; P=lambda s,z,d:fr.p(x+s*(H-.07),z,d); k=D+max(n,1)*.3-.15; zk=z0-(z0-g)/(n+1)*max(n,1)
    for s in (-1,1):
        L=[P(s,z0+.92,.03),P(s,z0+.92,D-.10),P(s,zk+.92,k)]
        for a,b in zip(L,L[1:]): m.tube('metal','detail',a,b,.019,iron,8); d=np.array([0,0,.80]); m.tube('metal','detail',a-d,b-d,.010,iron,6)
        for a,f in ((L[1],z0),(L[2],zk)): m.tube('metal','detail',[a[0],a[1],f-.01],a,.017,iron,8)
        for a,b in zip(L,L[1:]):
            q=max(int(np.linalg.norm((b-a)[:2])/.13),1)
            for j in range(1,q): e=a+(b-a)*j/q; m.tube('metal','detail',e-[0,0,.80],e,.0065,iron,4,cap=False)
def slider(m,fr,w,o,st,e=.012):
    x0,z0,x1,z1=o['r']; W,H=kit.SLIDER; r=hole(m,fr,o['r'],.14,False,W4(st['trim'])); glass(m,fr,*r,-.139,o['seed'],o.get('blind',0)); m.put('Slider',fr,(x0+x1)/2,z0,st['trim'],seed=o['seed'],blind=o.get('blind',0),across=(x1-x0)/W,up=(z1-z0)/H)
def balcony(m,fr,w,o,st):
    slider(m,fr,w,o,st); x0,z0,x1,z1=o['r']; x=(x0+x1)/2; m.put('Balcony',fr,x,z0,st['trim'])
    if 'down' in o: [vbox(m,fr,'trim','detail',q,o['down'],q+.16,z0-.2,kit.DEEP-.18,kit.DEEP-.02,W4(st['trim'])) for q in (x-kit.WIDE/2,x+kit.WIDE/2-.16)]
def garage(m,fr,w,o,st):
    x0,z0,x1,z1=o['r']; c=o.get('color') if o.get('color') is not None else st['gate']; W=min(kit.GARAGES,key=lambda q:abs(q-(x1-x0))); hole(m,fr,o['r'],.15,False,W4(st['trim']),W4(c)); m.put(f'Garage_{round(W*100)}_{st["garage"]}',fr,(x0+x1)/2,z0,st['trim'],c,across=(x1-x0)/W,up=(z1-z0)/2.15)
    vbox(m,fr,'concrete','detail',x0,z0-.25,x1,z0+.006,-.16,.012,[.86,.85,.82,1.])      # the floor comes up to the door
    from hints import ground; D=.75; xs=np.linspace(x0-.05,x1+.05,7); g=ground(m.home.world(fr.p(xs,z0,D))[...,:2])+.003; c=[1.,1.,1.,.5]; X=(x0+x1)/2       # and slopes down to the drive, which seldom lies level along the whole door
    if g.min()<z0+.002 and z0-g.min()<.45:
        ds=np.array([.012,.26,.5,D]); Z=np.array([np.maximum(z0+.006+(g-z0-.006)*(d-.012)/(D-.012),ground(m.home.world(fr.p(xs,z0,d))[...,:2])+.004 if 0<i else -99.) for i,d in enumerate(ds)]); Z=np.minimum(Z,z0+.02)
        for d,e,G,K in zip(ds,ds[1:],Z,Z[1:]):
            for i in range(len(xs)-1): a,b=xs[i],xs[i+1]; m.quad('concrete','detail',[fr.p(a,K[i],e),fr.p(b,K[i+1],e),fr.p(b,G[i+1],d),fr.p(a,G[i],d)],c,uv=[[a-X,1+e],[b-X,1+e],[b-X,1+d],[a-X,1+d]])
        for x,u,k in ((xs[0],g[0],1),(xs[-1],g[-1],-1)): q=[fr.p(x,u-.3,.012),fr.p(x,u-.3,D),fr.p(x,u,D),fr.p(x,z0+.006,.012)]; m.quad('concrete','detail',q if k>0 else q[::-1],c)
    beside(m,fr,w,(x0-.34,x1+.34),z0+1.75); life.by_the_garage(m,fr,w,o,ground)
def beside(m,fr,w,xs,z):
    """a coach lamp, where the wall has room for it"""
    for x in xs:
        if g_in(fr,w,x,z) and not any(q['r'][0]-.26<x<q['r'][2]+.26 and q['r'][1]-.3<z<q['r'][3]+.3 for q in w['openings']): m.put('Lamp',fr,x,z,(1.,1.,1.))
def vents(m,fr,w,st):
    """louvres high in a gable, unless a window sits there"""
    g=fr.poly(w['poly']); x0,z0,x1,z1=g.bounds; t=np.arange(x0+.025,x1,.05); p=t[shapely.contains_xy(g,t,np.full(len(t),z1-.35))]
    if not len(p) or np.ptp(p)>1.6 or z1-w['base']<4.2: return
    x,z=float(p.mean()),z1-1.32; r=(x-.32,z-.12,x+.32,z+.64)
    if g.buffer(-.04).contains(box(*r)) and not any(q['r'][0]<r[2]+.2 and q['r'][2]>r[0]-.2 and q['r'][3]>r[1]-.3 for q in w['openings']): m.put('GableVent',fr,x,z,st['trim'])
def wall_surface(m,fr,poly,openings,mat,base,st):
    """the skin around the openings, boards or bricks"""
    g=fr.poly(poly)
    if openings: g=g.difference(unary_union([box(o['r'][0],o['r'][1],o['r'][2],o['r'][3]) for o in openings]))
    fz=base+st['found']; zero=getattr(m,'zero',0.); U=lambda v,q:np.c_[v[:,0],v[:,1]-zero]       # measured from the ground, or the card keeps too few digits
    f0=g.intersection(box(-BIG,-1e4,BIG,fz)); g1=g.intersection(box(-BIG,fz,BIG,1e4)); F=lambda v:fr.p(v[:,0],v[:,1],0.)
    for q in polys(f0,.002): m.flat('foundation','foundation',q,F,fr.N,[.55,.54,.51,1.],uv=U)
    mz=st.get('split'); hz=mat.get('above'); parts=[(g1,mat)]; over=lambda g,z:g.intersection(box(-BIG,z,BIG,1e4)); under=lambda g,z:g.intersection(box(-BIG,-1e4,BIG,z))
    if mat.get('low') is not None and mz is not None: parts=[(over(g1,mz),mat),(under(g1,mz),mat['low'])]       # below this height another material
    if hz is not None: parts=[(over(g1,hz),mat['high']),*[(under(g,hz),ma) for g,ma in parts]]                  # and another one in the gable
    for top,mz in [(over(g1,z),z) for z in (mz if mat.get('low') is not None else None,hz) if z is not None]:      # a board where one ends and the next begins
        for q in polys(top,.004):
            for ring in (q.exterior,*q.interiors):
                C=np.array(ring.coords)
                for a,b in zip(C[:-1],C[1:]):
                    if abs(a[1]-mz)<1e-4 and abs(b[1]-mz)<1e-4 and abs(a[0]-b[0])>.1: x0,x1=sorted((a[0],b[0])); vbox(m,fr,'trim','detail',x0,mz-.05,x1,mz+.09,0,.034,W4(st['trim'])); m.quad('trim','detail',[fr.p(x0,mz+.09,.034),fr.p(x1,mz+.09,.034),fr.p(x1,mz+.115,.0),fr.p(x0,mz+.115,.0)],W4(st['trim']))
    for gg,ma in parts:
        c=W4(ma['color']); c[3]=dict(shake=.66,batten=.33).get(ma.get('cut'),1.)
        for q in polys(gg,.002): m.flat(ma['kind'],'wall',q,F,fr.N,c,uv=U if ma['kind']!='siding' else lambda v,_:np.c_[v[:,0],v[:,1]-fz])       # the boards are drawn by their material, counted from the foundation
def roof_surface(m,h,st):
    c=W4(st['roof']); bl=h.blocks; pcs=roofs(bl)
    for f in pcs:
        p=bl[f['block']].P[f['plane']]; g=np.array([-p[0],-p[1],1.]); n=g/np.linalg.norm(g); s=np.hypot(p[0],p[1])
        d=np.array([-p[1],p[0]])/s if s>1e-3 else np.array([1.,0]); u=np.array([p[0],p[1]])/s if s>1e-3 else np.array([0,1.]); k=np.sqrt(1+s*s)
        flat=s<.09; m.flat('roofflat' if flat else 'shingle','roof',f['poly'],lambda v:np.c_[v,v@p[:2]+p[2]],n,c if not flat else W4(st.get('flat',[.7,.7,.68])),uv=lambda v,q:np.c_[v@d,v@u*k])
    # ridges and hips: a row of caps; found where two pieces of one block meet and both fall away
    for b_i,b in enumerate(bl):
        for i in range(len(b.P)):
            for j in range(i):
                A=unary_union([f['poly'] for f in pcs if f['block']==b_i and f['plane']==i]); B=unary_union([f['poly'] for f in pcs if f['block']==b_i and f['plane']==j])
                if A.is_empty or B.is_empty: continue
                sh=A.buffer(1e-3).intersection(B.buffer(1e-3))
                if sh.is_empty: continue
                for q in polys(sh,1e-5):
                    r=np.array(q.minimum_rotated_rectangle.exterior.coords)[:4]; e=[np.linalg.norm(r[1]-r[0]),np.linalg.norm(r[2]-r[1])]; k=int(np.argmax(e))
                    if e[k]<.4: continue
                    a=(r[k]+r[(k+3)%4])/2; z=(r[(k+1)%4]+r[(k+2)%4])/2; pa,pb=b.P[i],b.P[j]; a3=np.r_[a,a@pa[:2]+pa[2]]; z3=np.r_[z,z@pa[:2]+pa[2]]
                    if a3[2]>z3[2]: a3,z3=z3,a3
                    d=(z3-a3); L=np.linalg.norm(d); d/=L; n1=np.array([-pa[0],-pa[1],1.]);n1/=np.linalg.norm(n1); n2=np.array([-pb[0],-pb[1],1.]);n2/=np.linalg.norm(n2)
                    s1=np.cross(d,n1); s1*=np.sign(s1[:2]@(np.array([-pa[0],-pa[1]]))) or 1; s2=np.cross(d,n2); s2*=np.sign(s2[:2]@(np.array([-pb[0],-pb[1]]))) or 1; up=(n1+n2); up/=np.linalg.norm(up); t=.019
                    for sd,nn in ((s1,n1),(s2,n2)):      # a strip on either side, its courses drawn by the material
                        T_=lambda Q:Q if np.cross(Q[1]-Q[0],Q[2]-Q[0])@nn>0 else Q[::-1]; Q=[a3+up*t,z3+up*t,z3+sd*.15+nn*t*.7,a3+sd*.15+nn*t*.7]; V=[[0,0],[0,L],[.15,L],[.15,0]]; o=np.cross(Q[1]-Q[0],Q[2]-Q[0])@nn>0
                        m.quad('shingle','roof',Q if o else Q[::-1],c*[.95,.95,.95,1],uv=V if o else V[::-1]); q=[Q[3],Q[2],z3+sd*.155,a3+sd*.155]; out=np.cross(q[1]-q[0],q[2]-q[0])@(sd+nn)>0; m.quad('shingle','roof',q if out else q[::-1],c*[.45,.45,.45,1])
                    for e,g in ((a3,-d),(z3,d)): q=[e+up*t,e+s1*.15+n1*t*.7,e-up*.01,e+s2*.15+n2*t*.7]; m.quad('shingle','roof',q if np.cross(q[1]-q[0],q[2]-q[0])@g>0 else q[::-1],c*[.85,.85,.85,1])
def eaves(m,h,st):
    """fascia, soffit, gutters and downspouts along the free edges of each block"""
    tr=W4(st['trim']); bl=h.blocks; downs=[]
    edge=[[] for b in bl]
    for f in roofs(bl): edge[f['block']].append(f['poly'])
    for bi,b in enumerate(bl):
        if b.kind=='chimney': continue
        for k,(ax,sg) in enumerate(SIDE):
            o=1-ax; line=b.r[k]; iv=[]; e=np.array([[b.r[o],line-sg*.01],[b.r[o+2],line-sg*.01]]); e=LineString(e if ax else e[:,::-1])      # the roof's own edge, as far as there is any roof
            for q in edge[bi]:
                x=q.intersection(e); iv+=[tuple(sorted(np.array(l.coords)[:,o][[0,-1]])) for l in (x.geoms if hasattr(x,'geoms') else [x]) if l.geom_type=='LineString' and l.length>1e-3]
            iv.sort(); one=[]
            for p,q in iv:
                if one and p-one[-1][1]<.02: one[-1][1]=max(one[-1][1],q)
                else: one.append([p,q])
            iv=[(p if p-b.r[o]>.02 else b.r[o],q if b.r[o+2]-q>.02 else b.r[o+2]) for p,q in one if q-p>.06]
            for t0,t1 in iv:
                # break where the roof line bends
                ts=[t0,t1]; a=b.P[:,o]; cc=b.P[:,ax]*line+b.P[:,2]
                for i in range(len(a)):
                    for j in range(i):
                        if abs(a[i]-a[j])>1e-6:
                            t=(cc[j]-cc[i])/(a[i]-a[j])
                            if t0+.01<t<t1-.01 and abs((a[i]*t+cc[i])-np.min(a*t+cc))<1e-6: ts.append(t)
                ts=sorted(set(ts)); fr=Frame(dict(axis=ax,sign=sg,line=line)); ov=b.ov[k]
                for p,q in zip(ts,ts[1:]):
                    zp,zq=[float(np.min(a*t+cc)) for t in (p,q)]; x0,x1=sorted([p*fr.f,q*fr.f]); zl,zr=(zp,zq) if p*fr.f<q*fr.f else (zq,zp); H=.16; level=abs(zl-zr)<.02*(x1-x0)+1e-3
                    m.quad('trim','detail',[fr.p(x0,zl-H-.02,0),fr.p(x1,zr-H-.02,0),fr.p(x1,zr-.012,0),fr.p(x0,zl-.012,0)],tr)
                    m.quad('shingle','roof',[fr.p(x0,zl-.012,.012),fr.p(x1,zr-.012,.012),fr.p(x1,zr,.012),fr.p(x0,zl,.012)],W4(st['roof'])*[.5,.5,.5,1]); m.quad('shingle','roof',[fr.p(x0,zl,.012),fr.p(x1,zr,.012),fr.p(x1,zr,0),fr.p(x0,zl,0)],W4(st['roof'])*[.8,.8,.8,1])
                    d=ov+.02; il,ir=[min(z,float(b.H(fr.p(x,0.,-d)[:2])[0])) for x,z in ((x0+.01,zl),(x1-.01,zr))]; m.quad('trim','detail',[fr.p(x0,il-H-.02,-d),fr.p(x1,ir-H-.02,-d),fr.p(x1,zr-H-.02,0),fr.p(x0,zl-H-.02,0)],tr*[.93,.93,.93,1])   # soffit, seen from below; level, or down with a roof that falls towards the wall
                    for x,z,s in ((x0,zl,-1),(x1,zr,1)):
                        i=(il if s<0 else ir)-z; Q=[fr.p(x,z+i-H-.02,-d),fr.p(x,z-H-.02,0),fr.p(x,z-.01,0),fr.p(x,z+i-.01,-d)]; m.quad('trim','detail',Q if s<0 else Q[::-1],tr)
                    if level and st['gutter'] and x1-x0>.8:
                        z=min(zl,zr)-.025; pr=[(0,z-.11),(.075,z-.11),(.095,z-.06),(.125,z-.02),(.125,z),(.115,z),(.115,z-.02),(.085,z-.06),(.07,z-.1),(.0,z-.1)]
                        for (d0,z0),(d1,z1) in zip(pr,pr[1:]): m.quad('trim','detail',[fr.p(x0,z0,d0),fr.p(x1,z0,d0),fr.p(x1,z1,d1),fr.p(x0,z1,d1)],tr)
                        for x,s in ((x0,-1),(x1,1)):
                            Q=[fr.p(x,z-.11,0),fr.p(x,z-.11,.075),fr.p(x,z,.125),fr.p(x,z,0)]; m.quad('trim','detail',Q if s<0 else Q[::-1],tr)
                        downs.append((fr,x0+.12,z,ov)); 
                        if x1-x0>7: downs.append((fr,x1-.12,z,ov))
    return downs
def downspouts(m,h,downs,panels,st):
    tr=W4(st['trim']); had=[]
    for fr,x,z,ov in downs:
        # only where a wall stands behind it down to the ground
        t=x*fr.f; w=next((w for w in panels if w['axis']==fr.ax and w['sign']==fr.sg and abs(w['line']-(fr.line-fr.sg*ov))<.02 and w['poly'].contains(shapely.Point(t+(.12+ov)*(1 if t<w['poly'].centroid.x else -1),h.base+1))),None)
        if w is None: continue
        q=Frame(w); t=t+(ov+.05)*(1 if t<w['poly'].centroid.x else -1); x=t*q.f
        if any(o['r'][0]-.12<x<o['r'][2]+.12 for o in w.get('openings',[])): continue
        if any(a==(fr.ax,fr.sg) and abs(b-w['line'])<.5 and abs(c-t)<2 for a,b,c in had): continue      # one is enough where two roofs end side by side
        had.append(((fr.ax,fr.sg),w['line'],t))
        vbox(m,q,'trim','detail',x-.04,h.base+.18,x+.04,z-.32,.012,.07,tr); A=q.p
        for (z0,d0),(z1,d1) in (((z-.32,.04),(z-.1,ov+.06)),): 
            for s in (-.04,.04): pass
            m.quad('trim','detail',[A(x-.04,z0,d0+.03),A(x+.04,z0,d0+.03),A(x+.04,z1,d1+.03),A(x-.04,z1,d1+.03)],tr); m.quad('trim','detail',[A(x+.04,z0,d0-.03),A(x-.04,z0,d0-.03),A(x-.04,z1,d1-.03),A(x+.04,z1,d1-.03)],tr)
            m.quad('trim','detail',[A(x-.04,z0,d0-.03),A(x-.04,z0,d0+.03),A(x-.04,z1,d1+.03),A(x-.04,z1,d1-.03)],tr); m.quad('trim','detail',[A(x+.04,z0,d0+.03),A(x+.04,z0,d0-.03),A(x+.04,z1,d1-.03),A(x+.04,z1,d1+.03)],tr)
        m.quad('trim','detail',[A(x-.04,h.base+.04,.3),A(x+.04,h.base+.04,.3),A(x+.04,h.base+.2,.07),A(x-.04,h.base+.2,.07)],tr)
def corners(m,h,panels,st):
    """white boards at the corners of walls with siding"""
    tr=W4(st['trim'])
    for w in panels:
        if w['mat']['kind']!='siding' and 'high' not in w['mat']: continue
        fr=Frame(w); g=fr.poly(w['poly']); c=np.array(g.exterior.coords)
        for a,b in zip(c[:-1],c[1:]):
            if abs(a[0]-b[0])<.01 and abs(a[1]-b[1])>1.2:
                left=g.contains(shapely.Point(a[0]+.05,(a[1]+b[1])/2)); past=shapely.Point((a[0]+(-.08 if left else .08))*fr.f,(a[1]+b[1])/2)
                if any(v is not w and v['axis']==w['axis'] and v['sign']==w['sign'] and abs(v['line']-w['line'])<.15 and v['poly'].contains(past) for v in panels): continue      # the wall goes on there, a hand's breadth further in or out: no corner
                z0,z1=sorted([a[1],b[1]]); z0=max(z0,h.base+st['found'] if w['mat']['kind']=='siding' else w['mat']['above']); x=a[0]
                if z1-z0>.5: vbox(m,fr,'trim','detail',x-(.018 if left else .09),z0,x+(.09 if left else .018),z1,0,.02,tr)
def chimney(m,h,q,panels,st):
    """a boxed flue: up along the wall it stands at, or out of the roof"""
    if q['i'] is not None:
        w=panels[q['i']]; fr=Frame(w); t=q['x']*fr.f; a=np.zeros(2); b=np.zeros(2); a[fr.o],b[fr.o]=t-q['w']/2,t+q['w']/2; a[fr.ax],b[fr.ax]=sorted((fr.line-fr.sg*.02,fr.line+fr.sg*.62)); z0=h.base-.3
    else:
        u=q['w']/2,.42; k=0 if q['s'][0]>=q['s'][1] else 1; d=np.array([u[k],u[1-k]]); a,b=q['m']-d,q['m']+d; z0=min(float(max(c.H(np.array([[x,y]]))[0] for c in h.blocks if c.r[0]<=x<=c.r[2] and c.r[1]<=y<=c.r[3])) if any(c.r[0]<=x<=c.r[2] and c.r[1]<=y<=c.r[3] for c in h.blocks) else h.base+2.5 for x in (a[0],b[0]) for y in (a[1],b[1]))-.15
    top=q['top']-.12; r=(*a,*b); ps=[]
    if top-z0<.5: return
    for k,(ax,sg) in enumerate(SIDE):
        lo=z0
        if q['i'] is not None and ax==fr.ax and sg==-fr.sg: lo=max(z0,top-3.5)    # towards the house only what looks over the roof
        o=1-ax; ps.append(dict(axis=ax,sign=sg,line=float(r[k]),poly=box(r[o],lo,r[o+2],top),mat=q['mat'],openings=[]))
    for w in ps: wall_surface(m,Frame(w),w['poly'],[],w['mat'],h.base if q['i'] is not None else z0-9,st)
    corners(m,h,ps,st); c=[.50,.51,.52,1.]; e=.05; f=Frame(ps[1]); x0,x1=sorted((r[0]*f.f,r[2]*f.f)); D=r[3]-r[1]
    vbox(m,f,'metal','detail',x0-e,top,x1+e,top+.07,-D-e,e,c); mid=np.array([(r[0]+r[2])/2,(r[1]+r[3])/2,top+.05]); m.tube('metal','detail',mid,mid+[0,0,.34],.13,c,14); m.tube('metal','detail',mid+[0,0,.40],mid+[0,0,.45],.21,c,14)
def build(h,spec,seed=0):
    """h: Home-like with blocks and base (z of the ground there); spec: panels with mat and openings, style"""
    rng=np.random.default_rng(seed+5); m=Shell(); m.zero=h.base; m.home=h; st=dict(spec['style']); flats_=any(o['kind']=='balcony' for w in spec['panels'] for o in w['openings'])
    st.update(leaf=int(rng.random()<.35),leafs=str(rng.choice(('six','craft','light'),p=(.45,.30,.25))),grand=bool(rng.random()<.6),garage='short' if flats_ else str(rng.choice(('short','short_lights','long','long_lights','carriage_lights'),p=(.22,.20,.10,.20,.28))),gate=st['trim'])
    q=np.random.default_rng(int(abs(h.base*1000))%99991); st['stone']=[(.84,.80,.71,1.),(.78,.75,.69,1.),(.88,.86,.80,1.)][int(q.integers(3))] if q.random()<.6 else None       # limestone sills and lintels in brick walls, as Kentucky has them
    if 'carriage' in st['garage'] and rng.random()<.45: st['gate']=((.44,.37,.30),(.33,.25,.19),(.62,.58,.52),(.30,.31,.33))[rng.integers(4)]
    for w in spec['panels']:
        fr=Frame(w); ops=w['openings']
        for o in ops:
            mid=(o['r'][1]+o['r'][3])/2; ma=w['mat']; ma=ma['high'] if ma.get('above',1e9)<mid else ma['low'] if ma.get('low') is not None and st.get('split') and mid<st['split'] else ma
            o['brick']=ma['kind']!='siding' and o['kind']=='window'; o['wall']=ma['color']; o.setdefault('seed',rng.random())
        e=lambda o:0. if o['brick'] else .012; wall_surface(m,fr,w['poly'],[dict(r=(o['r'][0]-e(o),o['r'][1]-e(o),o['r'][2]+e(o),o['r'][3]+e(o))) for o in ops],w['mat'],w.get('level',h.base),st)
        for o in ops: {'window':sash_window,'door':door,'garage':garage,'slider':slider,'balcony':balcony}[o['kind']](m,fr,w,o,dict(st,wallc=o['wall'],sill=np.asarray(o['wall'])*.95))
        vents(m,fr,w,st)
    roof_surface(m,h,st); d=eaves(m,h,st); 
    if st['gutter']: downspouts(m,h,d,spec['panels'],st)
    corners(m,h,spec['panels'],st)
    if spec.get('ports'): import porch; porch.build(m,h,spec['ports'],spec['panels'],st,seed)
    for q in spec.get('stacks',()): chimney(m,h,q,spec['panels'],st)
    from hints import ground; life.on_the_side(m,spec['panels'],ground)
    return m.done(),m.kit
def g_in(fr,w,x,z): return fr.poly(w['poly']).buffer(-.12).contains(shapely.Point(x,z))
