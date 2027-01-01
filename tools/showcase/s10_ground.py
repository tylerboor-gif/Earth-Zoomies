# The ground as finished pieces of 64 m: soil, street, concrete slabs, kerbs and water, each with its own surface
from base import *; import cv2, shapely, triangle, pickle, time, sys, geopandas as gpd
from skimage import measure; from shapely.geometry import Polygon, box, MultiPolygon; from shapely.ops import unary_union
from mesh import Mesh; from house import polys
N=N25; r=.25; F=dict(np.load(O+'fields.npz'))
def at(a,p):
    """bilinear, p in metres"""
    x=np.clip((p[:,0]+EXT)/r-.5,0,N-1.001); y=np.clip((EXT-p[:,1])/r-.5,0,N-1.001); i=x.astype(int); j=y.astype(int); f=x-i; g=y-j
    return (a[j,i]*(1-f)+a[j,i+1]*f)*(1-g)+(a[j+1,i]*(1-f)+a[j+1,i+1]*f)*g
def areas(m,s=1.6,keep=.3,simp=.05):
    a=cv2.copyMakeBorder(m.astype(np.float32),2,2,2,2,cv2.BORDER_REPLICATE); a=cv2.GaussianBlur(a,(0,0),s); a=np.pad(a,1); out=[]
    for c in measure.find_contours(a,.5):
        if len(c)<8: continue
        out.append(Polygon(np.c_[(c[:,1]-3+.5)*r-EXT,EXT-(c[:,0]-3+.5)*r]))
    out=[p.buffer(0) for p in out]; out.sort(key=lambda p:-p.area); g=None; acc=[]   # even-odd
    lab=[]; tree=shapely.STRtree(out)
    for i,p in enumerate(out):
        q=p.representative_point(); lab.append(sum(1 for j in tree.query(q,predicate='within') if out[j].area>p.area))
    G=unary_union([p for p,l in zip(out,lab) if l%2==0 and True]); 
    for lv in range(max(lab)+1):
        U=unary_union([p for p,l in zip(out,lab) if l==lv]); G=U if lv==0 else (G.difference(U) if lv%2 else G.union(U))
    G=G.simplify(simp).buffer(-keep).buffer(2*keep).buffer(-keep).simplify(simp*.6); return G.intersection(box(-EXT,-EXT,EXT,EXT))
def c2(a,b): return a[:,0]*b[:,1]-a[:,1]*b[:,0]
def tri(p,area,seg,fine=None):
    p=shapely.segmentize(p,seg); V=[];S=[];H=[]
    for ring,hole in [(p.exterior,False)]+[(q,True) for q in p.interiors]:
        c=np.round(np.array(ring.coords)[:-1,:2],4); k=len(V); 
        if len(c)<3: continue
        V+=c.tolist(); S+=[[k+i,k+(i+1)%len(c)] for i in range(len(c))]
        if hole: H.append(Polygon(ring).representative_point().coords[0])
    d=dict(vertices=np.array(V),segments=np.array(S)); 
    if H: d['holes']=np.array(H)
    t=triangle.triangulate(d,f'pYQq22a{area}')
    if fine is not None:                   # smaller ones where the ground bends, and along the water
        for _ in range(4):
            v,k=t['vertices'],t['triangles']; c=v[k].mean(1); a=np.abs(c2(v[k[:,1]]-v[k[:,0]],v[k[:,2]]-v[k[:,0]]))/2; w=np.min([at(fine,(c+v[k[:,i]])/2) for i in range(3)]+[at(fine,c)],0)
            if (a<=w*1.05).all(): break
            t=triangle.triangulate(dict(vertices=v,triangles=k,segments=t['segments'],triangle_max_area=np.maximum(w,.08)[:,None]),'prYQq20a')
    return t['vertices'],t['triangles']
def nrm(f,p,e=.4):
    gx=(at(f,p+[e,0])-at(f,p-[e,0]))/(2*e); gy=(at(f,p+[0,e])-at(f,p-[0,e]))/(2*e); n=np.c_[-gx,-gy,np.ones(len(p))]; return n/np.linalg.norm(n,axis=1,keepdims=True)
def lay(m,slot,part,P,f,area,seg,uv=None,c=(1,1,1,1),dz=0.,fine=None):
    """c: a colour, or what gives one for each corner"""
    for q in polys(P,.02):
        try: v,t=tri(q,area,seg,fine)
        except Exception as e: print('tri',e); continue
        a=c2(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); t=np.where((a<0)[:,None],t[:,::-1],t); m.add(slot,part,np.c_[v,at(f,v)+dz],nrm(f,v),v if uv is None else uv(v),c(v) if callable(c) else c,t)
