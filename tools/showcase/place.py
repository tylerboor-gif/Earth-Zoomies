# Where the copies stand: trees and shrubs, fences, mailboxes, lamps, coolers, vents. Rows for layout.bin, in the plugin's own axes
from facade import *; import pack, trees, props, geopandas as gpd; from s10_ground import at; from scipy.spatial import cKDTree
ALT=305.
def rows(P,z,turn,lean,sx,sz):
    """P: metres in the photo's grid, turn: radians counter-clockwise from east in that grid"""
    P=np.asarray(P,float).reshape(-1,2)@pack.TE.T; n=len(P); f=lambda v:np.broadcast_to(np.asarray(v,float),(n,)); return np.c_[P[:,0]*100,-P[:,1]*100,(f(z)-ALT)*100,-np.degrees(f(turn)+pack.TURN),f(lean),f(sx),f(sz)]
def pick(u,**share):
    """u from 0 to 1: one of the names, by their shares"""
    w=np.cumsum(list(share.values())); return list(share)[int(np.searchsorted(w,u*w[-1],'right').clip(0,len(w)-1))]
def aside(F,P,m):
    """What the scan saw over a street stands beside it: the nearest spot off the street, m metres from its edge, and how far in it was."""
    street=F['road']|F['deck'] if 'deck' in F else F['road']; i,j=((P[:,0]+EXT)*4).astype(int).clip(0,N25-1),((EXT-P[:,1])*4).astype(int).clip(0,N25-1)
    dt,lb=cv2.distanceTransformWithLabels(street.astype(np.uint8),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL); q=np.zeros((lb.max()+1,2)); b,a=np.nonzero(~street); q[lb[b,a]]=np.c_[(a+.5)*.25-EXT,EXT-(b+.5)*.25]; on=street[j,i]; e=q[lb[j,i]]-P
    return np.where(on[:,None],P+e*(1+m/np.maximum(np.hypot(*e.T),.25))[:,None],P),np.where(on,dt[j,i]*.25,0.)
def flora(G,rng,F,soil,Z):
    T=dict(np.load(O+'peaks.npz')); T['near']=at(Z['near'],np.c_[T['x'],T['y']]); x,y,h,a=T['x'],T['y'],T['h'],T['area']; r=np.sqrt(a/np.pi)*1.18; ever=(T['shut']>.70)&(T['green']>.042)
    ok=(h>1.9)&inside(x,y)&(T['near']>.7)&~T['water']&(T['hits']>=3)&~(T['paved']&((h<3.2)|(a<3.2)))&~((h>6)&(a<1.6))&~((h>3.)&(a<1.0)); pole=(a<2.6)&(h>6.2)&(h<10.5)&(T['near']>4)&(T['dens']<.25)&~ok
    fits=T['near']>.42*r; ok&=fits; r=np.minimum(r,T['near']+.5); P=np.c_[x,y]; P,deep=aside(F,P,.6)
    # a crown over the street belongs to a trunk beside it; one right in the middle was a truck
    ok&=~(deep>np.clip(r*.8,.6,3.)); ok&=at(Z['near'],P)>.7
    P=P[ok]; h,r,ever,wood=h[ok],r[ok],ever[ok],T['dens'][ok]>.42; n=len(P); u=rng.random(n); near=at(F['dR'],P); close=T['near'][ok]
    kind=np.empty(n,object); SP=trees.SPECIES
    for i in range(n):
        home=close[i]<40                       # garden trees stand in gardens
        wide=r[i]/h[i]                          # the scan tells a spreading crown from a slim one, and that says most about the kind
        if ever[i]: k='pine' if (wide>.34 and h[i]>6) else 'spruce_a' if h[i]<9.5 else 'spruce_b'
        elif h[i]<4.2: k='plum' if u[i]<.24 and home else 'crab'
        elif wood[i] or h[i]>15: k=pick(u[i],tall_a=3,tall_b=3,tall_c=3,oak_b=1,maple_b=2)
        elif wide<.24: k=pick(u[i],column=5,linden=3,pear_a=2)
        elif wide>.47: k=pick(u[i],oak_b=5,maple_b=2,locust=3)
        elif near[i]<5: k=pick(u[i],pear_a=3,pear_b=2,maple_a=2,maple_c=2,linden=2,locust=1,crimson=1.3*home)
        else: k=pick(u[i],maple_a=2.5,maple_b=2,maple_c=2.5,oak_a=2.5,oak_b=1.5,linden=1.5,locust=1.5,pear_b=1,crimson=1.5*home)
        kind[i]=k
    z=at(soil,P)-.03
    for k in sorted(set(kind)):
        j=np.flatnonzero(kind==k); sp=SP[k]; sz=np.clip(h[j]*1.04/sp['h'],.32,1.9); sx=np.clip(r[j]/sp['r'],.45*sz,1.35*sz); G.append((k,'tree',0.,rows(P[j],z[j],rng.uniform(0,6.28,len(j)),rng.normal(0,1.2,len(j)),sx,sz),np.c_[rng.uniform(.72,1.22,len(j)),rng.random(len(j))]))
    j=np.flatnonzero(~wood&(h<15)&(at(F['dR'],P)>.75)&(at(F['dC'],P)>.6)&(T['near'][ok]>1.1)&(rng.random(n)<.82)); G.append(('Mulch','prop',90.,rows(P[j],z[j]+.035,rng.uniform(0,6.28,len(j)),0,np.clip(r[j]/3.,.55,1.25),1.),None)); print('rings of mulch',len(j))
    print('trees',{k:int((kind==k).sum()) for k in sorted(set(kind))}); return P,r,np.c_[x,y][pole],T
