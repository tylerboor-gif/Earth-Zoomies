# Porches. The laser sees a low roof beside a house and nothing below it. From that follow the ceiling, the beam, the posts, the floor and its steps, and where the front door is.
from house import *; from mesh import Mesh
def stoop(h,fr,x,z0,ground,deep=0.):
    """what lies before a front door: how deep its landing is (under a porch: the porch's floor), how many steps lead down from there, how high the ground is at their foot, and how far all of it reaches"""
    G=lambda u:float(ground(h.world(np.array([[*fr.p(x,0.,u)[:2],0.]]))[:,:2])[0])
    D=deep+.14 if deep else 1.2 if z0-G(1.4)>.22 else .8
    n=int(np.clip(np.ceil((z0-G(D+.5))/.18-.15)-1,0,7)); g=G(D+n*.3+.15); n=int(np.clip(np.ceil((z0-g)/.18-.15)-1,0,7)); return D,n,g,D+n*.3
ROOM=2.48      # m from the ground before a wall to the ceiling, or no door fits below
def reach(blocks):
    """a porch goes up to the wall, although the laser lost its roof below the eaves of the house"""
    H=[b for b in blocks if b.kind=='house']
    for b in blocks:
        if b.kind!='porch': continue
        for k,(ax,sg) in enumerate(SIDE):
            o=1-ax; g=[(c.w[(k+2)%4]-b.r[k])*sg for c in H if min(b.r[o+2],c.w[o+2])-max(b.r[o],c.w[o])>.5*(b.r[o+2]-b.r[o])]; g=[x for x in g if 0<x<.75]
            if g: b.r[k]+=sg*(min(g)+.02); b.ov=b.ov.copy(); b.ov[k]=0.
        b.set()
    # what stands alone beside the house: a shed when it is as wide as one, else a hedge or a car the laser took for a roof
    U=unary_union([b.W for b in H])
    for b in list(blocks):
        if b.kind=='porch' and b.W.intersection(U).area>.5*b.W.area: b.kind='house'        # a dormer, it has walls
        if b.kind=='porch' and H and U.distance(b.W)>.6 and not any(c is not b and c.kind=='porch' and c.W.distance(b.W)<.3 for c in blocks):
            if min(b.r[2]-b.r[0],b.r[3]-b.r[1])>2. and np.hypot(*b.P[:,:2].T).max()<1.1: b.kind='house'
            else: blocks.remove(b)
def find(h,ground):
    """list of dict(b which block, A its floor, free sides (k,t0,t1), z ceiling, deep, g the ground there). Lifts a roof that lies too low for a door"""
    U=unary_union([b.W for b in h.blocks if b.kind=='house']); P=[b for b in h.blocks if b.kind=='porch']; out=[]; drop=[]
    if U.is_empty: return out
    for i,b in enumerate(h.blocks):
        if b.kind!='porch': continue
        A=max(polys(b.W.difference(U)),key=lambda q:q.area,default=None)
        if A is not None and U.distance(A)>.6: drop.append(i)
        if A is None or A.area<.6 or U.distance(A)>.6: continue
        rest=unary_union([U,*[q.R for q in P if q is not b]]); free=[]; eave=[]
        for k,(ax,sg) in enumerate(SIDE):
            o=1-ax; t=np.arange(b.w[o]+.025,b.w[o+2],.05); q=np.zeros((len(t),2)); q[:,o]=t
            if not len(t): continue
            q[:,ax]=b.w[k]+sg*.06; on=~shapely.contains_xy(rest,*q.T); q[:,ax]=b.w[k]-sg*.06; on&=~shapely.contains_xy(U,*q.T); q[:,ax]=b.r[k]-sg*.01; z=b.H(q); e=np.flatnonzero(np.diff(np.r_[0,on.astype(int),0])).reshape(-1,2)
            for a,c in e:
                if (c-a)*.05>.3: free.append((k,float(t[a]-.025),float(t[c-1]+.025))); eave.append(float(z[a:c].min()))
        if not free: continue
        g=ground(h.world(np.array([[*A.centroid.coords[0],0.],*[[x,y,0.] for x,y in A.exterior.coords]]))[:,:2]); g=float(np.median(g)); g=h.base if abs(g-h.base)<.3 else g; z=min(eave)-.18; up=g+ROOM-z
        if 0<up<.6: b.P[:,2]+=up; z+=up
        elif up>=.6: drop.append(i); continue       # nobody could stand below it: a hedge, a grill, a parked trailer
        out.append(dict(b=i,A=A,free=free,z=z,deep=max(U.distance(shapely.Point(p)) for p in A.exterior.coords),g=g))
    if drop: h.blocks=[b for i,b in enumerate(h.blocks) if i not in drop]; return find(h,ground)
    return out
