# The finished house: every board, pane and gutter, from the blocks and a description of its walls. Building frame, metres, z from the base.
from house import *; from mesh import Mesh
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
def sash_window(m,fr,o,st,rng):
    x0,z0,x1,z1=o['r']; tr=W4(st['trim']); brick=o['brick']; seed=o.get('seed',rng.random()); bl=o.get('blind',0)
    cas=.02 if brick else .085; dep=-.085 if brick else -.045
    if not brick:
        for a in ((x0-cas,z0-.02,x0,z1+.0),(x1,z0-.02,x1+cas,z1+.0)): vbox(m,fr,'trim','detail',*a,0,.026,tr)
        vbox(m,fr,'trim','detail',x0-cas-.02,z1,x1+cas+.02,z1+.12,0,.032,tr); vbox(m,fr,'trim','detail',x0-cas-.03,z0-.055,x1+cas+.03,z0-.0,0,.06,tr)
    else:
        n=max(2,int(round((x1-x0+.12)/.075)));  # a brick sill, on edge
        vbox(m,fr,'brick','detail',x0-.06,z0-.10,x1+.06,z0-.0,0,.045,W4(st['sill']))
    reveal(m,fr,'brick' if brick else 'trim','detail',x0,z0,x1,z1,dep,0,W4(st['wallc']) if brick else tr)
    f=.045; vbox(m,fr,'trim','detail',x0,z0,x0+f,z1,dep-.05,dep+.0,tr); vbox(m,fr,'trim','detail',x1-f,z0,x1,z1,dep-.05,dep,tr); vbox(m,fr,'trim','detail',x0+f,z1-f,x1-f,z1,dep-.05,dep,tr); vbox(m,fr,'trim','detail',x0+f,z0,x1-f,z0+f,dep-.05,dep+.01,tr)
    h=z1-z0; a,b,c,d=x0+f,z0+f,x1-f,z1-f; double=h>1.0 and h>1.05*(x1-x0); mid=(b+d)/2; s=.042
    parts=[(a,mid,c,d,dep-.03,1.),(a,b,c,mid+.02,dep-.055,0.)] if double else [(a,b,c,d,dep-.035,1.)]
    for (q0,r0,q1,r1,dd,up) in parts:
        for e in ((q0,r0,q0+s,r1),(q1-s,r0,q1,r1),(q0+s,r1-s,q1-s,r1),(q0+s,r0,q1-s,r0+s)): vbox(m,fr,'trim','detail',*e,dd-.03,dd,tr)
        g0,h0,g1,h1=q0+s,r0+s,q1-s,r1-s; glass(m,fr,g0,h0,g1,h1,dd-.018,seed,np.clip(bl*2-(0 if up else 1),0,1) if double else bl)
        if st['grid']:
            nx=max(2,int(round((g1-g0)/.27))); ny=max(1,int(round((h1-h0)/.36)))
            for i in range(1,nx): u=g0+(g1-g0)*i/nx; vbox(m,fr,'trim','detail',u-.009,h0,u+.009,h1,dd-.018,dd-.008,tr)
            for j in range(1,ny): v=h0+(h1-h0)*j/ny; vbox(m,fr,'trim','detail',g0,v-.009,g1,v+.009,dd-.018,dd-.008,tr)
    if o.get('shutters'):
        w=max(.28,min(.45,(x1-x0)*.45)); c=W4(st['shutter'])
        for q0 in (x0-cas-.02-w,x1+cas+.02):
            vbox(m,fr,'paint','detail',q0,z0-.02,q0+w,z1+.02,0,.035,c); k=int((z1-z0)/.045)
            for e in range(k): z=z0+.06+(z1-z0-.12)*e/k; m.quad('paint','detail',[fr.p(q0+.05,z,.036),fr.p(q0+w-.05,z,.036),fr.p(q0+w-.05,z+.034,.046),fr.p(q0+.05,z+.034,.046)],c)
def panel(m,fr,x0,z0,x1,z1,d,c,slot='paint',b=.028,h=.012):
    """a raised panel"""
    A=fr.p; O=[(x0,z0),(x1,z0),(x1,z1),(x0,z1)]; I=[(x0+b,z0+b),(x1-b,z0+b),(x1-b,z1-b),(x0+b,z1-b)]
    m.quad(slot,'detail',[A(*q,d+h) for q in I],c)
    for i in range(4): j=(i+1)%4; m.quad(slot,'detail',[A(*O[i],d),A(*O[j],d),A(*I[j],d+h),A(*I[i],d+h)],c)