def green(G,rng,F,soil,Z,H,TP):
    """shrubs along the walls: where the laser saw something low, and by habit along the front"""
    S=[]; low=Z['veg']; tt=cKDTree(TP) if len(TP) else None
    beds=pickle.load(open(O+'beds.pkl','rb')) if os.path.exists(O+'beds.pkl') else []; done={b[4] for b in beds}
    for _,B,E,D,_ in beds:            # a planted bed: shrubs below the windows, lower ones before them, and now and then a tall one at the corner
        B=B.buffer(-.22); shapely.prepare(B); tall=rng.random()<.45
        for p,q,n in E:
            L=np.linalg.norm(q-p); d=(q-p)/L
            for off,a,b,share,hi in ((.78,1.,1.45,.92,(.6,.95)),(D-.48,.75,1.15,.8 if D>1.6 else 0.,(.3,.48))):
                s=rng.uniform(-.5,.4)
                while s<L+.6:
                    w=p+d*s+n*(off+rng.uniform(-.09,.09))
                    if inside(w[0],w[1]) and rng.random()<share and shapely.contains_xy(B,*w): v=at(low,w[None])[0]; end=(s<.3 or s>L-.3) and tall and off<1; S.append((*w,min(v,1.15) if .3<v<1.7 and off<1 else rng.uniform(1.3,1.7) if end else rng.uniform(*hi),1.))
                    s+=rng.uniform(a,b)
    for h,fr in H:
        if not h.blocks: continue
        U=unary_union([b.R for b in h.blocks]); 
        for q in polys(U,4):
            c=np.array(q.exterior.coords)
            for a,b in zip(c[:-1],c[1:]):
                L=np.linalg.norm(b-a)
                if L<1.6: continue
                d=(b-a)/L; nn=np.array([d[1],-d[0]])
                if q.contains(shapely.Point((a+b)/2+nn*.2)): nn=-nn
                f=float(nn@fr); s=.7
                if f>.7 and tuple(np.round(h.c,2)) in done: continue
                while s<L-.5:
                    step=rng.uniform(.95,1.5); p=a+d*s+nn*rng.uniform(.75,1.0); w=h.M@p+h.c; v=at(low,w[None])[0]; p2=dict(front=.72,side=.12)['front' if f>.7 else 'side']
                    if abs(w).max()<EXT-2 and at(F['dR'],w[None])[0]>.8 and at(F['dC'],w[None])[0]>.55 and ((.3<v<2.) or (v<=.3 and rng.random()<p2)) and not any(np.hypot(*(p-q_))<1.5 for q_ in getattr(h,'steps',())): S.append((*w,min(v,1.15 if f>.7 else 2.) if v>.3 else rng.uniform(.5,.95),f)); 
                    s+=step
    S=np.array(S); i=(S[:,2]<2.2)&((S[:,2]>.25)); S=S[i]; k=np.where(S[:,2]>1.25,'bush',np.where(S[:,2]>.85,'yew',np.where(rng.random(len(S))<.62,'box','low')))
    T=dict(np.load(O+'peaks.npz')); j=(T['h']>.9)&(T['h']<=1.9)&(T['near']>1.6)&~T['paved']&~T['water']&(T['area']>.6)&(T['hits']>=3)&inside(T['x'],T['y']); S2=np.c_[T['x'][j],T['y'][j],T['h'][j],0*T['h'][j]]; S=np.r_[S,S2]; k=np.r_[k,np.where(S2[:,2]>1.35,'bush','yew')]
    # nobody squeezes past a shrub to the front door, and none hangs over a walk: it is kept smaller there, or there is none
    W=pickle.load(open(O+'ways.pkl','rb')) if os.path.exists(O+'ways.pkl') else []; free=at(F['dC'],S[:,:2])+.12
    if W: q,d=shapely.STRtree(W).query_nearest(shapely.points(S[:,:2]),return_distance=True,all_matches=False); free[q[0]]=np.minimum(free[q[0]],d)
    wide=np.array([trees.SHRUBS[q]['r']*np.clip(v/trees.SHRUBS[q]['h'],.6,1.5) for q,v in zip(k,S[:,2])]); fit=np.clip(free/(.85*wide),0,1); ok=(fit>.62)&(fit*S[:,2]>=.6*.62*np.array([trees.SHRUBS[q]['h'] for q in k])); print('shrubs smaller beside a way',int((ok&(fit<1)).sum()),'none',int((~ok).sum())); S[:,2]*=fit; S,k=S[ok],k[ok]; z=at(soil,S[:,:2])-.03
    for q in ('box','yew','bush','low'):
        m=np.flatnonzero(k==q); sp=trees.SHRUBS[q]; sz=np.clip(S[m,2]/sp['h'],.45,1.5); G.append((q,'tree',0.,rows(S[m,:2],z[m],rng.uniform(0,6.28,len(m)),0,sz*rng.uniform(.85,1.15,len(m)),sz),np.c_[rng.uniform(.8,1.2,len(m)),rng.random(len(m))]))
    print('shrubs',{q:int((k==q).sum()) for q in set(k)})
