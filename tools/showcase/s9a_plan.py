# Draws streets, walks and drives the way they were built: streets of one width along their line, round heads of dead ends, walks at one distance from the kerb, drives with straight edges.
# The photo says where each of them is; the rules say what shape such things have. usage: s9a_plan.py [x y size] draws it on the photo
from base import *; import cv2, pickle, shapely, geopandas as gpd, sys, time
from shapely.geometry import Polygon, LineString, Point, box; from shapely.ops import unary_union, linemerge; from skimage import measure; from skimage.morphology import skeletonize
N=4096; r=.25; EXT=512; t0=time.time(); F=np.load(O+'masks.npz'); road,conc=F['road'],F['conc']; hm=F['hm']; ALL=box(-EXT,-EXT,EXT,EXT)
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
    G.sort(key=lambda p:-p.area); U=shapely.Polygon()
    for p in G: U=U.difference(p) if U.contains(p.representative_point()) else U.union(p)
    return U
def smooth(v,ok,s):
    k=np.exp(-.5*(np.arange(-int(3*s),int(3*s)+1)/s)**2); pad=len(k)//2; w=np.convolve(np.pad(ok.astype(float),pad,'reflect'),k,'valid'); return np.convolve(np.pad(np.where(ok,v,0),pad,'reflect'),k,'valid')/np.maximum(w,1e-6)
sg=gpd.read_parquet(O+'streets.parquet'); ST=sg[sg['class'].isin(['residential','tertiary','secondary','unclassified','service','unknown'])]; lines=[(c,q) for c,g in zip(ST['class'],ST.geometry) for q in (g.geoms if hasattr(g,'geoms') else [g])]; lines=[(c,q.intersection(ALL.buffer(12))) for c,q in lines]; lines=[(c,q) for c,g in lines for q in (g.geoms if hasattr(g,'geoms') else [g]) if q.length>6]
ends={}
for c,l in lines:
    for p in (l.coords[0],l.coords[-1]): k=(round(p[0],1),round(p[1],1)); ends[k]=ends.get(k,0)+1
T=[shapely.Polygon()]; W=[]; dist=cv2.distanceTransform(road.astype(np.uint8),cv2.DIST_L2,5)*r
for c,l in lines:                          # how wide, and how far beside its line on the map
    s=np.arange(0,l.length,1.); p=np.array([l.interpolate(v).coords[0] for v in s]); q=np.array([l.interpolate(min(v+.5,l.length)).coords[0] for v in s]); q0=np.array([l.interpolate(max(v-.5,0)).coords[0] for v in s]); t=(q-q0)/np.maximum(np.hypot(*(q-q0).T),1e-6)[:,None]; n=np.c_[-t[:,1],t[:,0]]; d=np.arange(-11,11.01,.25); m=np.stack([at(road,p+n*k) for k in d],1)>0; mid=len(d)//2; L=np.full(len(s),np.nan); R=L.copy()
    for i in range(len(s)):
        o=[k for k in range(mid-12,mid+13) if m[i,k]]
        if not o: continue
        k=min(o,key=lambda k:abs(k-mid)); a=k
        while a>0 and m[i,a-1]: a-=1
        b=k
        while b<len(d)-1 and m[i,b+1]: b+=1
        if 2.2<d[b]-d[a]<(12.5 if c!='service' else 9): L[i],R[i]=d[a]-.125,d[b]+.125
    ok=~np.isnan(L)
    if ok.mean()<.35 or ok.sum()<5: continue
    w=np.median((R-L)[ok]); keep=ok&(abs(R-L-w)<1.3)
    if keep.sum()<4: continue
    w=np.median((R-L)[keep]); off=smooth((L+R)/2,keep,9.); e=p+n*off[:,None]; e=np.r_[e,[np.array(l.coords[-1])+n[-1]*off[-1]]]; g=LineString(e).simplify(.05).buffer(w/2,cap_style='flat',join_style='round'); T.append(g); W.append((c,round(w,1)))
    for end,u in ((l.coords[0],off[0]),(l.coords[-1],off[-1])):
        k=(round(end[0],1),round(end[1],1)); pe=np.array(end)
        T.append(Point(pe+(n[0]*off[0] if u==off[0] else n[-1]*off[-1])).buffer(w/2*.98))
        if ends[k]==1 and abs(pe).max()<EXT-8 and c!='service' and min((o.distance(Point(pe)) for _,o in lines if o is not l),default=99)>9:
            i,j=int((pe[0]+EXT)/r),int((EXT-pe[1])/r); z=int(13/r); sub=dist[max(j-z,0):j+z,max(i-z,0):i+z]; jj,ii=np.unravel_index(np.argmax(sub),sub.shape); R0=sub.max(); cc=np.array([(ii+max(i-z,0)+.5)*r-EXT,EXT-(jj+max(j-z,0)+.5)*r])
            if R0>w/2*1.3: T.append(Point(cc).buffer(R0+.15,quad_segs=24)); T.append(LineString([pe+n[0]*0,cc]).buffer(w/2))
