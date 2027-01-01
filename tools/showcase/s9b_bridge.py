# Bridges. The laser scan marks the points on a bridge's deck (class 17 of the national standard), so its outline, its slope and its crown come from there.
# The street on the deck leaves the ground's plan and comes back as part of the bridge; streets below go on underneath. Writes bridges.pkl, changes plan.pkl, plan.npz, marks.pkl
from base import *; import cv2, shapely, pickle, geopandas as gpd; from shapely.geometry import Polygon, LineString, Point, box; from shapely.ops import unary_union; from house import polys
N=N25; r=.25; GIRDER=1.45; SLAB=.24
from deck import Deck
def decks():
    L=np.load(O+'lidar.npy',mmap_mode='r'); P=np.array(L[np.asarray(L[:,3])==17][:,:3]); P=P[(abs(P[:,:2])<EXT).all(1)]
    if len(P)<200: return []
    n=int(EXT*2); i=((P[:,:2]+[EXT,-EXT])*[1,-1]).astype(int).clip(0,n-1); m=np.zeros((n,n),np.uint8); m[i[:,1],i[:,0]]=1; k,l,_,_=cv2.connectedComponentsWithStats(cv2.dilate(m,np.ones((3,3)))); l=l[i[:,1],i[:,0]]; G=np.load(O+'ground.npy'); g=lambda p:G[((p[:,1]+HALF+50)*2).astype(int).clip(0,len(G)-1),((p[:,0]+HALF+50)*2).astype(int).clip(0,len(G)-1)]; out=[]
    for j in range(1,k):
        Q=P[l==j]
        if len(Q)<200: continue
        d=Deck(Q); up=float(np.percentile(d.z(Q[:,:2])-g(Q[:,:2]),90)); print('deck',d.c.round(),'wide',round(d.hi-d.lo,1),'area',round(d.P.area),'clear',round(up,1),'off by',round(d.err,3))
        if d.P.area>60 and up>1.8 and d.hi-d.lo>2.5 and d.err<.25: d.up=up; out.append(d)
    return out
def chord(R,p,n,far=34.):
    """how far the street reaches to both sides of a point on its line"""
    l=LineString([p-n*far,p+n*far]).intersection(R); l=[q for q in getattr(l,'geoms',[l]) if q.length>2]
    if not l: return None
    q=min(l,key=lambda q:q.distance(Point(p)))
    if q.distance(Point(p))>3: return None
    v=(np.array(q.coords)[[0,-1]]-p)@n; return sorted(v)
def below(d,R,sg,reach=34.):
    """every street that runs under this deck, as wide as it is further off: beside a bridge its shade hides the edges. Gives the bands, and where they count"""
    out=[]; zone=[]; lines=[q for c,g in zip(sg['class'],sg.geometry) if c not in ('footway','path','steps','cycleway','track') for q in getattr(g,'geoms',[g])]; near=d.ring(reach+40,reach+40); from shapely.ops import linemerge
    L=linemerge([l for l in lines if l.intersects(near)]) if sum(l.intersects(near) for l in lines)>1 else None; L=list(getattr(L,'geoms',[L])) if L is not None else [l for l in lines if l.intersects(near)]
    for l in L:
        x=l.intersection(d.P)
        if x.length<4: continue
        x=max(getattr(x,'geoms',[x]),key=lambda q:q.length); c=np.array(x.coords); t=c[-1]-c[0]; t/=np.hypot(*t)
        if abs(t@d.e)>.82: continue                         # that is the one on top
        a,b=sorted(l.project(Point(c[k])) for k in (0,-1)); S=[s for s in np.r_[np.arange(a-reach-36,a-5,3.),np.arange(b+5,b+reach+36,3.)] if 1<s<l.length-1]; W=[]
        for s in S:
            p=np.array(l.interpolate(s).coords[0]); u=np.array(l.interpolate(min(s+1,l.length)).coords[0])-np.array(l.interpolate(max(s-1,0)).coords[0]); u/=np.hypot(*u); w=chord(R,p,np.array([-u[1],u[0]]))
            if w: W.append(w)
        if len(W)<4: continue
        lo,hi=np.median(W,0); s=np.linspace(max(a-reach,0),min(b+reach,l.length),60); P=np.array([l.interpolate(v).coords[0] for v in s]); T=np.gradient(P,axis=0); T/=np.hypot(*T.T)[:,None]; n=np.c_[-T[:,1],T[:,0]]; g=lambda o:Polygon(np.r_[P+n*(lo-o),(P+n*(hi+o))[::-1]]).buffer(0)
        if BAND and x.intersection(BAND[0]).length>.8*x.length: out.append(BAND[0].intersection(d.ring(3.,3.)))
        else: out.append(g(0.)); zone.append(g(7.))
        d.cross=getattr(d,'cross',[])+[float(d.sd(x.interpolate(.5,normalized=True).coords[0])[0][0])]; print('  below',round(hi-lo,1),'m wide, measured',len(W),'times, spread',np.round(np.std(W,0),1))
    return unary_union(out+[Polygon()]),unary_union(zone+[Polygon()])