def clear(G):
    """no shrub grows through the cooler beside a house"""
    C=next((g[3] for g in G if g[0]=='Cooler'),None)
    if C is None or not len(C): return
    t=cKDTree(np.asarray(C)[:,:2])
    for i,g in enumerate(G):
        if g[0] in trees.SHRUBS and len(g[3]): R=np.asarray(g[3]); ok=t.query(R[:,:2])[0]>45+80*trees.SHRUBS[g[0]]['r']*R[:,5]; G[i]=(*g[:3],R[ok],None if g[4] is None else np.asarray(g[4])[ok])
def joined(L,Z,F):
    """pieces of one line become one, ends run on to the next fence or wall, and what stays short and alone was no fence"""
    L=[dict(f,a=np.array(f['a'],float),b=np.array(f['b'],float),n=np.linalg.norm(np.array(f['b'])-f['a'])) for f in L]; L=[f for f in L if f['n']>1.2]
    while True:
        L.sort(key=lambda f:-f['n']); done=False; used=set(); out=[]
        T=cKDTree(np.array([(f['a']+f['b'])/2 for f in L]))
        for i,f in enumerate(L):
            if i in used: continue
            d=(f['b']-f['a'])/f['n']; o=np.array([-d[1],d[0]])
            for j in T.query_ball_point((f['a']+f['b'])/2,45):
                g=L[j]
                if j<=i or j in used: continue
                e=(g['b']-g['a'])/g['n']
                if abs(e@d)<.985: continue
                u=sorted([(g['a']-f['a'])@d,(g['b']-f['a'])@d]); gap=max(u[0]-f['n'],-u[1]); v=max(abs((g['a']-f['a'])@o),abs((g['b']-f['a'])@o))
                if gap>7.5 or v>.75: continue
                p=f['a']+d*np.linspace(min(f['n'],u[1]) if u[0]>f['n'] else 0,max(u[0],0),9)[:,None] if gap>0 else None
                if p is not None and (at(F['conc'].astype(np.float32),p).max()>.5 or at(F['road'].astype(np.float32),p).max()>.5): continue
                w=f['n']+g['n']; lo,hi=min(0,u[0]),max(f['n'],u[1]); f=dict(f,a=f['a']+d*lo,b=f['a']+d*hi,n=hi-lo,h=(f['h']*f['n']+g['h']*g['n'])/w,dens=(f['dens']*f['n']+g['dens']*g['n'])/w); used.add(j); done=True
            out.append(f)
        L=out
        if not done: break
    G=[shapely.LineString([f['a'],f['b']]) for f in L]; T=shapely.STRtree(G); keep=[]
    for i,f in enumerate(L):
        d=(f['b']-f['a'])/f['n']; tie=0
        for k,s_ in (('a',-1),('b',1)):
            q=f[k]; ray=shapely.LineString([q-d*s_*1.,q+d*s_*6.5]); best=None
            for j in T.query(ray):
                if j==i: continue
                c=ray.intersection(G[j])
                if c.is_empty:                      # a corner whose other side stops short, too
                    e=G[j]; m=np.array(e.coords); 
                    continue
                c=np.array(c.representative_point().coords[0]); t=(c-q)@d*s_
                if best is None or abs(t)<abs(best): best=t
            if best is None:
                for t in np.arange(0,5.5,.25):
                    if at(Z['near'],(q+d*s_*t)[None])[0]<.35: best=t; break
            if best is None:                        # two lines that would meet beyond both their ends
                for j in T.query(shapely.Point(q).buffer(5)):
                    if j==i: continue
                    m=np.array(G[j].coords); e=m[1]-m[0]; x=d[0]*e[1]-d[1]*e[0]
                    if abs(x)/np.linalg.norm(e)<.5: continue
                    w=m[0]-q; t=(w[0]*e[1]-w[1]*e[0])/x; v=(w[0]*d[1]-w[1]*d[0])/x; r_=max(-v,v-1,0)*np.linalg.norm(e)
                    if 0<=t*s_<5 and r_<5: best=t*s_; break
            if best is not None: tie+=1; f=dict(f,**{k:q+d*s_*best})
        f['n']=np.linalg.norm(f['b']-f['a'])
        if f['n']>13 or (tie==2 and f['n']>2) or (tie==1 and f['n']>5): keep.append(f)
    return keep
def off_slabs(J,F):
    """no fence stands on a drive, a walk or a street: it ends before them. Only a gate over a path, with fence on both sides, stays"""
    import cv2; hard=(F['conc']|F['road'])&(F['hm']==0); deep=cv2.distanceTransform(hard.astype(np.uint8),cv2.DIST_L2,3)*.25; out=[]; cut=0.
    for f in J:
        n=f['n']; t=np.arange(0,n+.05,.1); d=(f['b']-f['a'])/n; on=at(deep,f['a']+d*t[:,None])>.38      # along the edge of a slab it may stand
        e=np.flatnonzero(np.diff(np.r_[0,on.astype(int),0])).reshape(-1,2); free=[]; at_=0.
        for a,b in e:
            a,b=t[a]-.3,t[b-1]+.3
            if b-a<2.1 and a>1.5 and n-b>1.5: continue
            free.append((at_,max(a,at_))); cut+=b-a; at_=b
        free.append((at_,n)) if at_<n else None
        for a,b in free:
            if b-a>(1.8 if len(free)>1 else 0): out.append(dict(f,a=f['a']+d*a,b=f['a']+d*b,n=b-a))
    print('fences',round(sum(f['n'] for f in out)),'m, kept off slabs',round(cut),'m'); return out
