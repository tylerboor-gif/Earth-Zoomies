# What the plan from above says about a house: a drive that runs into a wall means a garage door there, a narrow walk that ends at one means the front door, a patio the door to the garden
import pickle; from facade import *; from build_house import *; from shapely.geometry import LineString, Point
_P=None
def _plan():
    global _P
    if _P is None:
        q=pickle.load(open(O+'plan.pkl','rb')); R=q['R']; shapely.prepare(R); D=[d for g in q.get('D',[]) for d in (g.geoms if hasattr(g,'geoms') else [g]) if d.geom_type=='Polygon' and d.area>9]; _P=(R,D,shapely.STRtree(D),[R.distance(d) for d in D],np.array([e for l in q.get('F',[]) for e in (l[0],l[-1])]).reshape(-1,2))
    return _P
_G=None
def ground(p):
    """how high the finished ground is at places in metres east and north"""
    global _G
    if _G is None:
        f=np.load(O+'fields.npz'); z=np.load(O+'soil.npy') if os.path.exists(O+'soil.npy') else f['soil'].copy(); c=f['conc']; z[c]=f['zc'][c]; _G=z      # soil.npy, a little finer, comes with the models of the ground
    n=len(_G); return _G[np.clip(((EXT-p[:,1])*n/(2*EXT)).astype(int),0,n-1),np.clip(((p[:,0]+EXT)*n/(2*EXT)).astype(int),0,n-1)]
def level(h,w,x=None):
    """the ground in front of a wall, or of one spot on it. A house on a slope has its lowest floor open on one side and under the ground on the other"""
    fr=Frame(w); x0,_,x1,_=fr.poly(w['poly']).bounds; xs=np.linspace(x0+.2,x1-.2,7) if x is None else np.array([x-.8,x,x+.8]); return float(np.median(ground(h.world(fr.p(xs,h.base,.9))[...,:2])))
def sill(h,w,x,half=2.4):
    """as high as a garage door has to begin so that the ground right before it lies below: where a yard rises to the wall, a strip of lawn looked out from under every door"""
    fr=Frame(w); xs=np.linspace(x-half,x+half,9); g=level(h,w,x); return max(g,min(g+.25,max(float(ground(h.world(fr.p(xs,h.base,d))[...,:2]).max()) for d in (.06,.3,.6))-.04))
def tie(h,C):
    """chimneys that stand beside a wall come up along it, the others through the roof"""
    ps=walls(h.blocks,h.base); out=[]
    for c in C:
        c=dict(c,i=None); near=[]
        for i,w in enumerate(ps):
            fr=Frame(w); x=c['m'][fr.o]*fr.f; off=(c['m'][fr.ax]-fr.line)*fr.sg; x0,z0,x1,z1=fr.poly(w['poly']).bounds
            if x0+.3<x<x1-.3 and z0<h.base+1. and -.75<off<1.1: near.append((abs(off-.3),i,float(np.clip(x,x0+.75,x1-.75) if x1-x0>1.6 else x)))
        if near: _,c['i'],c['x']=min(near)
        out.append(c)
    return out
def flats(h,ps):
    """rented homes on several floors, not one family's house"""
    if shapely.union_all([shapely.box(*q.r) for q in h.blocks]).area<500: return False
    t=[]
    for w in ps:            # how high the walls stand at their corners, gables left out
        q=max(polys(Frame(w).poly(w['poly'])),key=lambda g:g.area); c=np.array(q.exterior.coords); x0,_,x1,_=q.bounds
        if x1-x0>4: t.append(min(c[c[:,0]<x0+.1,1].max(),c[c[:,0]>x1-.1,1].max())-h.base)
    return len(t)>0 and np.median(t)>5.9
def of(h):
    """list of dict(i wall, kind garage door slider, x middle seen from outside, w how wide)"""
    R,D,T,DR,E=_plan(); ps=walls(h.blocks,h.base); out=[]; big=flats(h,ps)
    for i,w in enumerate(ps):
        fr=Frame(w); x0,z0,x1,z1=fr.poly(w['poly']).bounds
        if z0>h.base+.6 or x1-x0<2.6 or z1-z0<2.3: continue
        W=lambda x,d:h.world(fr.p(x,h.base,d))[...,:2]; xs=np.arange(x0+.15,x1-.1,.1); n=len(xs)
        if big:       # a row of garages where the lot comes up to the wall
            if x1-x0>6 and min(np.mean(shapely.contains_xy(R,*W(xs,d).T)) for d in (1.6,3.,5.))>.75: out.append(dict(i=i,kind='garage',x=float((x0+x1)/2),w=float(x1-x0-.8),room=float(x1-x0)))
            continue
        P=[W(xs,d) for d in (.6,1.5,2.4)]; box_=shapely.box(*np.concatenate(P).min(0),*np.concatenate(P).max(0))
        for k in T.query(box_):
            inn=np.mean([shapely.contains_xy(D[k],*p.T) for p in P],0)>.6
            if inn.sum()*.1<2.2: continue
            ch=np.flatnonzero(np.diff(np.r_[False,inn,False].astype(int))); a,b=max(zip(ch[::2],ch[1::2]),key=lambda q:q[1]-q[0]); L=(b-a)*.1
            if L<2.2: continue
            kind='garage' if DR[k]<6.5 and D[k].area>20 else 'slider'; s=dict(i=i,kind=kind,x=float((xs[a]+xs[b-1])/2),w=float(L),room=float(x1-x0)); out.append(s)
        if len(E):
            q=E[np.hypot(*(E-h.c).T)<25]
            if len(q):
                m=W(np.array([x0,x1]),0.); t=(m[1]-m[0])/np.hypot(*(m[1]-m[0])); o=W(np.array([x0]),1.)[0]-m[0]; u=(q-m[0])@t; v=(q-m[0])@o; g=np.flatnonzero((v>-.8)&(v<2.6)&(u>.2)&(u<x1-x0-.2))
                for j in g[:1]: out.append(dict(i=i,kind='door',x=float(x0+u[j]),w=1.,room=float(x1-x0)))
    if big: return out
    G=sorted([s for s in out if s['kind']=='garage'],key=lambda s:-s['w'])[:2]; G=[s for s in G if s['w']>.45*G[0]['w']] if G else []
    return G+sorted([s for s in out if s['kind']=='slider'],key=lambda s:-s['w'])[:1]+[s for s in out if s['kind']=='door'][:1]
if __name__=='__main__':
    import collections; R=pickle.load(open(O+'blocks2.pkl','rb')); c=collections.Counter(); n=0; w=[]
    for r in R.values():
        if not isinstance(r,dict): continue
        q=of(Home(r)); n+=1; k={s['kind'] for s in q}; c.update(k or ['nothing']); w+=[s['w'] for s in q if s['kind']=='garage']
    print(n,c,np.percentile(w,[5,25,50,75,95]).round(1))