def above(d,R):
    """the street on the deck is as wide as where it comes on and goes off; what is left beside it up to the wall is a walk if it is wide enough for one"""
    e=[]
    for k,sg in ((a_,b_) for a_,b_ in ((0,-1),(1,1))):
        W=[]
        for o in np.arange(4,40,2.):
            m=(d.lo+d.hi)/2; p=d.xy(d.ends(m)[k]+sg*o,m); w=chord(R,p,d.n,24.)
            if w: W.append(np.array(w)+m)
        e.append(np.median(W,0) if len(W)>3 else None)
    a,b=e; a=a if a is not None else b; b=b if b is not None else a
    if a is None: a=b=np.array([d.lo+.45,d.hi-.45])
    lim=(d.lo+.42,d.hi-.42); q=[]
    for v,w in zip(a,b): q.append((v,w))
    lo=np.array([q[0][0],q[0][1]]); hi=np.array([q[1][0],q[1][1]]); lo=np.where(lo-lim[0]<1.3,lim[0],lo); hi=np.where(lim[1]-hi<1.3,lim[1],hi); walk=max((lo-lim[0]).max(),(lim[1]-hi).max())>0
    f=lambda u,v,g:Polygon(np.concatenate([d.xy(t:=np.linspace(d.ends(u[0])[0]-g,d.ends(u[1])[1]+g,25),np.interp(t,[-d.hs,d.hs],u)),d.xy(t2:=np.linspace(d.ends(v[0])[0]-g,d.ends(v[1])[1]+g,25),np.interp(t2,[-d.hs,d.hs],v))[::-1]])).buffer(0)
    road=f(lo,hi,.75); side=[f(u,v,.2) for u,v in ((np.array([lim[0]]*2),lo-.02),(hi+.02,np.array([lim[1]]*2))) if (v-u).max()>.5] if walk else []; print('  on top',np.round(lo,1),np.round(hi,1),'of',round(d.lo,1),round(d.hi,1)); return road,unary_union(side+[Polygon()])
BAND=[]
def large(R,C,sg):
    """large streets as they were built. A bright strip between two parts of one is its shoulder, not a walk; a motorway keeps one width over a long way, however the photo's shade cuts into it"""
    L=lambda k:[q for c,u,g in zip(sg['class'],sg.subclass.astype(str),sg.geometry) if c in k and u!='link' for q in getattr(g,'geoms',[g])]
    big=L(('motorway','trunk','primary','secondary','tertiary')); 
    if not big: return R,C
    add=C.intersection(R.buffer(1.5).buffer(-1.5)).intersection(unary_union([l.buffer(15) for l in big])); add=unary_union([q for q in polys(add,1.5)]+[Polygon()]); R=R.union(add.buffer(.2)).buffer(.1).buffer(-.1); C=C.difference(add.buffer(.25)); band=[]; zone=[]
    from shapely.ops import linemerge
    m=L(('motorway',)); m=linemerge(m) if len(m)>1 else (m[0] if m else LineString()); 
    for l in getattr(m,'geoms',[m]):
        l=l.intersection(box(-EXT,-EXT,EXT,EXT))
        for l in getattr(l,'geoms',[l]):
            if l.length<60: continue
            S=np.linspace(0,l.length,int(l.length/3)+1); P=np.array([l.interpolate(v).coords[0] for v in S]); T=np.gradient(P,axis=0); T/=np.hypot(*T.T)[:,None]; n=np.c_[-T[:,1],T[:,0]]; W=[chord(R,p,k) for p,k in zip(P,n)]; W=np.array([w if w else (np.nan,np.nan) for w in W],float)
            if np.isfinite(W).mean()<.3: continue
            import warnings; warnings.simplefilter('ignore'); w=np.array([np.nanmedian(W[max(i-16,0):i+17],0) for i in range(len(S))]); ok=np.isfinite(w).all(1); w=np.stack([np.interp(S,S[ok],w[ok,i]) for i in (0,1)],1); k=np.exp(-.5*(np.arange(-12,13)/5.)**2); k/=k.sum(); w=np.stack([np.convolve(np.pad(w[:,i],12,'edge'),k,'valid') for i in (0,1)],1)
            g=lambda o:Polygon(np.r_[P+n*(w[:,:1]-o),(P+n*(w[:,1:]+o))[::-1]]).buffer(0); band.append(g(0.)); zone.append(g(4.))
    if band: z=unary_union(zone); b=unary_union(band); r=R.union(b); out_=r.difference(z); shapely.prepare(out_); bits=[q for q in polys(r.intersection(z).difference(b).buffer(-.2).buffer(.2),2.) if q.buffer(.5).intersection(out_).area>2.5]; R=unary_union([out_,b.buffer(.05),*[q.buffer(.25) for q in bits]]).buffer(-.05); BAND.append(b); C=C.difference(z); print('motorway as built',round(b.area),'m2')
    print('shoulders',round(add.area),'m2'); return R,C