def fences(G,rng,F,soil,Z):
    B={}; J=off_slabs(joined([f for f in pickle.load(open(O+'fences2.pkl','rb')) if f['s']>.58 and np.linalg.norm(f['b']-f['a'])>2.8],Z,F),F)
    # one yard has one kind of fence: what touches votes together
    g=[shapely.LineString([f['a'],f['b']]).buffer(.4) for f in J]; t=shapely.STRtree(g); own=list(range(len(J)))
    def root(i):
        while own[i]!=i: i=own[i]
        return i
    for i in range(len(J)):
        for j in t.query(g[i],predicate='intersects'): own[root(j)]=root(i)
    whole={}                                            # a stub that a drive left over keeps nobody out
    for i,f in enumerate(J): whole[root(i)]=whole.get(root(i),0)+f['n']
    V={}
    for i,f in enumerate(J): V.setdefault(root(i),{}).setdefault('FencePrivacy' if f['h']>1.58 else 'FenceRails' if f['dens']<1.75 else 'FencePickets',[]).append(np.linalg.norm(f['b']-f['a']))
    for i,f in enumerate(J): w={k:sum(l) for k,l in V[root(i)].items()}; f['kind']=max(w,key=w.get)
    # new boards are the colour of honey, after some years they are grey: a yard has one or the other
    age={k:rng.random() for k in V}
    for i,f in enumerate(J): f['kind']='FenceGrey' if f['kind']=='FencePrivacy' and age[root(i)]<.55 else f['kind']
    for i,f in enumerate(J):
        a,b=f['a'],f['b']; L=np.linalg.norm(b-a); m=(a+b)/2
        if L<2 or whole[root(i)]<4.2: continue
        p=np.linspace(a,b,9)
        if (at(Z['near'],p)<1.2).mean()>.4: continue
        k=f['kind']; hh=dict(FencePrivacy=1.83,FenceGrey=1.83,FenceRails=1.34,FencePickets=1.42)[k]; n=max(int(round(L/2.44)),1); t=(np.arange(n)+.5)/n; c=a+(b-a)*t[:,None]; e0,e1=a+(b-a)*(np.arange(n)/n)[:,None],a+(b-a)*((np.arange(n)+1)/n)[:,None]; z0,z1=at(soil,e0),at(soil,e1); lean=np.degrees(np.arctan2(z1-z0,L/n)); ok=(at(F['dR'],c)>.3)&inside(*c.T)
        B.setdefault(k,[]).append(rows(c,(z0+z1)/2,np.arctan2(*(b-a)[::-1]),lean,L/n/2.44,np.clip(f['h']/hh,.92,1.1))[ok]); B.setdefault(k+'_n',[]).append(n)
    for k in ('FencePrivacy','FenceGrey','FenceRails','FencePickets'):
        if k in B: G.append((k,'fence',0.,np.concatenate(B[k]),None)); print(k,sum(B[k+'_n']))
