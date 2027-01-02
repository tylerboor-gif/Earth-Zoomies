# Draws streets, walks and drives the way they were built: streets of one width along their line, round heads of dead ends, walks at one distance from the kerb, drives with straight edges.
# The photo says where each of them is; the rules say what shape such things have. usage: s9a_plan.py [x y size] draws it on the photo
from base import *; import cv2, os, pickle, shapely, geopandas as gpd, sys, time
from shapely.geometry import Polygon, LineString, Point, box; from shapely.ops import unary_union, linemerge; from skimage import measure; from skimage.morphology import skeletonize
N=N25; r=.25; t0=time.time(); F=np.load(O+'masks.npz'); road,conc=F['road'],F['conc']; hm=F['hm']; ALL=box(-EXT,-EXT,EXT,EXT)
def at(m,p): p=np.atleast_2d(p); i=np.floor((p[:,0]+EXT)/r).astype(int); j=np.floor((EXT-p[:,1])/r).astype(int); ok=(i>=0)&(j>=0)&(i<N)&(j<N); return np.where(ok,m[np.clip(j,0,N-1),np.clip(i,0,N-1)],0)
def polys(g,a=0): return [q for q in (g.geoms if hasattr(g,'geoms') else [g]) if q.geom_type=='Polygon' and q.area>a] if not g.is_empty else []
def fill(g,v=1,m=None):
    m=np.zeros((N,N),np.uint8) if m is None else m; f=lambda c:np.round(((np.array(c)[:,:2]*[1,-1]+EXT)/r-.5)*16).astype(np.int32)
    for q in polys(g): cv2.fillPoly(m,[f(q.exterior.coords)]+[f(h.coords) for h in q.interiors],v,shift=4)
    return m
def trace(m,s=1.):
    a=np.pad(cv2.GaussianBlur(m.astype(np.float32),(0,0),s) if s else m.astype(np.float32),1); G=[]
    for c in measure.find_contours(a,.5):
        if len(c)>7: G.append(Polygon(np.c_[(c[:,1]-1+.5)*r-EXT,EXT-(c[:,0]-1+.5)*r]).buffer(0))
    return shapely.build_area(shapely.GeometryCollection([g.boundary for g in G if not g.is_empty])) if G else Polygon()      # outlines within outlines are holes
def smooth(v,ok,s):
    k=np.exp(-.5*(np.arange(-int(3*s),int(3*s)+1)/s)**2); pad=len(k)//2; w=np.convolve(np.pad(ok.astype(float),pad,'reflect'),k,'valid'); return np.convolve(np.pad(np.where(ok,v,0),pad,'reflect'),k,'valid')/np.maximum(w,1e-6)
sg=gpd.read_parquet(O+'streets.parquet'); ST=sg[sg['class'].isin(['residential','tertiary','secondary','unclassified','service','unknown'])]; named=[(c,i,q) for c,i,g in zip(ST['class'],ST['id'],ST.geometry) for q in (g.geoms if hasattr(g,'geoms') else [g])]; named=[(c,i,q.intersection(ALL.buffer(12))) for c,i,q in named]; named=[(c,i,q) for c,i,g in named for q in (g.geoms if hasattr(g,'geoms') else [g]) if q.length>6]; lines=[(c,q) for c,_,q in named]; import agree; KNOWN=agree.told('widths'); MINE={}; ORD=agree.order()
ends={}
for c,l in lines:
    for p in (l.coords[0],l.coords[-1]): k=(round(p[0],1),round(p[1],1)); ends[k]=ends.get(k,0)+1