def door(m,fr,o,st,rng):
    x0,z0,x1,z1=o['r']; tr=W4(st['trim']); c=W4(o.get('color') if o.get('color') is not None else st['door']); dep=-.11
    for a in ((x0-.09,z0,x0,z1),(x1,z0,x1+.09,z1),(x0-.11,z1,x1+.11,z1+.14)): vbox(m,fr,'trim','detail',*a,0,.03,tr)
    reveal(m,fr,'trim','detail',x0,z0,x1,z1,dep,0,tr,True); w=x1-x0; doors=[(x0,x1)]
    if w>1.35 and o['kind']=='door':
        q=.95; side=(w-q)/2
        if side>.2:
            doors=[(x0+side,x1-side)]
            for a,b in ((x0,x0+side),(x1-side,x1)): vbox(m,fr,'trim','detail',a,z0,b,z0+.35,dep-.05,dep+.01,tr); vbox(m,fr,'trim','detail',a,z0+.35,a+.05,z1,dep-.05,dep+.01,tr); vbox(m,fr,'trim','detail',b-.05,z0+.35,b,z1,dep-.05,dep+.01,tr); glass(m,fr,a+.05,z0+.35,b-.05,z1-.05,dep-.01,.3,0)
    for a,b in doors:
        H=z1-z0; m.quad('paint','detail',[fr.p(a,z0,dep),fr.p(b,z0,dep),fr.p(b,z1,dep),fr.p(a,z1,dep)],c); g=.11; mid=(a+b)/2
        lite=o.get('lite',rng.random()<.35)
        rows=[(z0+.22,z0+.95),(z0+1.08,z0+H-.42),(z0+H-.34,z0+H-.12)]
        for ri,(r0,r1) in enumerate(rows):
            for q0,q1 in ((a+g,mid-.045),(mid+.045,b-g)):
                if lite and ri==2: glass(m,fr,q0,r0,q1,r1,dep+.003,.2,0)
                else: panel(m,fr,q0,r0,q1,r1,dep,c)
        kx=b-.065; m.tube('metal','detail',fr.p(kx,z0+.96,dep),fr.p(kx,z0+.96,dep+.055),.028,[.55,.45,.3,1.],10); m.tube('metal','detail',fr.p(kx,z0+1.12,dep),fr.p(kx,z0+1.12,dep+.02),.027,[.55,.45,.3,1.],10)
    vbox(m,fr,'concrete','detail',x0-.12,z0-.17,x1+.12,z0-.0,0,.32,[.62,.61,.58,1.])
def slider(m,fr,o,st,rng):
    x0,z0,x1,z1=o['r']; tr=W4(st['trim']); dep=-.07; reveal(m,fr,'trim','detail',x0,z0,x1,z1,dep,0,tr)
    for a in ((x0-.08,z0,x0,z1),(x1,z0,x1+.08,z1),(x0-.1,z1,x1+.1,z1+.12)): vbox(m,fr,'trim','detail',*a,0,.026,tr)
    n=max(2,int(round((x1-x0)/.95))); w=(x1-x0)/n
    for i in range(n):
        a,b=x0+i*w,x0+(i+1)*w; dd=dep-.03*(i%2)
        for e in ((a,z0,a+.075,z1),(b-.075,z0,b,z1),(a+.075,z1-.08,b-.075,z1),(a+.075,z0,b-.075,z0+.13)): vbox(m,fr,'trim','detail',*e,dd-.04,dd,tr)
        glass(m,fr,a+.075,z0+.13,b-.075,z1-.08,dd-.02,o.get('seed',.5),o.get('blind',0))
def balcony(m,fr,o,st,rng):
    slider(m,fr,o,st,rng); x0,z0,x1,z1=o['r']; tr=W4(st['trim']); a,b,D=x0-.5,x1+.5,1.45; v=lambda *q,d0,d1:vbox(m,fr,'trim','detail',*q,d0,d1,tr,True)
    vbox(m,fr,'concrete','detail',a,z0-.24,b,z0-.03,0,D,W4((.62,.60,.57)),True); lo=o.get('down',z0-.03)
    for x in (a,b-.16): v(x,lo,x+.16,z0+2.62,d0=D-.18,d1=D-.02)
    for z in (z0+.07,z0+1.0):
        v(a+.16,z,b-.16,z+.05,d0=D-.12,d1=D-.06)
        for x in (a+.05,b-.11): v(x,z,x+.06,z+.05,d0=0,d1=D-.18)
    for i in range(1,int((b-a-.32)/.115)): x=a+.16+i*.115; v(x-.01,z0+.12,x+.01,z0+1.0,d0=D-.10,d1=D-.08)
    for x in (a+.08,b-.08):
        for i in range(1,int((D-.18)/.115)): v(x-.01,z0+.12,x+.01,z0+1.0,d0=i*.115-.01,d1=i*.115+.01)