R=unary_union(T); isl=trace(~road&(cv2.dilate(road.astype(np.uint8),np.ones((3,3)))>=0),1.2); isl=[q for q in polys(isl) if 6<q.area<900]; R=R.buffer(5,quad_segs=8).buffer(-5,quad_segs=8)
rest=cv2.morphologyEx((road&(fill(R.buffer(1.3))==0)).astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(13,13)))>0
def straight(g,axes,tol=.45,turn=16):
    """edges that nearly follow one of the axes follow it; then the corners are where edges meet"""
    g=g.simplify(tol)
    out=[]
    for ring in [g.exterior,*g.interiors]:
        c=np.array(ring.coords)[:-1,:2]
        if len(c)<3 or Polygon(c).area<1.: continue
        d=np.roll(c,-1,0)-c; L=np.hypot(*d.T); a=np.arctan2(d[:,1],d[:,0]); mid=(c+np.roll(c,-1,0))/2; A=np.array([x+k*np.pi/2 for x in axes for k in range(4)]); df=np.abs((a[:,None]-A[None]+np.pi)%(2*np.pi)-np.pi); k=df.argmin(1); a=np.where((df.min(1)<np.radians(turn))&(L>.9),A[k],a); n=len(c); P=[]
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
lots=clean(trace(rest,1.5).buffer(1.),110,.8); R=unary_union([R,*[q.buffer(.9) for q in lots]]).buffer(1.5).buffer(-1.5)
R=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>2500 or road[fill(Polygon(h))>0].mean()<.2]) for q in polys(R)]); isl=[q.convex_hull if q.area/q.convex_hull.area>.72 else q for q in isl]; R=R.difference(unary_union([q.buffer(2,quad_segs=6).buffer(-2) for q in isl if q.representative_point().within(R) and at(road,np.array(q.representative_point().coords[0]))[0]==0]+[shapely.Polygon()])).intersection(ALL); R=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>7]) for q in polys(R,30)])
mR=fill(R)>0; hit=(mR&road).sum()/max((mR|road).sum(),1); print('streets',len(W),'agree with the photo',round(float(hit),3),round(time.time()-t0)); print({c:np.round(np.percentile([w for k,w in W if k==c],[10,50,90]),1).tolist() for c in set(k for k,_ in W)})
# walks: the best distance from the kerb for each street, then where along it there is one
dR=cv2.distanceTransform((~mR).astype(np.uint8),cv2.DIST_L2,5)*r; pave=(conc|(road&~mR))&~hm; WALK=[]; seg=TR
P=[];S=[]
for q in polys(R):
    for ring in [q.exterior]:
        s=np.arange(0,ring.length,1.); P.append(np.array([ring.interpolate(v).coords[0] for v in s])); S.append(len(s))
P=np.concatenate(P); near=np.array([TR.nearest(Point(p)) for p in P]); cls=[lines[i][0] for i in near]; side=np.array([np.sign(np.cross(*(np.r_[np.array(SL[i].interpolate(min(SL[i].project(Point(p))+1,SL[i].length)).coords[0])-np.array(SL[i].interpolate(max(SL[i].project(Point(p))-1,0)).coords[0]),0],np.r_[p-np.array(SL[i].interpolate(SL[i].project(Point(p))).coords[0]),0]))[2]) for p,i in zip(P,near)]); 
k0=0; bins=np.arange(.9,6.01,.25)
def runs(on,lo,hi):
    """closes gaps under hi samples, then drops runs under lo; the line is a ring"""
    on=on.copy()
    for v,k in ((False,hi),(True,lo)):
        ch=np.flatnonzero(np.diff(np.r_[on[-1],on].astype(int))!=0)
        if len(ch)<2: continue
        for a,b in zip(ch,np.r_[ch[1:],ch[0]+len(on)]):
            if on[a]==v and b-a<k: on[np.arange(a,b)%len(on)]=not v
    return on