def before(ports,h,fr,w):
    """the porches in front of a wall: x0, x1 seen from outside, ceiling, top of the roof where it meets the wall"""
    out=[]; x0,_,x1,_=fr.poly(w['poly']).bounds
    for p in ports:
        b=h.blocks[p['b']]; ax,o=fr.ax,fr.o
        if not(b.w[ax]-.15<=fr.line<=b.w[ax+2]+.15) or ((b.w[ax]+b.w[ax+2])/2-fr.line)*fr.sg<0: continue
        a,c=sorted((b.w[o]*fr.f,b.w[o+2]*fr.f)); a,c=max(a,x0),min(c,x1)
        if c-a<.5: continue
        t=np.linspace(a,c,7)*fr.f; q=np.zeros((7,2)); q[:,o]=t; q[:,ax]=fr.line+fr.sg*.01; out.append((float(a),float(c),p['z'],float(b.H(q).max())))
    return out
def build(m,h,ports,panels,st,seed):
    from build_house import Frame,vbox,W4,wall_surface; from hints import ground
    import kit as kit, life; rng=np.random.default_rng(seed+77); tr=W4(st['trim']); kind=int(rng.choice(4,p=[.5,.25,.1,.15])); U=unary_union([b.W for b in h.blocks if b.kind=='house']); G=lambda q:ground(h.world(np.c_[np.atleast_2d(q),np.zeros(len(np.atleast_2d(q)))])[:,:2]); stone=[.86,.85,.82,1.]; h.steps=[]
    brick=next((w['mat'].get('low') or w['mat'] for w in panels if (w['mat'].get('low') or w['mat'])['kind']=='brick'),None)
    if kind>1 and brick is None: kind=0
    wants=rng.random()<.3
    r2=life.lot(h,3); blooms=life.one(r2,life.BLOOM) if r2.random()<.34 else None
    side=next(({k:v for k,v in w['mat'].items() if k not in ('high','above')} for w in panels if w['mat']['kind']=='siding'),dict(kind='siding',color=st['trim']))
    for p in ports:
        b=h.blocks[p['b']]; A=p['A']; zc=p['z']; near=A.buffer(.2); O=[]
        for w in panels:
            fr=Frame(w)
            for o in w['openings']:
                if o['kind'] in('door','slider','garage'):
                    c=np.zeros(2); c[fr.o]=(o['r'][0]+o['r'][2])/2*fr.f; c[fr.ax]=fr.line+fr.sg*.3
                    if near.contains(shapely.Point(c)): O.append((o,fr,c))
        cars=[q for q in O if q[0]['kind']=='garage']; doors=[q for q in O if q[0]['kind']!='garage']; doors.sort(key=lambda q:q[0]['kind']!='door')
        edge=np.array([[x,y] for x,y in A.buffer(.35,join_style=2).exterior.coords]+[[*A.centroid.coords[0]]]); gs=G(edge); med=float(np.median(gs)); top=None
        if not cars and p['deep']>.6:
            top=med+.12 if not doors else doors[0][0]['r'][1]-.02
            if top-med>1.3 or top-med<-.4: top=med+.12
            top=max(top,float(np.percentile(gs,80))+.03); lo=float(gs.min())-.35; F=A.buffer(.14,join_style=2).difference(U.buffer(-.02))
            for q in polys(F,.2):
                q=shapely.geometry.polygon.orient(q.simplify(.01)); m.flat('concrete','detail',q,lambda v:np.c_[v,np.full(len(v),top)],[0,0,1.],stone); c=np.array(q.exterior.coords)
                for u,v in zip(c[:-1],c[1:]):
                    if U.distance(shapely.Point((u+v)/2))<.03: continue
                    m.quad('concrete','detail',[[*u,lo],[*v,lo],[*v,top],[*u,top]],[.80,.79,.76,1.])
            # steps straight out from the door, where the floor lies high
            if doors: fd,cd=doors[0][1],doors[0][2]
            else:
                k,t0,t1=max(p['free'],key=lambda f:f[2]-f[1]); ax,sg=SIDE[k]; fd=Frame(dict(axis=ax,sign=sg,line=b.w[k])); cd=np.zeros(2); cd[1-ax]=(t0+t1)/2
            k=[i for i,(ax,sg) in enumerate(SIDE) if ax==fd.ax and sg==fd.sg][0]; run=[f for f in p['free'] if f[0]==k]
            if run:
                t=cd[fd.o]; _,t0,t1=min(run,key=lambda f:abs(np.clip(t,f[1],f[2])-t)); wide=min(1.5,t1-t0-.1); t=np.clip(t,t0+wide/2,t1-wide/2); fs=Frame(dict(axis=fd.ax,sign=fd.sg,line=b.w[k]+fd.sg*.14)); x=t*fs.f; out=G(fs.p(x,0.,.5)[None,:2])[0]; n=int(np.ceil((top-out)/.18-.15))-1
                h.steps.append(fs.p(x,0.,.5)[:2])
                for i in range(min(n,7)): vbox(m,fs,'concrete','detail',x-wide/2,out-.4,x+wide/2,top-(top-out)/(n+1)*(i+1),i*.3,(i+1)*.3,stone)
            life.on_the_porch(m,panels,near,zc,top,p['deep'],seed)
        floor=top if top is not None else med
        m.flat('trim','detail',A,lambda v:np.c_[v,np.full(len(v),zc)],[0,0,-1.],tr*[.97,.97,.97,1]); bh=float(np.clip(zc-floor-2.18,.1,.26)); zb=zc-bh; spots=[]
        for k,t0,t1 in p['free']:
            ax,sg=SIDE[k]; fr=Frame(dict(axis=ax,sign=sg,line=b.w[k])); x0,x1=sorted((t0*fr.f,t1*fr.f)); vbox(m,fr,'trim','detail',x0,zb,x1,zc+.01,-.16,0.,tr); m.quad('trim','detail',[fr.p(x1,zb,-.16),fr.p(x0,zb,-.16),fr.p(x0,zc,-.16),fr.p(x1,zc,-.16)],tr)
            q=profile(b,ax,b.w[k],zc,b.w)             # the gable over the beam
            if q is not None:
                q=shapely.transform(q,lambda c:np.c_[c[:,0],np.where(c[:,1]>zc+1e-6,np.maximum(c[:,1]-.15,zc),c[:,1])]).buffer(0).intersection(box(t0,-1e4,t1,1e4))
                for g in polys(q,.1):
                    if g.bounds[3]-g.bounds[1]>.2: wall_surface(m,fr,g,[],side,-1e3,dict(st,split=None))
            if p['deep']<.85: continue
            n=max(int(np.ceil((x1-x0)/3.3)),1); xs=[x0+.09,*(x0+(x1-x0)*i/n for i in range(1,n)),x1-.09]
            for o,f,_ in O:                           # nobody stands a post before a door
                if f.ax!=fr.ax or f.sg!=fr.sg: continue
                a,c=o['r'][0]-.15,o['r'][2]+.15; hit=[x for x in xs if a<x<c]
                xs=[x for x in xs if not a<x<c]+([x for x in (a-.05,c+.05) if x0+.5<x<x1-.5] if hit and o['kind']!='garage' else [])
            if blooms is not None and zb-floor>2.05:      # a basket in the middle of each bay that nobody walks through
                for u,v in zip(sorted(xs),sorted(xs)[1:]):
                    c=fr.p((u+v)/2,0.,-.08)[:2]
                    if v-u>1.3 and not any(np.hypot(*(c-q))<1.15 for q in h.steps) and not any(o['r'][0]-.25<(u+v)/2<o['r'][2]+.25 for o,f,_ in O if f.ax==fr.ax and f.sg==fr.sg): m.put('Basket',fr,(u+v)/2,zb,(1.,1.,1.),blooms,d=-.08)
            for x in xs:
                s=fr.p(x,0.,-.09)[:2]
                if U.distance(shapely.Point(s))<.3 or any(np.hypot(*(s-q))<.9 for q in spots): continue
                if any(o['kind']=='garage' and o['r'][0]-.1<s[f.o]*f.f<o['r'][2]+.1 and 0<(s[f.ax]-f.line)*f.sg<7 for o,f,_ in O): continue      # nor before a garage, also where two beams meet
                spots.append(s)
        for s in spots:
            z0=(top if top is not None else float(G(s)[0])-.15); e=np.eye(3)
            def block(slot,a,z,zz,c): m.box(slot,'detail',[s[0]-a,s[1]-a,z],e[0]*2*a,e[1]*2*a,e[2]*(zz-z),c)
            up=z0
            if kind==3: up=z0+.85; block('brick',.2,z0,up,W4(brick['color'])); block('concrete',.235,up,up+.06,stone); up+=.06
            if kind==2: block('brick',.17,z0,zb,W4(brick['color'])); continue
            n,H=(('Post_square',kit.POST),('Post_round',kit.POST),None,('Post_taper',kit.TAPER))[kind]; m.kit.append((n,np.array([*s,up]),0.,1.,(zb-up)/H,(*st['trim'][:3],1.,1.,1.,.5,0.)))
        # a railing between the posts, always where the floor lies high, now and then elsewhere; open at the steps and before doors
        if top is None or kind==2 or not (top-float(gs.min())>.55 or wants): continue
        for k,t0,t1 in p['free']:
            ax,sg=SIDE[k]; fr=Frame(dict(axis=ax,sign=sg,line=b.w[k])); on=sorted(float(s[fr.o]*fr.f) for s in spots if abs(s[fr.ax]-(fr.line-fr.sg*.09))<.02); ends=sorted((t0*fr.f,t1*fr.f)); wall=[e for e in ends if U.distance(shapely.Point(fr.p(e,0.,-.09)[:2]))<.35]; on=sorted(on+[e+(.0 if e==ends[0] else -.0) for e in wall])
            for x0,x1 in zip(on,on[1:]):
                a=x0+(.0 if x0 in wall else .1 if kind<3 else .2); c=x1-(.0 if x1 in wall else .1 if kind<3 else .2); q=[g for g in h.steps if abs(g[fr.ax]-fr.line)<1.2 and a-.5<g[fr.o]*fr.f<c+.5]
                if c-a<.5 or q or any(f.ax==fr.ax and f.sg==fr.sg and o['r'][0]<c and o['r'][2]>a and o['kind']=='garage' for o,f,_ in O): continue
                n=max(int(round((c-a)/kit.RAIL)),1); w=(c-a)/n
                for j in range(n): m.put('Rail',fr,a+w*(j+.5),top,st['trim'],across=w/kit.RAIL,d=-.09)