def head(pe,w):
    """the round end of a street: the disk that holds most street and least lawn. Concrete counts for neither, it is gutter here and walk there"""
    k=4; i,j=int((pe[0]+EXT)/r),int((EXT-pe[1])/r); z=112; c=(slice(max(j-z,0),j+z),slice(max(i-z,0),i+z)); v=np.where(road[c],1.,np.where(conc[c]&~hm[c],0.,-1.)).astype(np.float32); v=cv2.resize(v,(v.shape[1]//2,v.shape[0]//2),interpolation=cv2.INTER_AREA); best=(0,w/2,pe)
    y,x=np.mgrid[:v.shape[0],:v.shape[1]]; X=(x+.5)*2*r+c[1].start*r-EXT; Y=EXT-(y+.5)*2*r-c[0].start*r; near=np.hypot(X-pe[0],Y-pe[1])<11
    for q in np.arange(w/2,17,.25):
        m=int(np.ceil(q*2))+1; a,b=np.mgrid[-m:m+1,-m:m+1]; f=cv2.filter2D(v,-1,(np.hypot(a,b)<=q*2).astype(np.float32),borderType=cv2.BORDER_CONSTANT); f=np.where(near,f,-1e9); u=np.unravel_index(f.argmax(),f.shape)
        if f[u]>best[0]: best=(f[u],q,np.array([X[u],Y[u]]))
    return best[1:]
T=[shapely.Polygon()]; W=[]; dist=cv2.distanceTransform(road.astype(np.uint8),cv2.DIST_L2,5)*r
for (c,l),(_,ID,_) in zip(lines,named):    # how wide, and how far beside its line on the map
    s=np.arange(0,l.length,1.); p=np.array([l.interpolate(v).coords[0] for v in s]); q=np.array([l.interpolate(min(v+.5,l.length)).coords[0] for v in s]); q0=np.array([l.interpolate(max(v-.5,0)).coords[0] for v in s]); t=(q-q0)/np.maximum(np.hypot(*(q-q0).T),1e-6)[:,None]; n=np.c_[-t[:,1],t[:,0]]; d=np.arange(-17,17.01,.25); m=np.stack([at(road,p+n*k) for k in d],1)>0; mid=len(d)//2; L=np.full(len(s),np.nan); R=L.copy()
    for i in range(len(s)):
        o=[k for k in range(mid-12,mid+13) if m[i,k]]
        if not o: continue
        k=min(o,key=lambda k:abs(k-mid)); a=k
        while a>0 and m[i,a-1]: a-=1
        b=k
        while b<len(d)-1 and m[i,b+1]: b+=1
        if 2.2<d[b]-d[a]<dict(service=9,residential=13.5,unknown=12.5,unclassified=12.5).get(c,28): L[i],R[i]=d[a]-.125,d[b]+.125
    ok=~np.isnan(L)
    if ok.mean()<.35 or ok.sum()<5: continue
    w=np.median((R-L)[ok]); keep=ok&(abs(R-L-w)<1.3)
    if keep.sum()<4: continue
    w=float(np.median((R-L)[keep])); w=KNOWN[ID][0] if ID in KNOWN and abs(KNOWN[ID][0]-w)<1.5 else w; MINE[ID]=KNOWN.get(ID,[w,ORD]) if ID in KNOWN and KNOWN[ID][0]==w else [w,ORD]; off=smooth((L+R)/2,keep,9.); e=p+n*off[:,None]; e=np.r_[e,[np.array(l.coords[-1])+n[-1]*off[-1]]]; g=LineString(e).simplify(.05).buffer(w/2,cap_style='flat',join_style='round'); T.append(g); W.append((c,round(w,1)))
    for end,u in ((l.coords[0],off[0]),(l.coords[-1],off[-1])):
        k=(round(end[0],1),round(end[1],1)); pe=np.array(end)
        T.append(Point(pe+(n[0]*off[0] if u==off[0] else n[-1]*off[-1])).buffer(w/2*.98))
        if ends[k]==1 and abs(pe).max()<EXT-8 and c in ('residential','unclassified','unknown') and min((o.distance(Point(pe)) for _,o in lines if o is not l),default=99)>9:
            R0,cc=head(pe,w)
            if R0>w/2*1.3: T.append(Point(cc).buffer(R0,quad_segs=24)); T.append(LineString([pe+n[0]*0,cc]).buffer(w/2))
agree.tell('widths',MINE); R=unary_union(T);  R=R.buffer(5,quad_segs=8).buffer(-5,quad_segs=8)
# parked cars are street, too: those the laser saw, then small holes full of something else than grass
rd=road.copy(); near_=cv2.blur(road.astype(np.float32),(25,25))
for c_ in np.load(O+'cars.npy'):
    if at(near_,c_[:2])[0]<.3: continue
    d_=np.array([np.cos(c_[2]),np.sin(c_[2])]); o_=np.array([-d_[1],d_[0]]); u_,v_=max(c_[3],4.4)/2+.5,1.4; rd|=fill(Polygon([c_[:2]+d_*a+o_*b for a,b in ((u_,v_),(-u_,v_),(-u_,-v_),(u_,-v_))]))>0
rd&=~hm; rd=cv2.morphologyEx(rd.astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7)))>0; rd&=~hm; n_,l_,s_c,_=cv2.connectedComponentsWithStats((~rd&~hm).astype(np.uint8),connectivity=4); m_=np.bincount(l_.ravel(),conc.ravel().astype(float),n_)/np.maximum(s_c[:,4],1); g_=(s_c[:,4]*r*r<7)|((s_c[:,4]*r*r<34)&(m_>.22)); g_[0]=False; rd|=g_[l_]&~hm
rest=cv2.morphologyEx((rd&(fill(R.buffer(1.3))==0)).astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(13,13)))>0
def straight(g,axes,tol=.45,turn=16,line=0.):
    """edges that nearly follow one of the axes follow it; then the corners are where edges meet"""
    g=g.simplify(tol)
    out=[]
    for ring in [g.exterior,*g.interiors]:
        c=np.array(ring.coords)[:-1,:2]
        if len(c)<3 or Polygon(c).area<1.: continue
        d=np.roll(c,-1,0)-c; L=np.hypot(*d.T); a=np.arctan2(d[:,1],d[:,0]); mid=(c+np.roll(c,-1,0))/2; A=np.array([x+k*np.pi/2 for x in axes for k in range(4)]); df=np.abs((a[:,None]-A[None]+np.pi)%(2*np.pi)-np.pi); k=df.argmin(1); on=(df.min(1)<np.radians(turn))&(L>.9); a=np.where(on,A[k],a); n=len(c); P=[]
        if line:              # pieces of one kerb, broken by a walk or a car, lie on one line
            for ax_ in np.unique(k[on]//2*0+k[on]%2+k[on]//4*2):
                e=np.flatnonzero(on&(k%2+k//4*2==ax_)); no=A[ax_%2+ax_//2*4]+np.pi/2; no=np.array([np.cos(no),np.sin(no)]); v=mid[e]@no; left=np.ones(len(e),bool)
                for j in np.argsort(-L[e]):
                    if not left[j]: continue
                    g_=left&(np.abs(v-v[j])<line); m_=np.average(v[g_],weights=L[e][g_]**2); mid[e[g_]]+=np.outer(m_-v[g_],no); left&=~g_
        for i in range(n):
            j=(i-1)%n; u,v=np.array([np.cos(a[j]),np.sin(a[j])]),np.array([np.cos(a[i]),np.sin(a[i])]); x=u[0]*v[1]-u[1]*v[0]
            if abs(x)<.26: e=mid[i]-mid[j]; s=(c[i]-mid[j])@u; P+= [mid[j]+u*s,mid[i]+v*((c[i]-mid[i])@v)]; continue
            w=mid[i]-mid[j]; s=(w[0]*v[1]-w[1]*v[0])/x; q=mid[j]+u*s; P.append(q if np.hypot(*(q-c[i]))<2.2 else c[i])
        out.append(Polygon(P).buffer(0))
    if not out: return g
    h=out[0]
    for x in out[1:]: h=h.difference(x)
    return h
B2=[b for b in pickle.load(open(O+'blocks2.pkl','rb')).values() if isinstance(b,dict)]; HC=np.array([b['c'] for b in B2]); HT=np.array([b['th'] for b in B2]); from scipy.spatial import cKDTree; HK=cKDTree(HC); SL=[q for _,q in lines]; TR=shapely.STRtree(SL)
def street_dir(p): l=SL[TR.nearest(Point(p))]; s=l.project(Point(p)); a,b=np.array(l.interpolate(max(s-1,0)).coords[0]),np.array(l.interpolate(min(s+1,l.length)).coords[0]); return np.arctan2(*(b-a)[::-1])
def clean(U,lo,tol=.45):
    out=[]
    for q in polys(U,lo):
        p=np.array(q.representative_point().coords[0]); d,i=HK.query(p); ax=[HT[i]] if d<45 else []; ax=ax+[street_dir(p)]; s=straight(q,ax,tol); out.append(s if s.is_valid and s.intersection(q).area/max(s.union(q).area,1e-6)>.8 else q.simplify(tol*.6))
    return out
lots=[q.simplify(.25) for q in polys(trace(rest,1.6).buffer(1.,quad_segs=4),110)]; main_=unary_union([l.buffer(15) for c,l in lines if c!='service']+[shapely.Polygon()]); more=[q for q in lots if q.intersection(main_).area>.6*q.area and q.area<1500]; lots=[q for q in lots if not any(q is a for a in more)]
wider=[unary_union([R.intersection(q.buffer(16)),q.buffer(.9)]).buffer(-3.4).buffer(8.4,quad_segs=12).buffer(-5.,quad_segs=12).intersection(q.buffer(7)) for q in more]; R=unary_union([R,*wider,*[q.buffer(.9) for q in lots]]).buffer(1.5).buffer(-1.5)        # a street that widens at a crossing, without the drives that leave it there
isl=[q for q in polys(trace(~rd&~hm,1.2)) if 6<q.area<900]; R=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>2500 or rd[fill(Polygon(h))>0].mean()<.2]) for q in polys(R)]); isl=[q.convex_hull if q.area/q.convex_hull.area>.72 else q for q in isl]; R=R.difference(unary_union([q.buffer(2,quad_segs=6).buffer(-2) for q in isl if q.representative_point().within(R) and at(rd,np.array(q.representative_point().coords[0]))[0]==0]+[shapely.Polygon()])).intersection(ALL); R=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>7]) for q in polys(R,30)])
# parking lots and the lanes between them have no one width: there the photo draws the kerb. Its gutter of light concrete is part of them, cars and their shade too
cls=np.load(O+'class.npy'); K=np.isin(cls,(1,2,7))|rd; K&=~hm; K=cv2.morphologyEx(cv2.morphologyEx(K.astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(11,11))),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(14,14)))>0; K&=~hm
fast=unary_union([l.buffer(5.5) for c,l in lines if c!='service']+[shapely.Polygon()]); Z=unary_union([q.buffer(9) for q in lots]+[l.buffer(13) for c,l in lines if c=='service']).difference(fast)
KP_=[]; BW=[]; MO=np.load(O+'mosaic.npy',mmap_mode='r')
for q in polys(trace(K,1.1),40):
    if q.intersection(Z).area<30: continue
    for w in polys(q.intersection(Z.buffer(.5)),6):
        p=np.array(w.representative_point().coords[0]); _,i=HK.query(p); s_=straight(w,[HT[i],street_dir(p)],.45,9,.8); s_=s_ if s_.is_valid and s_.intersection(w).area/max(s_.union(w).area,1e-6)>.9 else w.simplify(.4)
        for v in polys(s_,6): KP_.append(v)