from scipy.ndimage import gaussian_filter1d, median_filter
for n_ in S:
    p=P[k0:k0+n_]; k0+=n_
    if n_<60: continue
    t=np.roll(p,-3,0)-np.roll(p,3,0); t/=np.maximum(np.hypot(*t.T),1e-6)[:,None]; o=np.c_[t[:,1],-t[:,0]]; test=p+o*.8; o=np.where((at(mR,test)>0)[:,None],-o,o); occ=np.stack([at(pave,p+o*d) for d in bins],1).astype(float); far=np.stack([at(mR,p+o*d) for d in bins],1); occ=np.where(far>0,0,occ)
    sm=gaussian_filter1d(occ,11,axis=0,mode='wrap'); K=len(bins)-4; w=np.stack([sm[:,b:b+5].mean(1)-(.5*sm[:,b-2:b].mean(1) if b>1 else 0)-(.35*sm[:,b+5:b+8].mean(1) if b+6<len(bins) else 0) for b in range(K)],1); best=median_filter(w.argmax(1),41,mode='wrap'); sc=w[np.arange(n_),best]; on=runs((sc>.19)&(bins[best]>1.),30,30); d0=gaussian_filter1d(median_filter(bins[best],31,mode='wrap'),4,mode='wrap'); inn=p+o*d0[:,None]; out=p+o*(d0+1.4)[:,None]
    if not on.any(): continue
    ch=np.flatnonzero(np.diff(np.r_[on[-1],on].astype(int))!=0); sp=[(a,b) for a,b in zip(ch,np.r_[ch[1:],ch[0]+n_]) if on[a]] if len(ch) else [(0,n_+1)]; sp=[(a,b) for a,b in sp if np.median(d0[np.arange(a,b)%n_])>1.2 and np.median(sc[np.arange(a,b)%n_])>.25]
    for a,b in sp:
        j=np.arange(a,b)%n_
        for q in range(0,len(j)-1,12):
            e=j[q:q+13]; g=Polygon(np.r_[inn[e],out[e][::-1]]).buffer(0)
            if g.area<60: WALK.append(g.buffer(.02))
WALK=unary_union(WALK+[shapely.Polygon()]).buffer(.6).buffer(-.6); print('walks',round(WALK.area/1.4),'m',round(time.time()-t0))
# what is left: drives, patios, front walks
left=pave&(fill(unary_union([R.buffer(.1),WALK.buffer(.35)]))==0); left=cv2.morphologyEx(left.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((3,3),np.uint8)); wide=cv2.morphologyEx(left,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))>0; wide=cv2.dilate(wide.astype(np.uint8),np.ones((3,3)))>0; wide&=left>0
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
    return Polygon([p0+d*u+o*(a+b*u) for u,a,b in ((-.3,a0,b0),(u1,a0,b0),(u1,a1,b1),(-.3,a1,b1))]).buffer(0)
dt=lambda g:cv2.distanceTransform((fill(g)==0).astype(np.uint8),cv2.DIST_L2,5)*r
dT,dH,dRo=dt(touch),dt(HB),dt(R); mind=lambda d,q:float(at(d,shapely.get_coordinates(q.exterior)).min()); KP=cKDTree(P); keep=[]; low=0; nq=0
for q in clean(trace(wide,1.2),5):
    a=mind(dT,q)<.9; b=mind(dH,q)<1.3; dr=mind(dRo,q)
    if not (a or b) and q.area<120: low+=1; continue
    if not a and (q.area<8 or q.area/q.convex_hull.area<.62) : low+=1; continue
    c=q.centroid; e=P[KP.query([c.x,c.y])[1]]; d=np.array([c.x,c.y])-e; D=np.hypot(*d); done=None
    if dr<6.2 and 12<q.area<190 and D>2:
        d/=D; _,i=HK.query([c.x,c.y]); ax=[HT[i]+k*np.pi/2 for k in range(4)]; k=min(ax,key=lambda t:-(np.cos(t)*d[0]+np.sin(t)*d[1])); h=np.array([np.cos(k),np.sin(k)])
        if h@d>.94: d=h; t_=np.arange(1,40,.25); k_=np.flatnonzero(at(mR,np.array([c.x,c.y])-d*t_[:,None])>0); e=np.array([c.x,c.y])-d*(t_[k_[0]] if len(k_) else D)
        z=quad(q,e,d); 
        if z is not None and z.intersection(q).area/z.union(q).area>.55: done=z; nq+=1
    elif b and dr>6:                    # a patio is square to its house
        _,i=HK.query([c.x,c.y]); M=np.array([[np.cos(HT[i]),np.sin(HT[i])],[-np.sin(HT[i]),np.cos(HT[i])]]); v=shapely.get_coordinates(shapely.segmentize(q.exterior,.4))@M.T; l0,h0=np.percentile(v,6,axis=0),np.percentile(v,94,axis=0); z=Polygon(np.array([[l0[0],l0[1]],[h0[0],l0[1]],[h0[0],h0[1]],[l0[0],h0[1]]])@M)
        if z.intersection(q).area/z.union(q).area>.6: done=z
    keep.append(done if done is not None else q.buffer(-.6).buffer(.6))