def small(G,rng,F,soil,Z,H,poles):
    M=[];C=[];V=[];Pp=[]
    sg=gpd.read_parquet(O+'streets.parquet'); LN=[q for g in sg.geometry[sg['class'].isin(['residential','tertiary','unclassified','secondary'])] for q in (g.geoms if hasattr(g,'geoms') else [g])]; tr=shapely.STRtree(LN)
    for h,fr in H:
        b=[b for b in h.blocks if b.kind=='house']; A=sum(np.prod(q.r[2:]-q.r[:2]) for q in b)
        if not b or A<70: continue
        big=A>520; front_=h.M@fr; w=h.c.copy()
        if not big:     # the mailbox stands behind the kerb, beside the drive
            l=LN[tr.nearest(shapely.Point(w))]; q=l.interpolate(l.project(shapely.Point(w))); q=np.array([q.x,q.y]); d=w-q; D=np.linalg.norm(d); d/=max(D,1e-6); s=np.array([-d[1],d[0]])*rng.uniform(3,7)*rng.choice([-1,1])
            for t in np.arange(1.,14,.25):
                p=q+s+d*t
                if at(F['dR'],p[None])[0]>.62 and at(F['dC'],p[None])[0]>.3: M.append((*p,at(soil,p[None])[0],np.arctan2(d[1],d[0])-np.pi/2+np.pi)); break
        # a cooler at the side or back
        U=unary_union([q.R for q in b]); q=max(polys(U,1),key=lambda a:a.area); c=np.array(q.exterior.coords); best=None; z_=c@fr; lo_,hi_=z_.min(),z_.max()
        for a,e in zip(c[:-1],c[1:]):
            L=np.linalg.norm(e-a)
            if L<2.5: continue
            d=(e-a)/L; nn=np.array([d[1],-d[0]]); nn=-nn if q.contains(shapely.Point((a+e)/2+nn*.2)) else nn
            for t_ in rng.uniform(1.,L-1.,3):        # not in a corner that the street looks into
                v=a+d*t_+nn*.85; sc=-abs(nn@fr)*2-max(nn@fr,0)*5-9*max((v@fr-lo_)/max(hi_-lo_,1.)-.55,0)+rng.random()+min(L,8)*.1
                if best is None or sc>best[0]: best=(sc,v,nn)
        if best is not None:
            p=h.M@best[1]+h.c
            if at(F['dR'],p[None])[0]>1: C.append((*p,at(soil,p[None])[0],rng.random()*0+np.arctan2(*(h.M@best[2])[::-1])))
        # vents near the ridge, on the slope that turns away from the street; pipes lower down
        g=max(b,key=lambda q:np.prod(q.r[2:]-q.r[:2])); ps=[(p,-p[:2]/max(np.hypot(p[0],p[1]),1e-6)) for p in g.P if np.hypot(p[0],p[1])>.1]
        if ps:
            p,dn=min(ps,key=lambda a:a[1]@fr); ax=int(np.argmax(np.abs(dn))); o=1-ax; mid=(g.r[ax]+g.r[ax+2])/2; n=int(np.clip((g.r[o+2]-g.r[o])/2.6,2,14 if big else 6))
            for k in range(n):
                e=np.zeros(2); e[o]=g.r[o]+(g.r[o+2]-g.r[o])*(k+1)/(n+1); e[ax]=mid
                for off in (.9,1.5,2.2):
                    e2=e+dn*off; z=g.H(e2[None])[0]
                    if abs(z-(e2@p[:2]+p[2]))<.02 and max(q.H(e2[None])[0] if (q.R.contains(shapely.Point(e2))) else -1e9 for q in b)<=z+.01: V.append((*(h.M@e2+h.c),z,np.arctan2(*(h.M@dn)[::-1]))); break
            for k in range(rng.integers(1,4)):
                e=np.array([rng.uniform(g.r[0]+1,g.r[2]-1),rng.uniform(g.r[1]+1,g.r[3]-1)]); z=max(q.H(e[None])[0] if q.R.contains(shapely.Point(e)) else -1e9 for q in b); Pp.append((*(h.M@e+h.c),z,0.))
    for nm,l,k in (('Mailbox',M,'prop'),('Cooler',C,'prop'),('RoofVent',V,'prop'),('RoofPipe',Pp,'prop')):
        l=np.array(l).reshape(-1,4); G.append((nm,k,0. if 'Roof' not in nm else 40000.,rows(l[:,:2],l[:,2],l[:,3],0,1,1),None)); print(nm,len(l))
    if len(poles):
        i=at(F['dR'],poles)<5; q,deep=aside(F,poles[i],.7); q=q[np.argsort(deep)]; q=q[[k for k in range(len(q)) if k==0 or np.hypot(*(q[:k]-q[k]).T).min()>9]]; j=[]        # the scan sees the post and the lamp over the lanes
        for p in q:
            l=LN[tr.nearest(shapely.Point(p))]; c=l.interpolate(l.project(shapely.Point(p))); d=np.array([c.x,c.y])-p; j.append(np.arctan2(d[1],d[0])+np.pi/2)
        if len(q): G.append(('StreetLamp','prop',0.,rows(q,at(soil,q),np.array(j),0,1,1),None)); print('lamps',len(q))
