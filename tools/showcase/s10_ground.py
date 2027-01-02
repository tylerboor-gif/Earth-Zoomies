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
    V,S=np.array(V),np.array(S); u,first,k=np.unique(V,axis=0,return_index=True,return_inverse=True)
    if len(u)<len(V): S=first[k.reshape(-1)][S]; S=S[S[:,0]!=S[:,1]]; use=np.sort(first); S=np.searchsorted(use,S); V=V[use]   # a hole that touches the outside: the same corner twice crashes Triangle
    d=dict(vertices=V,segments=S)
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
        a=c2(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); t=np.where((a<0)[:,None],t[:,::-1],t); w=v
        if uv is not None: w,k,t=uv(v,t); v=v[k]
        m.add(slot,part,np.c_[v,at(f,v)+dz],nrm(f,v),w,c(v) if callable(c) else c,t)
def rings(P): return [np.array(q.coords)[:,:2] for g in polys(P,.01) for q in [g.exterior,*g.interiors]]
def resample(c,s):
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(c,axis=0).T))]; n=max(int(round(d[-1]/s)),3); t=np.linspace(0,d[-1],n+1); return np.c_[np.interp(t,d,c[:,0]),np.interp(t,d,c[:,1])],t
def skirt(m,slot,part,P,f,depth,c,edge=None):
    for ring in [np.array(q.coords)[:,:2] for g in polys(P,.01) for g in [shapely.geometry.polygon.orient(g,1.)] for q in (g.exterior,*g.interiors)]:      # the inside always to the left, or a side looks inward and the game leaves it out: black lines along every slab
        p,s=resample(ring,1.2) if len(ring)>4 else (shapely.get_coordinates(shapely.segmentize(shapely.LineString(ring),1.2)),None)
        d=np.diff(p,axis=0); L=np.hypot(*d.T); s=np.r_[0,np.cumsum(L)]; ok=L>1e-6; n=np.c_[d[:,1],-d[:,0]]/np.maximum(L,1e-9)[:,None]; z=at(f,p)
        A=np.c_[p[:-1],z[:-1]-depth];B=np.c_[p[1:],z[1:]-depth];C=np.c_[p[1:],z[1:]];D=np.c_[p[:-1],z[:-1]]; k=len(A); V=np.stack([A,B,C,D],1)[ok].reshape(-1,3); U=np.stack([np.c_[s[:-1],0*s[1:]],np.c_[s[1:],0*s[1:]],np.c_[s[1:],0*s[1:]+depth],np.c_[s[:-1],0*s[1:]+depth]],1)[ok].reshape(-1,2); NN=np.repeat(np.c_[n,0*L][ok],4,0); i=np.arange(ok.sum())*4
        m.add(slot,part,V,NN,U,c,np.r_[np.c_[i,i+1,i+2],np.c_[i,i+2,i+3]])