def garage(m,fr,o,st,rng):
    x0,z0,x1,z1=o['r']; tr=W4(st['trim']); c=W4(o.get('color') if o.get('color') is not None else st['trim']); dep=-.16
    for a in ((x0-.10,z0,x0,z1),(x1,z0,x1+.10,z1),(x0-.12,z1,x1+.12,z1+.16)): vbox(m,fr,'trim','detail',*a,0,.03,tr)
    reveal(m,fr,'trim','detail',x0,z0,x1,z1,dep,0,tr,False); R=4; H=(z1-z0)/R; n=max(4,int(round((x1-x0)/.61))); w=(x1-x0)/n
    vbox(m,fr,'concrete','detail',x0,z0-.25,x1,z0+.012,dep-.03,.004,[.62,.61,.58,1.])      # the floor comes up to the door
    for r in range(R):
        a,b=z0+r*H,z0+(r+1)*H; m.quad('paint','detail',[fr.p(x0,a+.006,dep),fr.p(x1,a+.006,dep),fr.p(x1,b-.006,dep),fr.p(x0,b-.006,dep)],c)
        m.quad('paint','detail',[fr.p(x0,b-.006,dep),fr.p(x1,b-.006,dep),fr.p(x1,b,dep-.012),fr.p(x0,b,dep-.012)],c); m.quad('paint','detail',[fr.p(x0,b,dep-.012),fr.p(x1,b,dep-.012),fr.p(x1,b+.006,dep),fr.p(x0,b+.006,dep)],c)
        for i in range(n):
            q0,q1=x0+i*w+.05,x0+(i+1)*w-.05
            if o.get('lites') and r==R-1: vbox(m,fr,'trim','detail',q0-.02,a+.08,q1+.02,b-.08,dep,dep+.012,c); glass(m,fr,q0+.01,a+.11,q1-.01,b-.11,dep+.013,.1,0)
            else: panel(m,fr,q0,a+.07,q1,b-.07,dep,c)
def lamp(m,fr,x,z,c=(.05,.05,.05)):
    c=W4(c); vbox(m,fr,'metal','detail',x-.06,z-.02,x+.06,z+.2,0,.02,c); vbox(m,fr,'metal','detail',x-.012,z+.16,x+.012,z+.185,.02,.14,c)
    for a in (-.07,.058):
        for d in (.06,.19): vbox(m,fr,'metal','detail',x+a,z-.12,x+a+.012,z+.13,d,d+.012,c)
    vbox(m,fr,'metal','detail',x-.08,z+.13,x+.08,z+.15,.05,.212,c); vbox(m,fr,'metal','detail',x-.05,z+.15,x+.05,z+.18,.08,.18,c); vbox(m,fr,'metal','detail',x-.08,z-.14,x+.08,z-.12,.05,.212,c)
    vbox(m,fr,'frost','detail',x-.055,z-.12,x+.055,z+.13,.075,.187,[.9,.85,.7,1.])