# what stands in the drives of an American suburb, and in which paints
FLEET=dict(suv=.30,pickup=.14,sedan=.19,minivan=.08,compact=.05,hatchback=.07,wagon=.05,electric=.05,coupe=.03,muscle=.015,offroad=.035); PAINT=[((232,232,228),25),((24,25,28),21),((92,95,99),12),((58,61,66),9),((186,189,190),13),((34,48,78),7),((52,84,122),4),((120,22,24),7),((70,64,56),2),((44,62,54),2),((196,186,164),2)]
def cars(G,rng,F,soil,H):
    import cars as K; cat={c['name']:c for c in K.catalog()}; cat['semi']=dict(name='semi',long=21.2,wide=2.6,high=4.1); names=list(FLEET); w=np.array([FLEET[n] for n in names]); w/=w.sum(); pc=np.array([c for c,_ in PAINT])/255.; pw=np.array([x for _,x in PAINT],float); pw/=pw.sum(); sg=gpd.read_parquet(O+'streets.parquet'); LN=[q for g in sg.geometry[sg['class'].isin(['residential'])] for q in (g.geoms if hasattr(g,'geoms') else [g])]; tr=shapely.STRtree(LN); used=[]; out=[]
    solid=F['hm']>0; pave=F['conc']&~solid; road=F['road']&~solid; u,v=np.meshgrid([-.5,-.25,0,.25,.5],[-.5,0,.5]); uv=np.c_[u.ravel(),v.ravel()]
    def free(c,d,L,W): 
        for a in used:
            if np.hypot(*(a[0]-c))>7: continue
            for s1,s2,(p,q,l1,w1),(p2,q2,l2,w2) in ((0,0,(c,d,L,W),a),(0,0,a,(c,d,L,W))):
                e=uv*[l2,w2]; P=p2+e[:,:1]*q2+e[:,1:]*[-q2[1],q2[0]]-p
                if ((abs(P@q)<l1/2+.3)&(abs(P@np.array([-q[1],q[0]]))<w1/2+.45)).any(): return False
        return True
    DK=pickle.load(open(O+'bridges.pkl','rb')) if os.path.exists(O+'bridges.pkl') else []; LT=[e['p'] for e in pickle.load(open(O+'lanes.pkl','rb'))] if os.path.exists(O+'lanes.pkl') else []; LL=[shapely.LineString(p) for p in LT]; TT=shapely.STRtree(LL); LK=[e['kind'] for e in pickle.load(open(O+'lanes.pkl','rb'))] if LT else []
    def deck(c,d):
        """the bridge that a car stands on, if it goes the bridge's way"""
        return next((b for b in DK if 'patch' in b and abs(d@b['deck'].e)>.82 and shapely.contains_xy(b['road'],*c)),None)
    def on_deck(b,P): j0,i0,a=b['patch']; x=np.clip((P[:,0]+EXT)*4-.5-i0,0,a.shape[1]-1.01); y=np.clip((EXT-P[:,1])*4-.5-j0,0,a.shape[0]-1.01); i,j=x.astype(int),y.astype(int); f,g=x-i,y-j; return (a[j,i]*(1-f)+a[j,i+1]*f)*(1-g)+(a[j+1,i]*(1-f)+a[j+1,i+1]*f)*g
    def lanes(q,o,d,reach=15.):
        """the middles of the painted lanes, metres to the right of the street's line on the map, and where its yellow line runs"""
        s=shapely.LineString([q-o*reach,q+o*reach]); x=[]
        for i in TT.query(s,predicate='intersects'):
            g=s.intersection(LL[i]); g=g if g.geom_type=='Point' else g.centroid; x.append((float((np.array([g.x,g.y])-q)@o),LK[i]))
        x.sort(); return [(a[0]+b[0])/2 for a,b in zip(x,x[1:]) if 2.8<b[0]-a[0]<4.9],[a for a,k in x if k==4]
    def put(c,d,n,where):
        k=cat[n]; L,W=k['long'],k['wide']; e=uv*[L+.1,W]; P=c+e[:,:1]*d+e[:,1:]*[-d[1],d[0]]
        if abs(P).max()>EXT-2 or not (B_:=deck(c,d)) and not at(where,P).all() or not free(c,d,L,W): return False
        a,b=c+d*L*.31,c-d*L*.31; za,zb=on_deck(B_,np.stack([a,b])) if B_ else at(soil,np.stack([a,b])); used.append((c,d,L,W)); out.append((n,*c,(za+zb)/2+.0,np.arctan2(d[1],d[0]),np.degrees(np.arctan2(za-zb,.62*L)),pc[rng.choice(len(pc),p=pw)])); return True
    here=0
    for h,fr in H:
        b=[b for b in h.blocks if b.kind=='house']; A=sum(np.prod(q.r[2:]-q.r[:2]) for q in b)
        if not b or A<70 or A>620: continue
        k=int(np.argmax(abs(fr))); lo=np.min([q.r[:2] for q in b],0); hi=np.max([q.r[2:] for q in b],0); face=hi[k] if fr[k]>0 else lo[k]; n=rng.choice(3,p=[.44,.37,.19]); d=h.M@fr; tries=[]
        for o in np.arange(lo[1-k],hi[1-k]+.1,.35):
            for f in np.arange(-3.5,9,.5): e=np.zeros(2); e[k]=face+fr[k]*(3.2+f); e[1-k]=o; tries.append((f+rng.random()*1.5,h.M@e+h.c))
        tries.sort(key=lambda a:a[0])
        for _ in range(n):
            nm=names[rng.choice(len(names),p=w)]; s=-1 if rng.random()<.8 else 1; q=cat[nm]['long']
            for f,c in tries:
                if at(F['dR'],c[None])[0]<3.4+q/2: continue
                if put(c,d*s+rng.normal(0,.02,2),nm,pave): here+=1; break
        if rng.random()<.32:            # by the kerb
            l=LN[tr.nearest(shapely.Point(h.c))]; t=l.project(shapely.Point(h.c))+rng.uniform(-6,6); q=np.array(l.interpolate(t).coords[0]); q2=np.array(l.interpolate(t+1.).coords[0]); d=q2-q; m=np.linalg.norm(d)
            if m<.5: continue
            d/=m; o=np.array([-d[1],d[0]]); o=o if o@(h.c-q)>0 else -o; r=0.
            while r<9 and at(F['road'],(q+o*r)[None])[0]: r+=.2
            nm=names[rng.choice(len(names),p=w)]; c=q+o*(r-.35-cat[nm]['wide']/2)
            if 3<r<8.8: put(c,d if o@np.array([d[1],-d[0]])>0 else -d,nm,road)
    b=len(out); once=lambda a:a is not None and any((r.get('when') or {}).get('heading')=='backward' and r.get('access_type')=='denied' for r in a); edge=lambda q,o:next((t for t in np.arange(0,16,.25) if not at(road,(q+o*t)[None])[0]),16.)
    for c_,ln,acc in zip(sg['class'],sg.geometry,sg['access_restrictions']):       # on their way: so many metres between two cars of one direction
        gap=dict(motorway=48,trunk=42,primary=42,secondary=65,tertiary=95,unclassified=190,residential=210).get(c_)
        for l in (ln.geoms if hasattr(ln,'geoms') else [ln]) if gap else ():
            for way in ((1,) if once(acc) else (1,-1)):
                t=rng.exponential(gap)*.6
                while t<l.length:
                    q=np.array(l.interpolate(t).coords[0]); d=(np.array(l.interpolate(min(t+1.,l.length)).coords[0])-np.array(l.interpolate(max(t-1.,0)).coords[0]))*way; d/=max(np.hypot(*d),1e-6); o=np.array([d[1],-d[0]]); R_=edge(q,o)
                    if once(acc): L_=edge(q,-o); k=max(int((L_+R_-2.)/3.6),1); s=(L_+R_)/2-L_; f=R_-s-(rng.integers(k)+.5)*3.6-(1. if k>1 else 0); off=s+f if k>1 else s
                    else: off=R_*.5 if R_>4.6 else R_*.46
                    Q_,yel=lanes(q,o,d)
                    if once(acc): Q_=[v for v in Q_ if all((v-y)*(0-y)>0 for y in yel)] if yel else Q_
                    else: lim=min(yel,key=abs) if yel else 0.; Q_=[v for v in Q_ if v>lim]
                    if Q_ and c_ in ('motorway','trunk','primary','secondary','tertiary'): off=Q_[rng.integers(len(Q_))]; R_=9.
                    nm='semi' if rng.random()<dict(motorway=.3,trunk=.12,primary=.08).get(c_,0) else names[rng.choice(len(names),p=w)]
                    if R_>1.2: put(q+o*off,d,nm,road)
                    t+=(24 if nm=='semi' else 7)+rng.exponential(gap)
    on=len(out)-b; a=len(out)
    for x,y,th,l,wd,hh,_ in np.load(O+'cars.npy'):   # where the laser scan saw one
        nm=min(names,key=lambda n:abs(cat[n]['long']-max(l,4.))/2+abs(cat[n]['high']-hh)*1.5+rng.random()*.7); inside(x,y) and put(np.array([x,y]),np.array([np.cos(th),np.sin(th)])*rng.choice([-1,1]),nm,pave|road)
    for nm in names+['semi']:
        r=[o for o in out if o[0]==nm]
        if r: q=np.array([o[1:6] for o in r]); R=rows(q[:,:2],q[:,2],q[:,3],q[:,4],1,1); G.append(('Car_'+nm,'car',0.,R,np.array([o[6] for o in r])))
    print('cars',len(out),'in drives',here,'on their way',on,'from the scan',len(out)-a); return out