def rings(P): return [np.array(q.coords)[:,:2] for g in polys(P,.01) for q in [g.exterior,*g.interiors]]
def resample(c,s):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; n=max(int(round(d[-1]/s)),3); t=np.linspace(0,d[-1],n+1); return np.c_[np.interp(t,d,c[:,0]),np.interp(t,d,c[:,1])],t
def skirt(m,slot,part,P,f,depth,c,edge=None):
    for ring in rings(P):
        p,s=resample(ring,1.2) if len(ring)>4 else (shapely.get_coordinates(shapely.segmentize(shapely.LineString(ring),1.2)),None)
        d=np.diff(p,axis=0); L=np.hypot(*d.T); s=np.r_[0,np.cumsum(L)]; ok=L>1e-6; n=np.c_[d[:,1],-d[:,0]]/np.maximum(L,1e-9)[:,None]; z=at(f,p)
        A=np.c_[p[:-1],z[:-1]-depth];B=np.c_[p[1:],z[1:]-depth];C=np.c_[p[1:],z[1:]];D=np.c_[p[:-1],z[:-1]]; k=len(A); V=np.stack([A,B,C,D],1)[ok].reshape(-1,3); U=np.stack([np.c_[s[:-1],0*s[1:]],np.c_[s[1:],0*s[1:]],np.c_[s[1:],0*s[1:]+depth],np.c_[s[:-1],0*s[1:]+depth]],1)[ok].reshape(-1,2); NN=np.repeat(np.c_[n,0*L][ok],4,0); i=np.arange(ok.sum())*4
        m.add(slot,part,V,NN,U,c,np.r_[np.c_[i,i+1,i+2],np.c_[i,i+2,i+3]])
def kerbs(M,R):
    """gutter and kerb along every street edge. rings of a shapely polygon run counter-clockwise outside, so the soil is to the right"""
    for g in polys(R.normalize(),1):
        g=shapely.geometry.polygon.orient(g,1.)
        for ring in [g.exterior,*g.interiors]:
            p,s=resample(np.array(ring.coords)[:,:2],.7)
            if len(p)<5: continue
            t=np.roll(p[:-1],-1,0)-np.roll(p[:-1],1,0); t/=np.maximum(np.hypot(*t.T),1e-9)[:,None]; n=np.c_[t[:,1],-t[:,0]]; n=np.r_[n,n[:1]]
            inn=(abs(p)<CUT).all(1); inn[:-1]|=inn[1:]; inn[1:]|=inn[:-1]; z=at(F['zr'],p-n*.3); k=at(F['kerb'],p+n*.35); k=np.convolve(np.r_[k[-3:-1],k,k[1:3]],[.1,.2,.4,.2,.1],'same')[2:-2]
            pr=[(-.52,0*k+.004),(-.03,0*k-.012),(0*k,k-.022),(.022+0*k,k-.004),(.05+0*k,k),(.155+0*k,k),(.155+0*k,k-.3)]; pr=[(np.broadcast_to(a,k.shape),b) for a,b in pr]
            for a in range(0,len(p)-1,40):
                b=min(a+40,len(p)-1); q=p[(a+b)//2]; ti=(int(np.clip((q[0]+CUT)//64,0,15)),int(np.clip((CUT-q[1])//64,0,15))); m=M[ti]; u=0.
                if not inn[a:b+1].any(): continue
                for (d0,z0),(d1,z1) in zip(pr,pr[1:]):
                    e=slice(a,b+1); A=np.c_[p[e]+n[e]*d0[e,None],z[e]+z0[e]]; C=np.c_[p[e]+n[e]*d1[e,None],z[e]+z1[e]]; w=np.hypot(d1[e]-d0[e],z1[e]-z0[e]); K=b-a+1; nn=np.c_[-n[e]*(z1-z0)[e,None],(d1-d0)[e]]; nn/=np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-9)
                    i=np.arange(K-1); j=i[inn[a:b]&inn[a+1:b+1]]; m.add('concrete','detail',np.r_[A,C],np.r_[nn,nn],np.r_[np.c_[s[e],0*w+u],np.c_[s[e],w+u]],[.92,.91,.88,1.],np.r_[np.c_[j,j+K+1,j+1],np.c_[j,j+K,j+K+1]]); u+=float(np.median(w))
_S={}; LAP=.25      # m, that much a piece reaches over its edge, so that no slit shows between neighbours
def frame(sg):
    """directions of the nearest street, for joints in walks and drives"""
    L=[q for g in sg.geometry[~sg['class'].isin(['footway','path'])] for q in (g.geoms if hasattr(g,'geoms') else [g])]; t=shapely.STRtree(L); return L,t