def kerbs(M,R):
    _S['joint']=unary_union([b['deck'].ring(1.2,1.2) for b in _S['B']]+[Polygon()])
    """gutter and kerb along every street edge. rings of a shapely polygon run counter-clockwise outside, so the soil is to the right"""
    for g in polys(R.normalize(),1):
        g=shapely.geometry.polygon.orient(g,1.)
        for ring in [g.exterior,*g.interiors]:
            p,s=resample(np.array(ring.coords)[:,:2],.7)
            if len(p)<5: continue
            t=np.roll(p[:-1],-1,0)-np.roll(p[:-1],1,0); t/=np.maximum(np.hypot(*t.T),1e-9)[:,None]; n=np.c_[t[:,1],-t[:,0]]; n=np.r_[n,n[:1]]
            inn=(abs(p)<CUT).all(1)&~shapely.contains_xy(_S['joint'],p[:,0],p[:,1]); inn[:-1]|=inn[1:]; inn[1:]|=inn[:-1]; z=at(F['zr'],p-n*.3); k=at(F['kerb'],p+n*.35); k=np.convolve(np.r_[k[-3:-1],k,k[1:3]],[.1,.2,.4,.2,.1],'same')[2:-2]
            pr=[(-.52,0*k+.004),(-.03,0*k-.012),(0*k,k-.022),(.022+0*k,k-.004),(.05+0*k,k),(.155+0*k,k),(.155+0*k,k-.3)]; pr=[(np.broadcast_to(a,k.shape),b) for a,b in pr]
            for a in range(0,len(p)-1,40):
                b=min(a+40,len(p)-1); q=p[(a+b)//2]; ti=(int(np.clip((q[0]+CUT)//64,0,15)),int(np.clip((CUT-q[1])//64,0,15))); m=M[ti]; u=0.
                if not inn[a:b+1].any(): continue
                for (d0,z0),(d1,z1) in zip(pr,pr[1:]):
                    e=slice(a,b+1); A=np.c_[p[e]+n[e]*d0[e,None],z[e]+z0[e]]; C=np.c_[p[e]+n[e]*d1[e,None],z[e]+z1[e]]; w=np.hypot(d1[e]-d0[e],z1[e]-z0[e]); K=b-a+1; nn=np.c_[-n[e]*(z1-z0)[e,None],(d1-d0)[e]]; nn/=np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-9)
                    i=np.arange(K-1); j=i[inn[a:b]&inn[a+1:b+1]]; m.add('concrete','detail',np.r_[A,C],np.r_[nn,nn],np.r_[np.c_[s[e],0*w+u],np.c_[s[e],w+u]],[.92,.91,.88,1.],np.r_[np.c_[j,j+K+1,j+1],np.c_[j,j+K,j+K+1]]); u+=float(np.median(w))
def strip(m,slot,part,P,prof,c,f=None,flip=False):
    """a profile drawn along a line: P (k,2) in plan with z (k), prof: (sideways to the left, up) in order, seen from the line's start with the outside on the left of each step"""
    xy,z=P; t=np.gradient(xy,axis=0); t/=np.maximum(np.hypot(*t.T),1e-9)[:,None]; n=np.c_[-t[:,1],t[:,0]]; s=np.r_[0,np.cumsum(np.hypot(*np.diff(xy,axis=0).T))]; u=0.; K=len(xy)
    for (a0,h0),(a1,h1) in zip(prof,prof[1:]):
        A=np.c_[xy+n*a0,z+h0]; B=np.c_[xy+n*a1,z+h1]; w=np.hypot(a1-a0,h1-h0); nn=np.c_[n*(h1-h0),np.full(K,-(a1-a0))]/max(w,1e-9); nn=-nn if flip else nn; i=np.arange(K-1); q=np.r_[np.c_[i,i+K+1,i+1],np.c_[i,i+K,i+K+1]]; m.add(slot,part,np.r_[A,B],np.r_[nn,nn],np.r_[np.c_[s,0*s+u],np.c_[s,0*s+u+w]],c,q if flip else q[:,::-1]); u+=w