def walls(H):
    """how far the nearest house is, from the houses as they were built"""
    m=np.ones((N25,N25),np.uint8)
    for h,_ in H:
        for b in h.blocks: x0,y0,x1,y1=b.r; p=np.array([[x0,y0],[x1,y0],[x1,y1],[x0,y1]])@h.M.T+h.c; cv2.fillPoly(m,[np.round(np.c_[p[:,0]+EXT,EXT-p[:,1]]/.25*16-8).astype(np.int32)],0,shift=4)
    return cv2.distanceTransform(m,cv2.DIST_L2,5)*.25
def shore(G,rng,F,soil,TP):
    """reeds in the shallows and brush on the bank, in patches, as nobody mows there"""
    n,l,s_,_=cv2.connectedComponentsWithStats(F['water'].astype(np.uint8)); w=(s_[:,4]>4000)[l]&(l>0)
    if not w.any(): return
    out=cv2.distanceTransform((~w).astype(np.uint8),cv2.DIST_L2,5)*.25; inn=cv2.distanceTransform(w.astype(np.uint8),cv2.DIST_L2,5)*.25; patch=cv2.resize(cv2.GaussianBlur(rng.random((512,512)).astype(np.float32),(0,0),1.6),(N25,N25),interpolation=cv2.INTER_CUBIC); patch=(patch-patch.mean())/patch.std()
    def pick(m,per): j,i=np.nonzero(m); k=rng.random(len(j))<per*.0625; p=np.c_[(i[k]+rng.random(k.sum()))*.25-EXT,EXT-(j[k]+rng.random(k.sum()))*.25]; return p[inside(*p.T)]
    P=np.concatenate([pick((out<1.)&(out>0)&(patch>-.35),1.6),pick((inn<.8)&(inn>0)&(patch>.1),1.5)]); z=at(soil,P)-.05; G.append(('Reeds','prop',220.,rows(P,z,rng.uniform(0,6.28,len(P)),rng.normal(0,3,len(P)),rng.uniform(.8,1.25,len(P)),rng.uniform(.6,1.15,len(P))),None)); print('reeds',len(P))
    B=pick((out>1.)&(out<4.2)&(patch>.45)&(F['dR']>2.5)&(F['dC']>1.5),.42)
    for q,m in (('wild_b',rng.random(len(B))<.7),('wild_a',None)):
        m=~last if m is None else m; last=m; k=B[m]; sz=rng.uniform(.45,1.05,len(k)); G.append((q,'tree',0.,rows(k,at(soil,k)-.05,rng.uniform(0,6.28,len(k)),0,sz*rng.uniform(.9,1.3,len(k)),sz),np.c_[rng.uniform(.75,1.1,len(k)),rng.random(len(k))]))
    print('brush on the bank',len(B))