def cuv(v):
    L,t=_S['fr']; P=shapely.points(v); i=t.nearest(P); l=np.array(L,object)[i]; s=shapely.line_locate_point(l,P); d=shapely.distance(P,shapely.line_interpolate_point(l,s)); return np.c_[s,d]
def one(ij):
    i,j=ij; x0,y1=-CUT+i*64,CUT-j*64; T=box(x0-LAP*(i==0),y1-64-LAP*(j==15),x0+64+LAP*(i==15),y1+LAP*(j==0)); m=Mesh(); R,C,W_=_S['R'],_S['C'],_S['W']; Tb=T
    cl=lambda g:shapely.intersection(shapely.set_precision(g.intersection(T.buffer(1)),1e-4),T)
    R1=cl(_S['Ri']); lay(m,'asphalt','foundation',R1,F['zr'],5.,1.6,c=[1,1,1,1.])
    for k in _S['MT'].query(T):
        q=_S['M'][k]
        if x0<=q.centroid.x<x0+64 and y1-64<=q.centroid.y<y1: lay(m,'paint','detail',shapely.intersection(q,_S['Ri']),F['zr'],3.,1.2,c=[*[_S['Mc'][k]]*3,1.],dz=.015)
    S=T.difference(shapely.union_all([cl(_S['Ro']),cl(_S['Ci'])])); lay(m,'soil','foundation',S,_S['soil'],4.,1.6,c=[1,1,1,1.],fine=_S['fine'])
    for q in polys(cl(C),.05): 
        lay(m,'concrete','foundation',q,F['zc'],4.,1.2,uv=cuv,c=lambda v:np.c_[np.tile([.95,.94,.90],(len(v),1)),np.clip(at(F['dR'],v)/25.,0,.98)])
    skirt(m,'concrete','foundation',cl(C),F['zc'],.5,[.9,.89,.85,1.])
    for q in polys(cl(W_),.05):
        c=q.representative_point(); z=at(np.nan_to_num(F['level'],nan=0),np.array([[c.x,c.y]]))[0]; k=_S['lev'](q)
        v,t=tri(q,30.,4.); a=c2(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); t=np.where((a<0)[:,None],t[:,::-1],t); m.add('water' if k[1]>150 else 'pool','glass',np.c_[v,np.full(len(v),k[0])],[0,0,1.],v,[1,1,1,1.],t)
    # the edge of the whole area goes down a little, so that no crack shows
    E_=CUT+LAP; edge=T.boundary.intersection(box(-E_,-E_,E_,E_).boundary)
    if edge.length>1:
        for l in (edge.geoms if hasattr(edge,'geoms') else [edge]):
            if l.length<1: continue
            p=shapely.get_coordinates(shapely.segmentize(l,1.)); ce=(p[0]+p[-1])/2; d=np.diff(p,axis=0); 

            z=at(_S['soil'],p); o=np.sign(ce)*(abs(ce)>CUT-1); 
            for a in range(len(p)-1):
                A,B_=(p[a],z[a]),(p[a+1],z[a+1]); q=[np.r_[A[0],A[1]-4],np.r_[B_[0],B_[1]-4],np.r_[B_[0],B_[1]],np.r_[A[0],A[1]]]; nn=np.cross(q[1]-q[0],q[2]-q[0])
                if nn[:2]@o<0: q=q[::-1]
                m.quad('soil','foundation',q,[1,1,1,1.])
    return ij,m
def _near(a):
    """a small slab is real beside a house; alone on a lawn it is something else that looked grey"""
    if 'hm' not in _S: _S['hm']=cv2.dilate((F['hm']!=0).astype(np.uint8),np.ones((11,11)))
    return at(_S['hm'],shapely.get_coordinates(a)).max()>0
