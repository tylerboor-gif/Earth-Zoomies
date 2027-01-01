# Paint on the streets: zebra crossings, stop lines and parking lines, found in the photo from above. Writes marks.pkl: rectangles (middle, half length, half width, angle, strength), metres east and north
import os,sys,pickle; from facade import *; import cv2,shapely; from scipy.spatial import cKDTree
def paint():
    A=np.load(O+'mosaic.npy',mmap_mode='r'); L=cv2.cvtColor(np.array(A),cv2.COLOR_RGB2GRAY); q=pickle.load(open(O+'plan.pkl','rb')); R=q['R']; N=N125
    road=np.zeros((N,N),np.uint8); px=lambda c:np.round(np.c_[(c[:,0]+EXT)*8,(EXT-c[:,1])*8]*16).astype(np.int32)
    for g in polys(R.buffer(-.25)): cv2.fillPoly(road,[px(np.array(g.exterior.coords))]+[px(np.array(i.coords)) for i in g.interiors],255,cv2.LINE_8,4)
    F=np.load(O+'masks.npz'); hm=cv2.resize(((F['hm'])>0).astype(np.uint8),(N,N),interpolation=cv2.INTER_NEAREST); car=np.zeros((N,N),np.uint8)
    for c in np.load(O+'cars.npy'): cv2.circle(car,(int((c[0]+EXT)*8),int((EXT-c[1])*8)),14,1,-1)
    bg=cv2.medianBlur(L,31); shade=bg<95; ok=(road>0)&(hm==0)&(car==0)&~cv2.dilate(shade.astype(np.uint8),np.ones((7,7),np.uint8)).astype(bool); D=L.astype(np.float32)-bg; return L,bg,D,ok,R
def blobs(D,ok):
    m=((D>26)&ok).astype(np.uint8); n,lab,st,_=cv2.connectedComponentsWithStats(m,connectivity=8); out=[]
    for i in np.flatnonzero((st[:,4]>9)&(st[:,4]<900))[0:]:
        if i==0: continue
        x,y,w,h,a=st[i]; ys,xs=np.nonzero(lab[y:y+h,x:x+w]==i); (cx,cy),(p,q),t=cv2.minAreaRect(np.c_[xs,ys].astype(np.float32)); p+=1;q+=1
        if p<q: p,q,t=q,p,t+90
        fill=a/(p*q); s=float(D[y:y+h,x:x+w][ys,xs].mean())
        if q<1.6 or q>8 or p<8 or p/q<2.1 or fill<.55: continue
        out.append(((x+cx+.5)/8-EXT,EXT-(y+cy+.5)/8,p/16,max(q/16,.05),-np.radians(t),s))
    return np.array(out)
def zebra(B,R):
    """bars in step make a crossing, worn ones between them are put back; what stands alone must be a stop line"""
    out=[]; used=np.zeros(len(B),bool); T=cKDTree(B[:,:2]); mod=lambda a:(a+np.pi/2)%np.pi-np.pi/2
    for i in np.argsort(-B[:,5]):
        if used[i] or not (.7<B[i,2]<2.6 and .12<B[i,3]<.5): continue
        n=np.array([-np.sin(B[i,4]),np.cos(B[i,4])]); best=[]
        for j in T.query_ball_point(B[i,:2],9.):
            if abs(mod(B[j,4]-B[i,4]))<.16 and .55<B[j,2]/B[i,2]<1.8 and not used[j]: best.append(j)
        if len(best)<4: continue
        c=B[best]; d=c[:,:2]-c[:,:2].mean(0); u=np.linalg.svd(d)[2][0]; u=u*np.sign(u@n or 1)
        if abs(u@n)<.75: continue
        s=np.sort(d@u); g=np.diff(s); g=g[g>.5]
        if len(g)<3: continue
        step=np.median(g[g<1.7*np.percentile(g,30)]); 
        if not .6<step<2.: continue
        ph=np.angle(np.exp(2j*np.pi*s/step).mean())/(2*np.pi)*step; sure=np.abs(np.exp(2j*np.pi*s/step).mean())
        if sure<.55: continue
        for j in best: used[j]=True
        L,W=np.median(c[:,2]),np.median(c[:,3]); m=c[:,:2].mean(0)
        for k in np.arange(np.round((s[0]-ph)/step),np.round((s[-1]-ph)/step)+1):
            p=m+u*(k*step+ph); out.append((*p,L,W,np.median(np.unwrap(c[:,4]*2)/2),1.))
    E=shapely.points(B[:,:2]); far=shapely.distance(R.boundary,E)
    for i in np.flatnonzero(~used&(B[:,2]>1.1)&(B[:,2]<3.5)&(B[:,3]>.13)&(B[:,3]<.4)&(B[:,5]>52)&(far>.7)): out.append((*B[i,:5],0.))
    return out