import walks; BW=walks.beside(KP_,MO,hm.astype(np.float32)); print('walks beside lots',len(BW),round(sum(g[1] for g in BW)),'m, wide',np.bincount([int(g[2]*100) for g in BW]).nonzero()[0]/100); amid=trace(cv2.distanceTransform(K.astype(np.uint8),cv2.DIST_L2,5)*r>2.5,0); BW=unary_union([g[0].buffer(.3) for g in BW]+[shapely.Polygon()]).buffer(-.3); BW=polys(BW.difference(unary_union([q for q in polys(BW.intersection(amid),16)]+[shapely.Polygon()])),4);      # a walk has lawn on one side; a light band amid the lanes is paint
done=unary_union(BW); net=unary_union([l for _,l in lines]+[q.buffer(-2) for q in lots]); net=net.buffer(.1); shapely.prepare(net); aside=done.buffer(.02); KP_=[q for g in KP_ for q in polys(g.difference(aside),4) if q.area>400 or net.intersects(q)]      # no lane leads there: a dark lawn or a drive
old=R; R=unary_union([R.difference(Z),*KP_]).buffer(.35).buffer(-1.2).buffer(.85,quad_segs=5); R=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>5]) for q in polys(R,30)]).intersection(ALL)
if os.environ.get('LOTS'):
    pickle.dump((R,BW),open('/tmp/lots.pkl','wb')); A=MO; x0,y0,S_=[float(v) for v in sys.argv[1:4]]; a=int((x0+EXT)*8); b=int((EXT-y0)*8); k=int(S_*8); im=cv2.resize(np.array(A[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/S_
    for g,c in ((R,(0,220,255)),(unary_union(BW),(255,120,40))):
        for q in polys(g):
            for h in [q.exterior,*q.interiors]: cv2.polylines(im,[np.round((np.array(h.coords)-[x0,y0])*[f,-f]).astype(np.int32)],True,c,2,cv2.LINE_AA)
    cv2.imwrite('/tmp/v.jpg',im); sys.exit()
mR=fill(R)>0; hit=(mR&road).sum()/max((mR|road).sum(),1); print('streets',len(W),'agree with the photo',round(float(hit),3),round(time.time()-t0)); print({c:np.round(np.percentile([w for k,w in W if k==c],[10,50,90]),1).tolist() for c in set(k for k,_ in W)})
# walks along the kerbs and across the greens
dR=cv2.distanceTransform((~mR).astype(np.uint8),cv2.DIST_L2,5)*r; pave=(conc|(road&~mR))&~hm; WALK=[]; seg=TR
P=[];S=[]
for q in polys(R):
    for ring in [q.exterior]:
        s=np.arange(0,ring.length,1.); P.append(np.array([ring.interpolate(v).coords[0] for v in s])); S.append(len(s))
P=np.concatenate(P)
import front, walks; foot=[q for g in sg.geometry[sg['class']=='footway'] for q in (g.geoms if hasattr(g,'geoms') else [g])]
CB=cv2.GaussianBlur((conc&~hm).astype(np.float32),(0,0),.6); MO=np.load(O+'mosaic.npy'); SW,FP=walks.find(R.simplify(.04),foot,MO,CB); WALK=[g[0] for g in SW+FP]; print('sidewalks',round(sum(g[1] for g in SW)),'m, footpaths',round(sum(g[1] for g in FP)),'m')
over=unary_union([l.buffer(2.5) for c,l in lines if c!='service']+[shapely.Polygon()]); WALK=unary_union(polys(shapely.make_valid(unary_union(WALK+BW+[shapely.Polygon()]).buffer(.6).buffer(-.6)))+[shapely.Polygon()]); WALK=unary_union([q for q in polys(WALK.difference(over),3)]+[shapely.Polygon()]);      # what crosses a street is paint
print('walks',round(WALK.area/1.4),'m',round(time.time()-t0))
# where the walk is known: which metres of kerb are drive and which lawn
def turned(p): d,i=HK.query(p); return (np.cos(HT[i]),np.sin(HT[i])) if d<45 else None
FD,ZF=front.drives(SW,MO,CB,cv2.distanceTransform((~hm).astype(np.uint8),cv2.DIST_L2,5)*r,at,turned); FM=unary_union([m for m,_ in FD]+[shapely.Polygon()]).difference(R); FQ=unary_union([q for _,q in FD]+[shapely.Polygon()]).difference(R); ZF=ZF.difference(unary_union([g[0] for g in FP]+BW+[shapely.Polygon()])); print('drives across the walk',len(FD),round(time.time()-t0))
YARD=unary_union([shapely.Polygon(np.r_[p_+o_*(m_+w_/2)[:,None],(p_+o_*(m_+w_/2+7.5)[:,None])[::-1]]).buffer(0) for _,_,w_,(p_,o_,m_) in [g for g in SW if len(g[3][0])>=20]]+[shapely.Polygon()])
# what is left: drives, patios, front walks
left=pave&(fill(unary_union([R.buffer(.1),WALK.buffer(.35),ZF,FQ.buffer(.5)]))==0); left=cv2.morphologyEx(left.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((3,3),np.uint8)); wide=cv2.morphologyEx(left,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))>0; wide=cv2.dilate(wide.astype(np.uint8),np.ones((3,3)))>0; wide&=left>0
HB=unary_union([shapely.Polygon((np.array([[b['r'][0],b['r'][1]],[b['r'][2],b['r'][1]],[b['r'][2],b['r'][3]],[b['r'][0],b['r'][3]]])@np.array([[np.cos(h['th']),np.sin(h['th'])],[-np.sin(h['th']),np.cos(h['th'])]]))+h['c']) for h in B2 for b in h['blocks']]); touch=unary_union([R,WALK,*lots])
def quad(q,p0,d):
    """a drive as it was poured: two straight sides from the kerb to the garage. p0: at the kerb, d: away from it"""
    o=np.array([-d[1],d[0]]); m=shapely.get_coordinates(shapely.segmentize(q.exterior,.5))-p0; u0,u1=max((m@d).min(),0),np.percentile(m@d,97); U=np.arange(u0+.4,u1-.2,.35); lo=[];hi=[];us=[]
    for u in U:
        l=q.intersection(LineString([p0+d*u-o*14,p0+d*u+o*14])); l=max((l.geoms if hasattr(l,'geoms') else [l]),key=lambda a:a.length,default=None)
        if l is None or l.length<2.2: continue
        v=(shapely.get_coordinates(l)-p0)@o; lo.append(v.min()); hi.append(v.max()); us.append(u)
    if len(us)<5: return None
    us=np.array(us); f=[]
    for v,sg_ in ((np.array(lo),1),(np.array(hi),-1)):
        i,j=np.triu_indices(len(us),4); b=float(np.clip(np.median((v[j]-v[i])/(us[j]-us[i])),-.3,.3)); b=0. if abs(b)<.07 else b; f.append((np.median(v-b*us),b))
    (a0,b0),(a1,b1)=f; w=lambda u:(a1+b1*u)-(a0+b0*u)
    if min(w(0),w(u1))<2.4 or w(u1)>13: return None
    m=p0+d*u1+o*(a0+b0*u1+a1+b1*u1)/2; t=np.arange(0,7.5,.25); k=np.flatnonzero(at(dH,m+d*t[:,None])<.35); g=np.flatnonzero(at(mR,m+d*t[:,None])>0)   # shade or a parked car hides its end: a drive goes on to the garage
    if len(k) and not (len(g) and g[0]<k[0]): u1+=t[k[0]]+.25
    return Polygon([p0+d*u+o*(a+b*u) for u,a,b in ((-.3,a0,b0),(u1,a0,b0),(u1,a1,b1),(-.3,a1,b1))]).buffer(0)
def poured(q):
    """straight sides and true corners for a surface that is no plain drive: forms are boards"""
    g=q.buffer(.5).buffer(-1.1).buffer(.6); best=q.buffer(-.6).buffer(.6)
    for t in (1.1,.8,.55):
        z=g.simplify(t).buffer(0)
        if not z.is_empty and z.intersection(q).area/z.union(q).area>.86: return z
    return best
dt=lambda g:cv2.distanceTransform((fill(g)==0).astype(np.uint8),cv2.DIST_L2,5)*r
dT,dH,dRo=dt(touch),dt(HB),dt(R); mind=lambda d,q:float(at(d,shapely.get_coordinates(q.exterior)).min()); KP=cKDTree(P); keep=[]; low=0; nq=0
for q in [p for m in clean(trace(wide,1.2),5) for p in polys(m,5)]:
    a=mind(dT,q)<.9; b=mind(dH,q)<1.3; dr=mind(dRo,q)
    if not (a or b) and q.area<120: low+=1; continue
    if not a and (q.area<8 or q.area/q.convex_hull.area<.62) : low+=1; continue
    if q.area<45 and dr<1.5 and mind(dH,q)>2.5: low+=1; continue      # light ground at the kerb that leads to no house
    if q.area<150 and q.intersection(YARD).area>.55*q.area: low+=1; continue      # pale lawn beside a drive that is known
    c=q.centroid; e=P[KP.query([c.x,c.y])[1]]; d=np.array([c.x,c.y])-e; D=np.hypot(*d); done=None
    if dr<6.2 and 12<q.area<190 and D>2:
        d/=D; _,i=HK.query([c.x,c.y]); ax=[HT[i]+k*np.pi/2 for k in range(4)]; k=min(ax,key=lambda t:-(np.cos(t)*d[0]+np.sin(t)*d[1])); h=np.array([np.cos(k),np.sin(k)])
        if h@d>.94: d=h; t_=np.arange(1,40,.25); k_=np.flatnonzero(at(mR,np.array([c.x,c.y])-d*t_[:,None])>0); e=np.array([c.x,c.y])-d*(t_[k_[0]] if len(k_) else D)
        z=quad(q,e,d); 
        if z is not None and z.intersection(q).area/z.union(q).area>.55: done=z; nq+=1
    elif b and dr>6:                    # a patio is square to its house
        _,i=HK.query([c.x,c.y]); M=np.array([[np.cos(HT[i]),np.sin(HT[i])],[-np.sin(HT[i]),np.cos(HT[i])]]); v=shapely.get_coordinates(shapely.segmentize(q.exterior,.4))@M.T; l0,h0=np.percentile(v,6,axis=0),np.percentile(v,94,axis=0); z=Polygon(np.array([[l0[0],l0[1]],[h0[0],l0[1]],[h0[0],h0[1]],[l0[0],h0[1]]])@M)
        if z.intersection(q).area/z.union(q).area>.6: done=z
    keep.append(done if done is not None else poured(q))
DR=unary_union([k for k in keep if not k.is_empty]+[FQ,shapely.Polygon()]); print('drives with straight sides',nq,'of',len(keep))
thin=(left>0)&(fill(DR.buffer(.45))==0); n,l,s_,_=cv2.connectedComponentsWithStats(thin.astype(np.uint8)); thin=(s_[:,4]*r*r>2.2)[l]&(l>0); sk=skeletonize(thin); FW=[]; FL=[]; nb=cv2.filter2D(sk.astype(np.uint8),-1,np.array([[1,1,1],[1,0,1],[1,1,1]],np.uint8))*sk; js,is_=np.nonzero(sk); idx={(a,b) for a,b in zip(js,is_)}; seen=set()
def go(a,b):
    path=[a,b]; seen.add((a,b)); seen.add((b,a))
    while nb[b]==2:
        c=[(b[0]+y,b[1]+x) for y in(-1,0,1) for x in(-1,0,1) if (y or x) and (b[0]+y,b[1]+x) in idx and (b[0]+y,b[1]+x)!=a and ((b,(b[0]+y,b[1]+x)) not in seen)]
        if not c: break
        a,b=b,min(c,key=lambda q:abs(q[0]-b[0])+abs(q[1]-b[1])); path.append(b); seen.add((a,b)); seen.add((b,a))
        if len(path)>800: break
    return path
PV=unary_union([WALK,DR]); shapely.prepare(PV)
def enter(c):                   # a front walk meets the sidewalk or the drive at a right angle, whatever its last two metres look like in the photo; at a house it goes on below the steps
    l=LineString(c); e=Point(c[-1]); d=c[-1]-c[-2]; d=d/max(np.hypot(*d),1e-6)
    if e.distance(PV)<1.6 and l.length>3.4:
        u=l.length-2.; p=l.interpolate(u)
        while u>1.2 and p.distance(PV)<.3: u-=.5; p=l.interpolate(u)
        q=shapely.ops.nearest_points(PV,p)[0]; p,q=np.array(p.coords[0]),np.array(q.coords[0]); w=np.hypot(*(q-p))
        if .3<=w<3.2: k=[v for v in c if l.project(Point(v))<u-.7]; n=(q-p)/w; return np.array([*(k or [c[0]]),p+n*min(.5,w/2),q,q+n*.5])
    return np.r_[c[:-1],[c[-1]+d*.9]]
def melted(c):                  # nobody pours a walk that turns to and fro or comes back to where it left: there the photo showed shade or a bed. Without it the door gets a plain path (s9c_paths)
    l=LineString(c); d=np.diff(np.array(l.simplify(.12).coords),axis=0); a=np.arctan2(d[:,1],d[:,0]); t=np.degrees((np.diff(a)+np.pi)%(2*np.pi)-np.pi); all_=abs(t).sum(); return l.length<16 and (all_>130 or all_-abs(t.sum())>50 or l.length>2 and np.hypot(*(c[-1]-c[0]))<.6*l.length)
odd=0
dP=np.minimum(dT,dt(DR)); dN=np.minimum(dP,dH); g0=lambda d,g,i:float(at(d,np.array(g.coords[i]))[0])
for a in [q for q in idx if nb[q]!=2]:
    for y in(-1,0,1):
        for x in(-1,0,1):
            b=(a[0]+y,a[1]+x)
            if (y or x) and b in idx and (a,b) not in seen:
                p=np.array(go(a,b))
                if len(p)<9: continue
                g=LineString(np.c_[(p[:,1]+.5)*r-EXT,EXT-(p[:,0]+.5)*r]).simplify(.45)
                e=[g0(dN,g,0)<1.6,g0(dN,g,-1)<1.6]; pv=min(g0(dP,g,0),g0(dP,g,-1))<1.4; hug=(at(dH,shapely.get_coordinates(shapely.segmentize(g,.4)))<.75).mean()
                if g.length<2.6 or not all(e) or not pv or hug>.6: continue
                c=np.array(g.coords)
                for _ in range(2): c=np.r_[c[:1],np.stack([c[:-1]*.75+c[1:]*.25,c[:-1]*.25+c[1:]*.75],1).reshape(-1,2),c[-1:]]
                c=enter(enter(c)[::-1])[::-1]
                if melted(c): odd+=1; continue
                FW.append(LineString(c).buffer(.56,cap_style='flat')); FL.append(np.array(c))
_P=polys(unary_union(FW+[shapely.Polygon()])); _T=shapely.STRtree(_P); _K=[int(_T.query(g.representative_point(),predicate='intersects')[0]) for g in FW]; _n=np.bincount(_K,minlength=len(_P)); _L=np.bincount(_K,weights=[LineString(c).length for c in FL],minlength=len(_P)); _k=[i for i,a in enumerate(_K) if _n[a]<2 or _L[a]>16]; odd+=len(FW)-len(_k); FW=[FW[i] for i in _k]; FL=[FL[i] for i in _k]       # a short walk that forks is a patch of something else
far=lambda g:max((float(at(dT,shapely.get_coordinates(shapely.segmentize(q,.5))).max()) for q in polys(g)),default=0.)>1.45
C=unary_union([WALK,FM,FQ,*[q.buffer(.02) for q in polys(DR) if far(q)],*[q for q in FW if far(q)]]); C=C.buffer(.35).buffer(-.35)   # what never leaves the kerb or the walk is the gutter;                       # no slits between a drive and the walk it crosses
def mouth(q):                   # a drive gets wider toward the curb
    g=unary_union([q,q.buffer(.75).intersection(R.buffer(.3)).difference(R)]).convex_hull; return g.difference(ZF) if g.area<1.5*q.area+3 else shapely.Polygon()
C=unary_union([C,*[mouth(q) for q in polys(DR.intersection(R.buffer(1.5)).difference(R),.6)]])
C=C.difference(R.buffer(.12)).difference(HB.buffer(-.3)).buffer(-.06).buffer(.06); C=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>.6]) for q in polys(C,2)]); C=C.intersection(ALL); mC=fill(C)>0; mC&=~hm; print('concrete agrees',round(float((mC&conc).sum()/max((mC|conc).sum(),1)),3),'left out',low,'front walks',len(FW),'melted ones left out',odd,round(time.time()-t0))
for k in ('plan0.pkl','plan0.npz','marks0.pkl'):           # the bridge step would go back to them
    if os.path.exists(O+k): os.remove(O+k)
pickle.dump(dict(R=R,C=C,D=[q for q in keep if not q.is_empty and q.is_valid]+[q for _,q in FD],F=FL),open(O+'plan.pkl','wb')); np.savez_compressed(O+'plan.npz',road=np.packbits(mR),conc=np.packbits(mC&~mR))
A=np.load(O+'mosaic.npy',mmap_mode='r'); x0,y0,S_=[float(v) for v in (sys.argv[1:4] or (60,-200,200))]; a=int((x0+EXT)*8); b=int((EXT-y0)*8); k=int(S_*8); im=cv2.resize(np.array(A[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/S_
for g,c in ((R,(0,220,255)),(C,(255,120,40))):
    for q in polys(g.intersection(box(x0-5,y0-S_-5,x0+S_+5,y0+5))):
        for h in [q.exterior,*q.interiors]: cv2.polylines(im,[np.round((np.array(h.coords)-[x0,y0])*[f,-f]).astype(np.int32)],True,c,2,cv2.LINE_AA)
cv2.imwrite('/tmp/v.jpg',im)