def prepare():
    q=pickle.load(open(O+'plan.pkl','rb')); R,C=q['R'].simplify(.03),q['C'].simplify(.05); C=unary_union([Polygon(a.exterior,[h for h in a.interiors if Polygon(h).area>2.5]) for a in polys(C,1.5) if a.area>8 or _near(a)]); W=areas(F['water'],2.2,.4).difference(R.buffer(.6)).difference(C.buffer(.05))
    Ro=R.buffer(.12); C=C.difference(R.buffer(.13)).buffer(-.05,join_style='mitre').buffer(.05,join_style='mitre').simplify(.04); _S.update(R=R,Ri=R.buffer(-.5),Ro=Ro,C=C,Ci=C.buffer(-.1),W=W.buffer(.35))
    M=pickle.load(open(O+'marks.pkl','rb')); e=np.c_[np.cos(M[:,4]),np.sin(M[:,4])]; o=np.c_[-e[:,1],e[:,0]]; _S['M']=[Polygon([p[:2]+d*p[2]*a+n*p[3]*b for a,b in ((-1,-1),(1,-1),(1,1),(-1,1))]) for p,d,n in zip(M,e,o)]; _S['MT']=shapely.STRtree(_S['M']); _S['Mc']=np.where(M[:,5]==2,.66,.8)
    lv=F['level']; wd=cv2.distanceTransform(F['water'].astype(np.uint8),cv2.DIST_L2,5)*r; bl=cv2.dilate(np.nan_to_num(lv,nan=-1e4),np.ones((7,7))); s=np.where(bl>-1e3,np.where(wd>0,np.minimum(F['soil'],bl-.1-1.6*np.clip(wd/5,0,1)),F['soil']),F['soil']); _S['soil']=cv2.GaussianBlur(s.astype(np.float32),(0,0),.8); _S['soil'][wd<=0]=F['soil'][wd<=0]
    # open lawn without the small waves of the laser scan, which a low sun draws as rows of ripples
    far=np.minimum(np.minimum(F['dR'],F['dC'])-.4,(cv2.distanceTransform((~F['water']).astype(np.uint8),cv2.DIST_L2,5)*r-1.)); w=np.clip(far/1.6,0,1).astype(np.float32); _S['soil']+=(cv2.GaussianBlur(_S['soil'],(0,0),4.)-_S['soil'])*w
    # how large a triangle may be: two centimetres off the true ground at most, a third of a square metre along the shore, so that low sun draws no edges on a bank
    q=cv2.GaussianBlur(_S['soil'].astype(np.float32),(0,0),2.4); d2=lambda y,x:abs(np.roll(q,(y,x),(0,1))-2*q+np.roll(q,(-y,-x),(0,1)))/((y*y+x*x)*r*r); bend=cv2.dilate(np.max([d2(0,2),d2(2,0),d2(2,2),d2(2,-2)],0),np.ones((5,5)))
    slope=np.hypot(cv2.Sobel(q,cv2.CV_32F,1,0,ksize=3),cv2.Sobel(q,cv2.CV_32F,0,1,ksize=3))/8/r; shore=cv2.distanceTransform((~F['water']).astype(np.uint8),cv2.DIST_L2,5)*r; fine=np.clip(.43*8*.02/np.maximum(bend,1e-3),.3,4.); fine=np.where(slope>.22,np.minimum(fine,.8),fine); _S['fine']=np.where((shore<3.5)&(wd<1.5),np.minimum(fine,.3),fine).astype(np.float32); print('fine ground',[round(float(x),2) for x in np.percentile(_S['fine'],[1,5,25,50])])
    n,l,st,_=cv2.connectedComponentsWithStats(F['water'].astype(np.uint8)); ar=st[:,4]*r*r
    def lev(q):
        c=np.array(shapely.get_coordinates(q)); i=np.clip(((c[:,0]+EXT)/r).astype(int),0,N-1); j=np.clip(((EXT-c[:,1])/r).astype(int),0,N-1); m=np.zeros((N,N),np.uint8) if False else None
        p=q.representative_point(); a=int(np.clip((p.x+EXT)/r,3,N-4)); b=int(np.clip((EXT-p.y)/r,3,N-4)); w=l[b-3:b+4,a-3:a+4]; w=w[w>0]
        if len(w)==0: w=l[j,i]; w=w[w>0]
        if len(w)==0: return -100.,0
        k=np.bincount(w).argmax(); return float(np.nanmedian(lv[l==k])),ar[k]
    _S['lev']=lev; _S['fr']=frame(gpd.read_parquet(O+'streets.parquet')); return _S
if __name__=='__main__':
    import multiprocessing as mp; t=time.time(); prepare(); print('areas',round(time.time()-t),len(polys(_S['R'])),len(polys(_S['C'])),len(polys(_S['W'])))
    with mp.Pool(3) as p: M=dict(p.imap_unordered(one,[(i,j) for i in range(16) for j in range(16)],chunksize=4))
    print('laid',round(time.time()-t)); kerbs(M,_S['R']); G={k:m.done() for k,m in M.items()}; pickle.dump(G,open(O+'ground_tiles.pkl','wb')); n={}
    for g in G.values():
        for s,e in g.items(): n[s]=n.get(s,0)+len(e['t'])
    print(n,round(time.time()-t)); pickle.dump({k:_S[k] for k in('R','C','W')},open(O+'areas.pkl','wb')); np.save(O+'soil.npy',_S['soil'])