DR=unary_union([k for k in keep if not k.is_empty]+[shapely.Polygon()]); print('drives with straight sides',nq,'of',len(keep))
thin=(left>0)&(fill(DR.buffer(.45))==0); n,l,s_,_=cv2.connectedComponentsWithStats(thin.astype(np.uint8)); thin=(s_[:,4]*r*r>2.2)[l]&(l>0); sk=skeletonize(thin); FW=[]; nb=cv2.filter2D(sk.astype(np.uint8),-1,np.array([[1,1,1],[1,0,1],[1,1,1]],np.uint8))*sk; js,is_=np.nonzero(sk); idx={(a,b) for a,b in zip(js,is_)}; seen=set()
def go(a,b):
    path=[a,b]; seen.add((a,b)); seen.add((b,a))
    while nb[b]==2:
        c=[(b[0]+y,b[1]+x) for y in(-1,0,1) for x in(-1,0,1) if (y or x) and (b[0]+y,b[1]+x) in idx and (b[0]+y,b[1]+x)!=a and ((b,(b[0]+y,b[1]+x)) not in seen)]
        if not c: break
        a,b=b,min(c,key=lambda q:abs(q[0]-b[0])+abs(q[1]-b[1])); path.append(b); seen.add((a,b)); seen.add((b,a))
        if len(path)>800: break
    return path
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
                d0,d1=c[0]-c[1],c[-1]-c[-2]; c[0]+=d0/max(np.hypot(*d0),1e-6)*.9; c[-1]+=d1/max(np.hypot(*d1),1e-6)*.9; FW.append(LineString(c).buffer(.56,cap_style='flat'))
C=unary_union([WALK,DR.buffer(.02),*FW]); C=C.buffer(.35).buffer(-.35)                       # no slits between a drive and the walk it crosses
C=unary_union([C,*[q.convex_hull for q in polys(DR.buffer(1.2).intersection(R.buffer(1.4)).difference(R).buffer(-.25),.6)]])
C=C.difference(R.buffer(.12)).difference(HB.buffer(-.3)).buffer(-.06).buffer(.06); C=unary_union([Polygon(q.exterior,[h for h in q.interiors if Polygon(h).area>.6]) for q in polys(C,2)]); C=C.intersection(ALL); mC=fill(C)>0; mC&=~hm; print('concrete agrees',round(float((mC&conc).sum()/max((mC|conc).sum(),1)),3),'left out',low,'front walks',len(FW),round(time.time()-t0))
pickle.dump(dict(R=R,C=C),open(O+'plan.pkl','wb')); np.savez_compressed(O+'plan.npz',road=np.packbits(mR),conc=np.packbits(mC&~mR))
A=np.load(O+'mosaic.npy',mmap_mode='r'); x0,y0,S_=[float(v) for v in (sys.argv[1:4] or (60,-200,200))]; a=int((x0+512)*8); b=int((512-y0)*8); k=int(S_*8); im=cv2.resize(np.array(A[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/S_
for g,c in ((R,(0,220,255)),(C,(255,120,40))):
    for q in polys(g.intersection(box(x0-5,y0-S_-5,x0+S_+5,y0+5))):
        for h in [q.exterior,*q.interiors]: cv2.polylines(im,[np.round((np.array(h.coords)-[x0,y0])*[f,-f]).astype(np.int32)],True,c,2,cv2.LINE_AA)
cv2.imwrite('/tmp/v.jpg',im)