def thicket(G,rng,F,soil,Z,TP):
    """young growth under and between the trees wherever the photo shows a wood's floor: dense along its edge, thin inside, as high as the laser says"""
    w=(np.load(O+'kind.npy')[...,2]>128); inn=cv2.distanceTransform(w.astype(np.uint8),cv2.DIST_L2,5)*.25; tall=cv2.GaussianBlur(cv2.dilate(Z['veg'].astype(np.float32),np.ones((5,5))),(0,0),2.); ok=w&(F['dR']>1.8)&(F['dC']>1.1)&(Z['near']>1.4)&~F['water']; P=[]
    for step,lo,hi in ((1.9,.3,6.),(3.6,6.,999.)):
        g=np.arange(-CUT+step/2,CUT,step); x,y=np.meshgrid(g,g); p=np.c_[x.ravel(),y.ravel()]; p+=rng.uniform(-.42,.42,p.shape)*step; i=np.clip(((p[:,0]+EXT)*4).astype(int),0,N25-1); j=np.clip(((EXT-p[:,1])*4).astype(int),0,N25-1); P.append(p[ok[j,i]&(inn[j,i]>lo)&(inn[j,i]<=hi)])
    P=np.concatenate(P); h=at(tall,P); t=np.where(h>5,rng.uniform(1.1,2.9,len(P)),np.clip(h*rng.uniform(.65,1.,len(P)),1.,4.2)); keep=(cKDTree(TP).query(P)[0]>.7)&((h>.8)|(rng.random(len(P))<.4)); P,t=P[keep],t[keep]; k=np.where(t*rng.uniform(.85,1.15,len(t))>2.2,'wild_a','wild_b')
    for q in ('wild_a','wild_b'):
        m=k==q; sz=t[m]/trees.WILD[q]['h']; G.append((q,'tree',0.,rows(P[m],at(soil,P[m])-.05,rng.uniform(0,6.28,m.sum()),rng.normal(0,3,m.sum()),np.clip(sz*rng.uniform(.9,1.35,m.sum()),.5,1.6),sz),np.c_[rng.uniform(.72,1.12,m.sum()),rng.random(m.sum())]))
    print('young growth',len(P))
def bales(G,rng,F,soil,TP):
    if not os.path.exists(O+'hay.npy'): return
    hay=np.unpackbits(np.load(O+'hay.npy'))[:N25*N25].reshape(N25,N25)>0; inn=cv2.distanceTransform(hay.astype(np.uint8),cv2.DIST_L2,5)*.25; s=23.; P=[]
    for a in range(int((PI-.6)*1024/s),int((PI+.6)*1024/s)+1):        # a grid over the whole country, so that pieces agree
        for b in range(int((PJ-.6)*1024/s),int((PJ+.6)*1024/s)+1):
            r=np.random.default_rng([a+9000,b+9000]); p=np.array([a+r.uniform(.1,.9),b+r.uniform(.1,.9)])*s-np.array([PI,PJ])*1024.
            if r.random()<.5 and inside(*p) and at(inn,p[None])[0]>7: P.append((*p,r.uniform(0,6.28)))
    if not P: return
    P=np.array(P); P=P[cKDTree(TP).query(P[:,:2])[0]>4] if len(TP) else P; G.append(('HayBale','prop',0.,rows(P[:,:2],at(soil,P[:,:2])-.02,P[:,2],0,1,1),None)); print('hay bales',len(P))
def everything(H):
    rng=np.random.default_rng([5,PI+500,PJ+500]); G=[]; Z=np.load(O+'layers.npz'); Z={k:Z[k] for k in('veg','near')}; F=dict(np.load(O+'fields.npz')); Z['near']=np.minimum(Z['near'],walls(H)); soil=np.load(O+'soil.npy'); TP,_,poles,_=flora(G,rng,F,soil,Z); green(G,rng,F,soil,Z,H,TP); fences(G,rng,F,soil,Z); small(G,rng,F,soil,Z,H,poles); clear(G); shore(G,rng,F,soil,TP); thicket(G,rng,F,soil,Z,TP); bales(G,rng,F,soil,TP); cars(G,rng,F,soil,H); return G
# the leaves' material knows each kind by the fourth number of its corners, in sixteenths
LEAF=dict(pear_a=0,pear_b=0,column=0,maple_a=1,maple_b=1,maple_c=1,oak_a=2,oak_b=2,locust=3,tall_a=4,tall_b=4,tall_c=4,crimson=12,plum=12,linden=13,crab=5,spruce_a=6,spruce_b=6,pine=7,box=8,yew=9,bush=10,low=11,wild_a=10,wild_b=10)
def grown(k):
    g=trees.make(k); g['leaves']['c']=g['leaves']['c'].copy(); g['leaves']['c'][:,3]=(LEAF[k]+.5)/16; return pack.model(k,g,('nanite','twosided','trunk') if k in trees.SPECIES else ('nanite','twosided','nofield'))
def models():
    import multiprocessing as mp
    with mp.Pool(3) as p: M=p.map(grown,[*trees.SPECIES,*trees.SHRUBS,*trees.WILD],chunksize=1)
    for k,(f,fl) in props.ALL.items(): M.append(pack.model(k,f(),fl))
    import cars as K
    for c in K.catalog():
        if c['name'] in FLEET: M.append(pack.model('Car_'+c['name'],K.parts(c),('nanite','solid')))
    return M
if __name__=='__main__':
    import time; t=time.time(); from assemble import front; R=pickle.load(open(O+'blocks2.pkl','rb')); H=[(h,front(h)) for r in R.values() if isinstance(r,dict) for h in [Home(r)]]; G=everything(H); print(len(G),sum(len(g[3]) for g in G),round(time.time()-t))