def mask(G):
    m=np.zeros((N,N),np.uint8)
    for q in polys(G,.05):
        o=np.zeros_like(m); f=lambda c:[np.round(((np.array(c.coords)[:,:2]+[EXT,-EXT])*[4,-4]-.5)*256).astype(np.int32)]; cv2.fillPoly(o,f(q.exterior),1,shift=8)
        for h in q.interiors: cv2.fillPoly(o,f(h),0,shift=8)
        m|=o
    return m>0
def main():
    D=decks()
    if os.path.exists(O+'plan0.pkl'): os.replace(O+'plan0.pkl',O+'plan.pkl'); os.replace(O+'plan0.npz',O+'plan.npz'); os.replace(O+'marks0.pkl',O+'marks.pkl')        # a second run starts from the same plan
    import shutil
    for a,b in (('plan.pkl','plan0.pkl'),('plan.npz','plan0.npz'),('marks.pkl','marks0.pkl')): shutil.copy(O+a,O+b)
    q=pickle.load(open(O+'plan.pkl','rb')); R,C=q['R'],q['C']; M=pickle.load(open(O+'marks.pkl','rb')); sg=gpd.read_parquet(O+'streets.parquet'); z=np.load(O+'plan.npz'); mR,mC=[np.unpackbits(z[k]).reshape(N,N).astype(bool) for k in('road','conc')]; B=[]; R0,C0=R,C; R,C=large(R,C,sg)
    if not R.equals(R0): mR,mC=mask(R),mask(C)&(mC|mask(R0.symmetric_difference(R).buffer(.5)))
    M=M[~((M[:,5]==3)&(shapely.distance(R.boundary,shapely.points(M[:,:2]))<.95))]           # a pale kerb or the pavement's own edge, no paint
    for d in D:
        (U,near),(top,side)=below(d,R,sg),above(d,R); in_=shapely.contains_xy(d.ring(.15,.1),M[:,0],M[:,1]); on=in_&((M[:,5]<3)|(abs(np.cos(M[:,4])*d.e[0]+np.sin(M[:,4])*d.e[1])>.82))
        B.append(dict(deck=d,road=top,walk=side,under=U,marks=M[on])); M=M[~on]; cut=d.ring(0.,1.); R=R.difference(cut).difference(near).union(U).buffer(.02).buffer(-.02); C=C.difference(cut.buffer(.05)).difference(near.buffer(.3)); m=mask(cut)|mask(near); u=mask(U); mR=(mR&~m)|u; mC=mC&~m&~u; print('bridge',d.c.round(),'streets below',len(polys(U,1)),'paint on it',int(on.sum()))
    dk=unary_union([d.ring(.3,.3) for d in D]+[Polygon()]); others=unary_union([g.buffer(17) for c,u,g in zip(sg['class'],sg.subclass.astype(str),sg.geometry) if c not in ('motorway','footway','path','steps','cycleway','track')]+[Polygon()])
    if BAND: b=BAND[0]; off=b.buffer(14).difference(b.buffer(.05)).difference(others); R=R.difference(off); C=C.difference(off); m=mask(off); mR&=~m; mC&=~m        # what looks grey beside a motorway is its bank
    q['R'],q['C']=R,C; pickle.dump(q,open(O+'plan.pkl','wb')); pickle.dump(M,open(O+'marks.pkl','wb')); np.savez_compressed(O+'plan.npz',road=np.packbits(mR),conc=np.packbits(mC&~mR),deck=np.packbits(mask(dk))); pickle.dump(B,open(O+'bridges.pkl','wb'))
if __name__=='__main__': main()