TH=6.
def stalls(D,ok,R):
    """parking: thin lines at even steps, five in a row, turned like the houses beside them"""
    import geopandas as gpd
    sg=gpd.read_parquet(O+'streets.parquet'); two=lambda k:[l for c,g in zip(sg['class'],sg.geometry) if k(c) for l in (g.geoms if hasattr(g,'geoms') else [g])]
    lot=shapely.union_all([l.buffer(26) for l in two(lambda c:c=='service')]).difference(shapely.union_all([l.buffer(6.5) for l in two(lambda c:c in('residential','tertiary','secondary','unclassified'))])).intersection(R.buffer(-.4))
    B=[b for b in pickle.load(open(O+'blocks2.pkl','rb')).values() if isinstance(b,dict)]; P=np.array([b['c'] for b in B]); TH=np.degrees([b['th'] for b in B])%90; N=D.shape[0]; found=[]
    Q=np.clip(D,-12,22).astype(np.float32); V=(ok&(cv2.erode(D,np.ones((3,3)))>-14)).astype(np.float32); m=np.zeros(D.shape,np.uint8)
    for g in polys(lot): cv2.fillPoly(m,[np.round(np.c_[(np.array(c.coords)[:,0]+EXT)*8,(EXT-np.array(c.coords)[:,1])*8]).astype(np.int32) for c in [g.exterior,*g.interiors]],1)
    Q*=V; S_=1060; sh=lambda k,d:np.roll(k,-d,1); G=np.ones((9,9))
    for by in range(0,N,512) if not (os.environ.get('KEPT') and os.path.exists('/tmp/found.pkl')) else ():
        for bx in range(0,N,512):
            if m[by:by+512,bx:bx+512].mean()<.03: continue
            c0=np.array([bx+256,by+256]); w0=np.array([c0[0]/8-EXT,EXT-c0[1]/8]); A=[]
            for i in np.argsort(np.hypot(*(P-w0).T))[:12]:
                if np.hypot(*(P[i]-w0))<95 and all(abs((TH[i]-u+45)%90-45)>1.6 for u in A): A.append(TH[i])
            for t in [a+k for a in A[:4] for k in (0,90)]:         # lines run up and down in the turned picture
                T=cv2.getRotationMatrix2D((float(c0[0]),float(c0[1])),-t,1.); T[:,2]+=S_/2-c0; q,v,l=[cv2.warpAffine(k,T,(S_,S_),flags=f) for k,f in ((Q,1),(V,1),(m,0))]
                if l[240:-240,240:-240].mean()<.02: continue
                n=cv2.blur(v,(1,40)); s=np.where(n>.35,cv2.blur(q,(1,40))/np.maximum(n,.01),0).astype(np.float32); W=((n>.35)&(l>0)).astype(np.float32); s=(s-cv2.blur(s,(11,1)))*W; s=np.minimum(cv2.dilate(s,np.ones((1,3))),9); H=(s>2.2).astype(np.float32); best=np.zeros_like(s); step=np.zeros_like(s)
                for u in np.arange(20.6,23.5,.4):
                    d=[int(round(k*u)) for k in (-2,-1,0,1,2)]; c=sum(sh(W,e) for e in d); f=sum(sh(s,e) for e in d)/np.maximum(c,1); f[(c<3)|(sum(sh(H,e) for e in d)<np.maximum(c-1,3))]=0; g=f*np.sqrt(c/5); k=g>best; best[k]=g[k]; step[k]=u
                best[l==0]=0; y,x=np.nonzero((best>3.9)&(best>=cv2.dilate(best,G))); I=cv2.invertAffineTransform(T)
                for i in range(len(x)):
                    p=I@[x[i],y[i],1.]
                    if not (bx-8<=p[0]<bx+520 and by-8<=p[1]<by+520): continue
                    for e in (0,-1,1,-2,2): p=I@[x[i]+e*step[y[i],x[i]],y[i],1.]; found.append((best[y[i],x[i]]-.4*abs(e),(p[0]+.5)/8-EXT,EXT-(p[1]+.5)/8,2.45,.05,np.radians(90+t),2.))
    if os.environ.get('KEPT'): found=found or pickle.load(open('/tmp/found.pkl','rb')); pickle.dump(found,open('/tmp/found.pkl','wb'))
    # a place to park begins at a kerb, unless it stands back to back with another row; and nobody parks across garage doors
    if not found: return [],[0.]
    F=np.array(found); F=F[np.argsort(-F[:,0])]; F=F[np.unique(np.round(np.c_[F[:,1:3]*2,np.degrees(F[:,5])%180/4]),axis=0,return_index=True)[1]]; print('found',len(F)); u=np.c_[np.cos(F[:,5]),np.sin(F[:,5])]; B_=R.boundary; sg_=[shapely.LineString(c[i:i+9]) for g in polys(R) for ri in [g.exterior,*g.interiors] for c in [np.array(ri.coords)] for i in range(0,len(c)-1,8)]; tr=shapely.STRtree(sg_); near_=lambda p:tr.query_nearest(shapely.points(p),return_distance=True,all_matches=False)[1]; hm=np.load(O+'masks.npz')['hm']; dh=cv2.distanceTransform((~hm).astype(np.uint8),cv2.DIST_L2,5)*.25; at=lambda p:dh[np.clip(((EXT-p[:,1])*4).astype(int),0,N25-1),np.clip(((p[:,0]+EXT)*4).astype(int),0,N25-1)]
    e=[near_(F[:,1:3]+k*2.5*u) for k in (-1,1)]; side=np.where(e[0]<e[1],-1,1); free=np.minimum(*e); F=np.c_[F,free]; keep=((free<1.5)|(F[:,0]>6.2))&(np.minimum(at(F[:,1:3]+2.5*u),at(F[:,1:3]-2.5*u))>1.6)
    out=[]; X=np.zeros((0,3)); al=lambda a,b:abs((a-b+np.pi/2)%np.pi-np.pi/2)
    for pas in (0,1):
        for i in np.argsort(-F[:,0]):
            if not keep[i] or (F[i,7]<1.5)!=(pas==0): continue
            r=F[i,1:7].copy(); v=u[i]*side[i]
            if pas==0:
                l_=shapely.LineString([r[:2]+v*.6,r[:2]+v*4.2]); x=shapely.intersection(shapely.MultiLineString([sg_[k] for k in tr.query(l_)]),l_) 
                if x.is_empty: continue
                x=np.array(min(shapely.get_coordinates(x),key=lambda p:np.hypot(*(p-r[:2])))); r[:2]=x-v*2.6; far=near_(r[:2])[0]
                if far<1.9: continue
            d=X[:,:2]-r[:2]
            if len(X) and ((np.abs(d@v)<4.4)&(np.abs(d@[-v[1],v[0]])<2.1)).any() or not shapely.contains_xy(lot,r[0],r[1]): continue
            if pas and not (len(X) and ((np.abs(np.abs(d@v)-5.2)<1.)&(np.abs(d@[-v[1],v[0]])<1.6)&(al(X[:,2],r[4])<.1)).any()): continue
            X=np.r_[X,[[r[0],r[1],r[4]]]]; out.append(tuple(r))
    # one alone, or two, are no parking lot
    A=np.array(out); n=np.zeros(len(A),int)
    for i,r in enumerate(A):
        d=A[:,:2]-r[:2]; v=np.array([np.cos(r[4]),np.sin(r[4])]); n[i]=((np.abs(d@v)<.8)&(np.abs(d@[-v[1],v[0]])<9.5)&(al(A[:,4],r[4])<.1)).sum()
    out=[tuple(r) for r,k in zip(A,n) if k>=3]
    return out,[r[0] for r in found]