def wall_surface(m,fr,poly,openings,mat,base,st):
    """the skin around the openings, boards or bricks"""
    g=fr.poly(poly)
    if openings: g=g.difference(unary_union([box(o['r'][0],o['r'][1],o['r'][2],o['r'][3]) for o in openings]))
    fz=base+st['found']
    f0=g.intersection(box(-BIG,-1e4,BIG,fz)); g1=g.intersection(box(-BIG,fz,BIG,1e4)); F=lambda v:fr.p(v[:,0],v[:,1],0.)
    for q in polys(f0,.002): m.flat('foundation','foundation',q,F,fr.N,[.55,.54,.51,1.])
    mz=st.get('split')      # below this height another material
    parts=[(g1,mat)]
    if mat.get('low') is not None and mz is not None: parts=[(g1.intersection(box(-BIG,mz,BIG,1e4)),mat),(g1.intersection(box(-BIG,-1e4,BIG,mz)),mat['low'])]
    for gg,ma in parts:
        c=W4(ma['color'])
        if ma['kind']!='siding':
            for q in polys(gg,.002): m.flat(ma['kind'],'wall',q,F,fr.N,c)
            continue
        E=.108; 
        for q in polys(gg,.004):
            x0,z0,x1,z1=q.bounds; k0=int(np.floor((z0-fz)/E)); k1=int(np.ceil((z1-fz)/E))
            for k in range(k0,k1):
                a,b=fz+k*E,fz+(k+1)*E
                for s in polys(q.intersection(box(x0-1,a,x1+1,b)),2e-5):
                    # each board leans out at its foot
                    f=lambda v,a=a,b=b:fr.p(v[:,0],v[:,1],.013*(1-(v[:,1]-a)/E)+.001); n=fr.N+fr.Z*.12; m.flat('siding','wall',s,f,n/np.linalg.norm(n),c)
                    lo=[e for e in zip(np.array(s.exterior.coords)[:-1],np.array(s.exterior.coords)[1:]) if abs(e[0][1]-a)<1e-6 and abs(e[1][1]-a)<1e-6]
                    for u,v in lo: u,v=sorted([u[0],v[0]]); m.quad('siding','wall',[fr.p(u,a,0),fr.p(v,a,0),fr.p(v,a,.014),fr.p(u,a,.014)],c)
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
                    s1=np.cross(d,n1); s1*=np.sign(s1[:2]@(np.array([-pa[0],-pa[1]]))) or 1; s2=np.cross(d,n2); s2*=np.sign(s2[:2]@(np.array([-pb[0],-pb[1]]))) or 1; up=(n1+n2); up/=np.linalg.norm(up); K=int(np.ceil(L/.2))
                    for q_ in range(K):
                        u0,u1=q_*L/K,min((q_+1.0)*L/K+.0,L); l0=.022; l1=.008
                        for sd,nn in ((s1,n1),(s2,n2)):
                            Q=[a3+d*u0+up*l0,a3+d*u1+up*l1,a3+d*u1+sd*.15+nn*l1*.6,a3+d*u0+sd*.15+nn*l0*.8]
                            if np.cross(Q[1]-Q[0],Q[2]-Q[0])@nn<0: Q=[Q[0],Q[3],Q[2],Q[1]]
                            m.quad('shingle','roof',Q,c*[.93,.93,.93,1]); 
                        Q=[a3+d*u0+up*l0,a3+d*u0+s1*.15+n1*l0*.8,a3+d*u0+s1*.15,a3+d*u0]; m.quad('shingle','roof',Q,c*[.6,.6,.6,1]); Q=[a3+d*u0+up*l0,a3+d*u0,a3+d*u0+s2*.15,a3+d*u0+s2*.15+n2*l0*.8]; m.quad('shingle','roof',Q,c*[.6,.6,.6,1])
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
        if w['mat']['kind']!='siding': continue
        fr=Frame(w); g=fr.poly(w['poly']); c=np.array(g.exterior.coords)
        for a,b in zip(c[:-1],c[1:]):
            if abs(a[0]-b[0])<.01 and abs(a[1]-b[1])>1.2:
                left=g.contains(shapely.Point(a[0]+.05,(a[1]+b[1])/2)); z0,z1=sorted([a[1],b[1]]); z0=max(z0,h.base+st['found']); x=a[0]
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
    rng=np.random.default_rng(seed); m=Mesh(); st=spec['style']
    for w in spec['panels']:
        fr=Frame(w); ops=w['openings']; wall_surface(m,fr,w['poly'],ops,w['mat'],w.get('level',h.base),st)
        for o in ops:
            lowm=w['mat'].get('low') if (w['mat'].get('low') is not None and st.get('split') and (o['r'][1]+o['r'][3])/2<st['split']) else w['mat']
            o['brick']=lowm['kind']!='siding'; s2=dict(st,wallc=lowm['color'],sill=np.asarray(lowm['color'])*.95)
            {'window':sash_window,'door':door,'garage':garage,'slider':slider,'balcony':balcony}[o['kind']](m,fr,o,s2,rng)
            if o['kind']=='garage': [lamp(m,fr,x,o['r'][1]+1.75) for x in ((o['r'][0]-.32),(o['r'][2]+.32)) if g_in(fr,w,x,o['r'][1]+1.75)]
    roof_surface(m,h,st); d=eaves(m,h,st); 
    if st['gutter']: downspouts(m,h,d,spec['panels'],st)
    corners(m,h,spec['panels'],st)
    if spec.get('ports'): import porch; porch.build(m,h,spec['ports'],spec['panels'],st,seed)
    for q in spec.get('stacks',()): chimney(m,h,q,spec['panels'],st)
    return m.done()
def g_in(fr,w,x,z): return fr.poly(w['poly']).buffer(-.12).contains(shapely.Point(x,z))