def tile_of(M,q): return M[(int(np.clip((q[0]+CUT)//64,0,15)),int(np.clip((CUT-q[1])//64,0,15)))]
WALL=[(.30,0.),(.30,.08),(.18,.33),(.09,.82),(-.09,.82),(-.18,.33),(-.30,.08),(-.30,0.)]
def rails(M):
    """walls between carriageways, and guard rails on their posts"""
    if not os.path.exists(O+'rails.pkl'): return
    f=_S['top']; n_=0
    for w in pickle.load(open(O+'rails.pkl','rb')):
        p=shapely.get_coordinates(shapely.segmentize(w['line'],2.)); p,_=resample(p,2.)
        for a in range(0,len(p)-1,12):
            q=p[a:min(a+13,len(p))]; c=q[len(q)//2]
            if not (abs(c)<CUT).all(): continue
            m=tile_of(M,c); z=at(f,q); z=z if w['wall'] else at(_S['soil'],q); n_+=1
            if w['wall']: strip(m,'concrete','foundation',(q,z-.03),WALL,[.96,.95,.92,1.])
            else:
                strip(m,'concrete','detail',(q,z),[(.05,.44),(.09,.50),(.05,.59),(.09,.68),(.05,.75),(.0,.75),(.04,.68),(0.,.59),(.04,.50),(0.,.44),(.05,.44)],[.80,.83,.86,1.])
                for x,y in zip(q[:-1],z[:-1]): m.tube('concrete','detail',[*x,y-.2],[*x,y+.70],.055,[.72,.75,.78,1.],6)
    print('lengths of wall and rail',n_)
def bridges(M):
    for b in _S['B']:
        d=b['deck']; E=lambda v:d.ends(v); Z=lambda p:at(_S['zb'],p); SL,GI=.24,1.45; con=[.90,.89,.85,1.]; L=np.array([.95,.95,.95,1.])
        def along(v,g0=0.,g1=0.): a,c=E(v); k=max(int((c+g1-a-g0)/3.),2); return d.xy(np.linspace(a+g0,c+g1,k+1),v)
        def run(v,prof,c=con,z=0.,flip=False,**k):
            p=along(v,**k); h=Z(p)+z
            for a in range(0,len(p)-1,8): e=slice(a,min(a+9,len(p))); q=p[e]; strip(tile_of(M,q[len(q)//2]),'concrete','foundation',(q,h[e]),prof,c,flip=flip)
        # side walls, their feet sloped towards the street
        run(d.lo,[(0.,-SL),(0.,.84),(.20,.84),(.28,.32),(.42,-.02)],flip=True); run(d.hi,[(0.,-SL),(0.,.84),(-.20,.84),(-.28,.32),(-.42,-.02)])
        for v,s in ((d.lo,1),(d.hi,-1)):
            for k,g in ((0,1),(1,-1)):
                x=E(v)[k]; p=[d.xy(x,v+s*o) for o in (0.,.20,.28,.42)]; z=Z(np.array(p)); q=[np.r_[p[0],z[0]-SL],np.r_[p[0],z[0]+.84],np.r_[p[1],z[1]+.84],np.r_[p[2],z[2]+.32],np.r_[p[3],z[3]-.02],np.r_[p[3],z[3]-SL]]; V=np.array(q); n=np.array([*(-g*d.e),0.]); t=np.array([[0,i,i+1] for i in range(1,5)]); cr=np.cross(V[1]-V[0],V[2]-V[0])@n; tile_of(M,p[0]).add('concrete','foundation',V,n,V[:,1:],con,t if cr>0 else t[:,::-1])
        # the slab from below, and the girders it lies on
        w=np.linspace(d.lo,d.hi,max(int((d.hi-d.lo)/4),2)+1)
        for u,v in zip(w,w[1:]): run(u,[(0.,-SL),(v-u,-SL)],flip=False)
        for v in np.linspace(d.lo+1.1,d.hi-1.1,max(int(round((d.hi-d.lo-2.2)/2.6)),1)+1): run(v,[(-.10,-SL),(-.10,-SL-GI+.22),(-.30,-SL-GI+.16),(-.30,-SL-GI),(.30,-SL-GI),(.30,-SL-GI+.16),(.10,-SL-GI+.22),(.10,-SL)],flip=False,g0=.5,g1=-.5)
        # rows of columns beside the streets below and between two carriageways, in the slant of the bridge's ends
        sk=lambda v:np.polyval(d.e0,v)-np.polyval(d.e0,0.); w=d.hi-d.lo; V=np.linspace(d.lo+1.6,d.hi-1.6,max(int(round((w-3.2)/5.4)),1)+1); U=b['under']; a,c=E(0.); rows=[]; free=lambda s:not shapely.intersects_xy(U.buffer(.9),*d.xy(s+sk(V),V).T).any(); high=lambda s:float(np.median(Z(d.xy(s+sk(V),V))-at(_S['soil'],d.xy(s+sk(V),V))))
        S=np.arange(a+5,c-5,.5); F_=np.array([free(s) for s in S])
        for i in np.flatnonzero(np.diff(F_.astype(int))): s=S[i]-.8 if F_[i] else S[i+1]+.8; rows+= [s] if high(s)>3. else []
        x=sorted(getattr(d,'cross',[])); rows+=[(u+v)/2 for u,v in zip(x,x[1:]) if 9<(v-u)<34]
        for s in rows:
            P=d.xy(s+sk(V),V); g=at(_S['soil'],P); z=Z(P)-SL-GI
            for p,h,t in zip(P,g,z): tile_of(M,p).tube('concrete','foundation',[*p,h-.6],[*p,t-.9],.50,con,18)
            k=np.linspace(d.lo+.4,d.hi-.4,7); q=d.xy(s+sk(k),k); h=Z(q)-SL-GI; strip(tile_of(M,q[3]),'concrete','foundation',(q,h),[(.65,-.55),(.65,0.),(-.65,0.),(-.65,-.55),(-.5,-.95),(.5,-.95),(.65,-.55)],con)
            for e_,g_ in ((0,-1),(-1,1)):
                t=(q[-1]-q[0])/np.hypot(*(q[-1]-q[0])); o=np.array([-t[1],t[0]]); W=np.array([np.r_[q[e_]+o*x_,h[e_]+y_] for x_,y_ in [(.65,-.55),(.65,0.),(-.65,0.),(-.65,-.55),(-.5,-.95),(.5,-.95)]]); n=np.array([*(t*g_),0.]); T=np.array([[0,i,i+1] for i in range(1,5)]); tile_of(M,q[3]).add('concrete','foundation',W,n,W[:,1:],con,T if np.cross(W[1]-W[0],W[2]-W[0])@n>0 else T[:,::-1])
        # a wall under each end
        for k,g in ((0,1),(1,-1)):
            v=np.linspace(d.lo+.05,d.hi-.05,7); q=d.xy(np.array([E(y)[k] for y in v])+g*1.1,v); h=Z(q)-SL; low=at(_S['soil'],q)-1.5; n=np.array([*(g*d.e),0.])
            for i in range(6): W=np.array([[*q[i],low[i]],[*q[i+1],low[i+1]],[*q[i+1],h[i+1]],[*q[i],h[i]]]); W=W if np.cross(W[1]-W[0],W[2]-W[0])@n>0 else W[::-1]; tile_of(M,q[i]).quad('concrete','foundation',W,con)
        print('bridge at',d.c.round(),'rows of columns',len(rows),np.round(rows,1),'joins the street within',b['step'])
def _sink(d):
    """the ground below a deck stays clear of it, also right at its ends"""
    x0,y0,x1,y1=d.P.bounds; i0,i1=max(int((x0+EXT)/r)-1,0),min(int((x1+EXT)/r)+2,N); j0,j1=max(int((EXT-y1)/r)-1,0),min(int((EXT-y0)/r)+2,N); X,Y=np.meshgrid((np.arange(i0,i1)+.5)*r-EXT,EXT-(np.arange(j0,j1)+.5)*r); o=shapely.contains_xy(d.ring(-.1,-.05),X,Y); e=(slice(j0,j1),slice(i0,i1)); w=_S['soil'][e]; w[o]=np.minimum(w[o],_S['zb'][e][o]-.5); _S['fine'][e][o]=np.minimum(_S['fine'][e][o],1.)
def deck_heights():
    """the decks' tops as a height map, bent at their ends to where the street comes on"""
    f=_S['soil'].copy(); _S['top']=f.copy(); _S['zb']=f
    for b in _S['B']:
        d=b['deck']; x0,y0,x1,y1=d.ring(4.,4.).bounds; i0,i1=int((x0+EXT)/r),int((x1+EXT)/r)+1; j0,j1=int((EXT-y1)/r),int((EXT-y0)/r)+1; i0,j0=max(i0,0),max(j0,0); i1,j1=min(i1,N),min(j1,N); X,Y=np.meshgrid((np.arange(i0,i1)+.5)*r-EXT,EXT-(np.arange(j0,j1)+.5)*r); p=np.c_[X.ravel(),Y.ravel()]; s,v=d.sd(p); z=d.z(p); e0,e1=np.polyval(d.e0,v),np.polyval(d.e1,v); k=np.linspace(d.lo+1,d.hi-1,9); b['step']=[]
        for e,g,en in ((d.e0,-1,e0),(d.e1,1,e1)):
            q=d.xy(np.polyval(e,k)+g*.8,k); on=at(F['road'].astype(np.float32),q)>.5
            if on.sum()<2: continue
            dz=at(F['zr'],q)-d.z(q); c=np.polyfit(k[on],dz[on],1); b['step'].append(round(float(abs(dz[on]).max()),2)); z+=np.polyval(c,np.clip(v,d.lo,d.hi))*np.clip(1-np.abs(s-en)/9.,0,1)**1.5
        o=(s>e0-3.5)&(s<e1+3.5)&(v>d.lo-3.5)&(v<d.hi+3.5); w=f[j0:j1,i0:i1]; w[o.reshape(w.shape)]=z[o]; b['patch']=(j0,i0,w.astype(np.float32).copy())
    _S['zb']=f.astype(np.float32)
    for b in _S['B']: _sink(b['deck'])
_S={}; LAP=.25      # m, that much a piece reaches over its edge, so that no slit shows between neighbours
def frame(sg):
    """directions of the nearest street, for joints in walks and drives"""
    def soft(g):        # corners cut three times over: on the outer side of a sharp one there is a wedge where everything has the same number
        c=np.array(g.coords)[:,:2]
        for _ in range(3): c=np.r_[c[:1],np.stack([.75*c[:-1]+.25*c[1:],.25*c[:-1]+.75*c[1:]],1).reshape(-1,2)[1:-1],c[-1:]] if len(c)>2 else c
        return shapely.LineString(c)
    L=[soft(q) for g in sg.geometry[~sg['class'].isin(['footway','path'])] for q in (g.geoms if hasattr(g,'geoms') else [g])]; t=shapely.STRtree(L); return L,t
def cuv(v,t=None):
    """metres along the nearest street and away from it. With triangles: one street for each, or a joint would bend in the middle of a slab; then also which corner goes where"""
    L,T_=_S['fr']
    def on(v,i):
        # round the end of a street the way goes on along a circle of 11 m, else everything there would have the same number, and a drive the grain of a plank
        P,l=shapely.points(v),np.array(L,object)[i]; n=shapely.length(l); u=shapely.line_locate_point(l,P)
        for s,end,near in ((1.,u>=n-1e-6,np.maximum(n-1.5,0.)),(-1.,u<=1e-6,np.minimum(n,1.5))):
            if not end.any(): continue
            e=shapely.get_coordinates(shapely.line_interpolate_point(l[end],n[end] if s>0 else 0.)); d=e-shapely.get_coordinates(shapely.line_interpolate_point(l[end],near[end])); d/=np.maximum(np.hypot(*d.T),1e-9)[:,None]; w=v[end]-e
            u[end]+=s*11.*np.arctan2(np.maximum((w*d).sum(1),0.),np.abs(w[:,0]*d[:,1]-w[:,1]*d[:,0])+1e-9)
        return np.c_[u,shapely.distance(P,l)]
    if t is None: return on(v,T_.nearest(shapely.points(v)))
    i=T_.nearest(shapely.points(v[t].mean(1))); k=t*len(L)+i[:,None]; u,back=np.unique(k.ravel(),return_inverse=True); return on(v[u//len(L)],u%len(L)),u//len(L),back.reshape(-1,3)
def drives(R,C,D):
    """A drive is poured for itself, its joints straight along its own sides: one in the middle, one across every three metres from the sidewalk on. What belongs to one drive (the part the photo shows, the apron before the garage) goes by its largest piece"""
    D=[d for g in D for d in polys(g.simplify(.05),9.)]; t=shapely.STRtree(D); up=list(range(len(D)))
    def top(i):
        while up[i]!=i: i=up[i]
        return i
    for i,j in t.query(D,predicate='intersects').T:
        if i<j and D[i].intersection(D[j]).area>.2*min(D[i].area,D[j].area): up[top(i)]=top(j)
    G={}; [G.setdefault(top(i),[]).append(D[i]) for i in range(len(D))]; near=R.buffer(4.4).simplify(.05); shapely.prepare(near); out=[]; done=[]
    for L in sorted(G.values(),key=lambda L:-sum(d.area for d in L)):
        A=unary_union(L).buffer(.35,join_style='mitre').difference(near).intersection(C)        # a little over its edge, or a sliver of a finger's breadth stays all round
        if done: q=shapely.STRtree(done).query(A,predicate='intersects'); A=A.difference(unary_union([done[k] for k in q])) if len(q) else A
        A=unary_union(polys(A.buffer(-.1,join_style='mitre').buffer(.1,join_style='mitre'),2.)).intersection(C)
        if A.is_empty: continue
        b=max(L,key=lambda d:d.area).minimum_rotated_rectangle; k=np.array(b.exterior.coords)[:3]; c=np.array(b.centroid.coords[0]); E=[(q-p)/np.linalg.norm(q-p) for p,q in zip(k,k[1:])]; f=lambda q:at(F['dR'],np.atleast_2d(q)); e=max(E,key=lambda e:abs(f(c+e*1.5)-f(c-e*1.5))[0]); e=e if (f(c+e*1.5)-f(c-e*1.5))[0]>0 else -e
        w=np.arange(0,40,.1); h=f(c-w[:,None]*e)<=4.4; v=w[h.argmax()] if h.any() else 0.; A=shapely.segmentize(A,1.); done.append(A); out.append((A,c-e*v,e))
    return out
def one(ij):
    i,j=ij; x0,y1=-CUT+i*64,CUT-j*64; T=box(x0-LAP*(i==0),y1-64-LAP*(j==15),x0+64+LAP*(i==15),y1+LAP*(j==0)); m=Mesh(); R,C,W_=_S['R'],_S['C'],_S['W']; Tb=T
    cl=lambda g:shapely.intersection(shapely.set_precision(g.intersection(T.buffer(1)),1e-4),T)
    R1=cl(_S['Ri']); lay(m,'asphalt','foundation',R1,F['zr'],5.,1.6,c=[1,1,1,1.])
    for k in _S['MT'].query(T):
        q=_S['M'][k]
        if x0<=q.centroid.x<x0+64 and y1-64<=q.centroid.y<y1: lay(m,'paint','detail',shapely.intersection(q,_S['Ri']),F['zr'],3.,1.2,c=[*_S['Mc'][k],1.],dz=.015)
    for b in _S['B']:
        if not b['deck'].P.intersects(T): continue
        lay(m,'asphalt','foundation',cl(b['road']),_S['zb'],3.,1.6,c=[1,1,1,1.],dz=.004)
        for q in polys(cl(b['walk']),.05): lay(m,'concrete','foundation',q,_S['zb'],3.,1.2,uv=cuv,c=[.93,.92,.88,.4],dz=.16); skirt(m,'concrete','foundation',q,_S['zb']+.16,.2,[.9,.89,.85,1.])
        for k in b['marks']:
            if x0<=k[0]<x0+64 and y1-64<=k[1]<y1: lay(m,'paint','detail',oblong(k),_S['zb'],3.,1.2,c=[*shade(k[5]),1.],dz=.015)
    S=T.difference(shapely.union_all([cl(_S['Ro']),cl(_S['Ci'])])); lay(m,'soil','foundation',S,_S['soil'],4.,1.6,c=[1,1,1,1.],fine=_S['fine'])
    tone=lambda lo:lambda v:np.c_[np.tile([.95,.94,.90],(len(v),1)),np.clip(at(F['dR'],v)/25.,lo,.98)]
    for q in polys(cl(_S['Cw']),.02): lay(m,'concrete','foundation',q,F['zc'],4.,1.2,uv=cuv,c=tone(0.))
    for k in _S['DT'].query(T,predicate='intersects'):
        A,c,e=_S['Dr'][k]; own=lambda v,t:(np.c_[(v-c)@[e[1],-e[0]],(v-c)@e],np.arange(len(v)),t)
        for q in polys(cl(A),.02): lay(m,'concrete','foundation',q,F['zc'],4.,1.2,uv=own,c=tone(.181))
    skirt(m,'concrete','foundation',cl(C),F['zc'],.5,[.9,.89,.85,1.])
    for q in polys(cl(W_),.05):
        c=q.representative_point(); z=at(np.nan_to_num(F['level'],nan=0),np.array([[c.x,c.y]]))[0]; k=_S['lev'](q)
        v,t=tri(q,30.,4.); a=c2(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); t=np.where((a<0)[:,None],t[:,::-1],t); m.add('water' if k[1]>150 else 'pool','glass',np.c_[v,np.full(len(v),k[0])],[0,0,1.],v,[1,1,1,1.],t)
    # the edge of the whole area goes down a little, so that no crack shows: under the lawn, the slabs and the streets, each as high and of the same kind as what lies there
    E_=CUT+LAP; edge=T.boundary.intersection(box(-E_,-E_,E_,E_).boundary); road,slab=cl(_S['Ro']),cl(C)
    for what,slot,high in (edge.intersection(road),'asphalt',F['zr']),(edge.intersection(slab).difference(road),'concrete',F['zc']),(edge.difference(road).difference(slab),'soil',_S['soil']):
        for l in (shapely.line_merge(what).geoms if hasattr(shapely.line_merge(what),'geoms') else [shapely.line_merge(what)]):
            if l.geom_type!='LineString' or l.length<.02: continue
            p=shapely.get_coordinates(shapely.segmentize(l,1.)); z=at(high,p)-(0 if slot=='soil' else .006)
            for a in range(len(p)-1):
                if np.hypot(*(p[a+1]-p[a]))<1e-3: continue
                ce=(p[a]+p[a+1])/2; o=np.sign(ce)*(abs(ce)>CUT-.01); q=[np.r_[p[a],z[a]-4],np.r_[p[a+1],z[a+1]-4],np.r_[p[a+1],z[a+1]],np.r_[p[a],z[a]]]; nn=np.cross(q[1]-q[0],q[2]-q[0])
                if nn[:2]@o<0: q=q[::-1]
                m.quad(slot,'foundation',q,[1,1,1,1.])
    return ij,m
def _near(a):
    """a small slab is real beside a house; alone on a lawn it is something else that looked grey"""
    if 'hm' not in _S: _S['hm']=cv2.dilate((F['hm']!=0).astype(np.uint8),np.ones((11,11)))
    return at(_S['hm'],shapely.get_coordinates(a)).max()>0
def oblong(k): e=np.array([np.cos(k[4]),np.sin(k[4])])*k[2]; o=np.array([-np.sin(k[4]),np.cos(k[4])])*k[3]; return Polygon([k[:2]-e-o,k[:2]+e-o,k[:2]+e+o,k[:2]-e+o])
def shade(t): return (.84,.62,.16) if t==4 else (.66,)*3 if t==2 else (.8,)*3
def eased(g,least=7.,most=75.,far=.55):
    """a walk is poured between bent boards: where its outline has a kink, neither nearly straight nor a true corner, it goes round in a curve"""
    def ring(c):
        c=np.asarray(c)[:-1]; n=len(c)
        for turn in (most,least+most/2):
            a=c-np.roll(c,1,0); b=np.roll(c,-1,0)-c; la,lb=np.hypot(*a.T),np.hypot(*b.T); w=np.degrees(abs(np.arctan2(a[:,0]*b[:,1]-a[:,1]*b[:,0],(a*b).sum(1)))); k=(w>least)&(w<turn); d=np.minimum(np.minimum(la,lb)*.42,far)[:,None]; far_=d/np.maximum(np.c_[la,lb],1e-9)
            c=np.array([q for i in range(len(c)) for q in ((c[i]-a[i]*far_[i,0],c[i]+b[i]*far_[i,1]) if k[i] else (c[i],))])
        return c
    out=[]
    for p in polys(g,0): q=Polygon(ring(p.exterior.coords),[ring(h.coords) for h in p.interiors]); out.append(q if q.is_valid else p)
    return shapely.set_precision(unary_union(out),.0005)
def prepare():
    q=pickle.load(open(O+'plan.pkl','rb')); R,C=q['R'].simplify(.03),q['C'].simplify(.05); C=unary_union([Polygon(a.exterior,[h for h in a.interiors if Polygon(h).area>2.5]) for a in polys(C,1.5) if a.area>8 or _near(a)]); W=areas(F['water'],2.2,.4).difference(R.buffer(.6)).difference(C.buffer(.05))
    Ro=R.buffer(.12); C=C.difference(R.buffer(.13)).buffer(-.05,join_style='mitre').buffer(.05,join_style='mitre').simplify(.04); C=eased(C).simplify(.008).difference(R.buffer(.13)); _S['Dr']=drives(R,C,q['D']); _S['DT']=shapely.STRtree([d[0] for d in _S['Dr']]); _S['Cw']=C.difference(unary_union([d[0] for d in _S['Dr']])); _S.update(R=R,Ri=R.buffer(-.5),Ro=Ro,C=C,Ci=C.buffer(-.015),W=W.buffer(.35))
    M=pickle.load(open(O+'marks.pkl','rb')); e=np.c_[np.cos(M[:,4]),np.sin(M[:,4])]; o=np.c_[-e[:,1],e[:,0]]; _S['M']=[Polygon([p[:2]+d*p[2]*a+n*p[3]*b for a,b in ((-1,-1),(1,-1),(1,1),(-1,1))]) for p,d,n in zip(M,e,o)]; _S['MT']=shapely.STRtree(_S['M']); _S['Mc']=[shade(t) for t in M[:,5]]; _S['B']=pickle.load(open(O+'bridges.pkl','rb')) if os.path.exists(O+'bridges.pkl') else []
    lv=F['level']; wd=cv2.distanceTransform(F['water'].astype(np.uint8),cv2.DIST_L2,5)*r; bl=cv2.dilate(np.nan_to_num(lv,nan=-1e4),np.ones((7,7))); s=np.where(bl>-1e3,np.where(wd>0,np.minimum(F['soil'],bl-.1-1.6*np.clip(wd/5,0,1)),F['soil']),F['soil']); _S['soil']=cv2.GaussianBlur(s.astype(np.float32),(0,0),.8); _S['soil'][wd<=0]=F['soil'][wd<=0]
    # open lawn without the small waves of the laser scan, which a low sun draws as rows of ripples
    far=np.minimum(np.minimum(F['dR'],F['dC'])-.4,(cv2.distanceTransform((~F['water']).astype(np.uint8),cv2.DIST_L2,5)*r-1.)); w=np.clip(far/1.6,0,1).astype(np.float32); _S['soil']+=(cv2.GaussianBlur(_S['soil'],(0,0),4.)-_S['soil'])*w
    # the lawn reaches one and a half centimetres over the rim of every slab, four millimetres above it: where it ended lower, the side of the slab was a black line in a low sun
    _S['soil']=np.where(F['conc'],F['zc']+.004,_S['soil']).astype(np.float32)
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
    deck_heights(); _S['top'][F['road']]=F['zr'][F['road']]; _S['lev']=lev; _S['fr']=frame(gpd.read_parquet(O+'streets.parquet')); return _S
if __name__=='__main__':
    import multiprocessing as mp; t=time.time(); prepare(); print('areas',round(time.time()-t),len(polys(_S['R'])),len(polys(_S['C'])),len(polys(_S['W'])))
    from concurrent.futures import ProcessPoolExecutor as Pool   # says so when a helper crashes, mp.Pool waits for ever
    with Pool(3,mp.get_context('fork')) as p: M=dict(p.map(one,[(i,j) for i in range(16) for j in range(16)],chunksize=4))
    print('laid',round(time.time()-t)); kerbs(M,_S['R']); rails(M); bridges(M); G={k:m.done() for k,m in M.items()}; pickle.dump(G,open(O+'ground_tiles.pkl','wb')); n={}
    for g in G.values():
        for s,e in g.items(): n[s]=n.get(s,0)+len(e['t'])
    print(n,round(time.time()-t)); pickle.dump({k:_S[k] for k in('R','C','W')},open(O+'areas.pkl','wb')); np.save(O+'soil.npy',_S['soil']); pickle.dump(_S['B'],open(O+'bridges.pkl','wb'))