if __name__=='__main__':
    import time; t0=time.time()
    L,bg,D,ok,R=pickle.load(open('/tmp/paint.pkl','rb')) if os.environ.get('KEPT') else paint(); B=blobs(D,ok); print('road pixels',ok.mean(),'blobs',len(B),np.percentile(B[:,5],[10,50,90]).round()); Z=zebra(B,R); S,info=stalls(D,ok,R); print('crossings and stop lines',len(Z),sum(z[5]==1 for z in Z),'parking lines',len(S),'kerbs',len(info),np.percentile(info,[10,30,50,70,80,90,95]).round(1)); B=np.array(Z+S).reshape(-1,6); pickle.dump(B,open(O+'marks.pkl','wb'))
    print(round(time.time()-t0),'s')
    x0,y0,S=[float(v) for v in sys.argv[1:4]] if len(sys.argv)>3 else (-70,-5,70); a=int((x0+EXT)*8); b=int((EXT-y0)*8); k=int(S*8); im=cv2.cvtColor(L[b:b+k,a:a+k],cv2.COLOR_GRAY2BGR); im=cv2.resize(im,None,fx=2,fy=2)
    for x,y,p,q,t,s in B:
        e=np.array([np.cos(t),np.sin(t)]); f=np.array([-e[1],e[0]]); c=np.array([np.array([x,y])+e*p*u+f*q*v for u,v in ((-1,-1),(1,-1),(1,1),(-1,1))]); cv2.polylines(im,[np.round(np.c_[(c[:,0]-x0)*16,(y0-c[:,1])*16]).astype(np.int32)],True,(0,0,255) if s==1 else (0,200,0) if s==2 else (255,80,0),1)
    cv2.imwrite('/tmp/marks.jpg',im)
