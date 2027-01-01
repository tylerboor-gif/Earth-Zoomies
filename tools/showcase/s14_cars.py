# Parked cars that the laser scan saw: something as big as a car, standing on a street, a drive or a lot. usage: s14_cars.py [x y size] draws them on the photo
from base import *; import cv2, pickle, sys, time
from scipy.ndimage import label, find_objects
N=N25; r=.25; t0=time.time(); Z=np.load(O+'layers.npz'); F=np.load(O+'fields.npz'); g=Z['g']; paved=(F['road']|F['conc']).astype(np.uint8); hm=cv2.dilate(F['hm'].astype(np.uint8),np.ones((3,3),np.uint8))>0; near=cv2.dilate(paved,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))>0
L=np.load(O+'lidar.npy',mmap_mode='r'); x=np.array(L[:,0]); y=np.array(L[:,1]); c=((x+EXT)/r).astype(int); q=((EXT-y)/r).astype(int); cl=np.array(L[:,3]); ok=(c>=0)&(c<N)&(q>=0)&(q<N)&(cl!=7)&(cl!=18); x,y,c,q=x[ok],y[ok],c[ok],q[ok]; z=np.array(L[:,2])[ok]-g[q,c]; ok=near[q,c]&~hm[q,c]; x,y,z,c,q=x[ok],y[ok],z[ok],c[ok],q[ok]
top=np.zeros((N,N),np.float32); np.maximum.at(top,(q,c),z); tall=(top>2.6); k=(z>.45)&(z<2.35); a=np.zeros((N,N),np.uint8); a[q[k],c[k]]=1; a[cv2.dilate(tall.astype(np.uint8),np.ones((5,5),np.uint8))>0]=0
b=cv2.morphologyEx(a,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5))); b=cv2.morphologyEx(b,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)); lab,n=label(b); cars=[]; ob=find_objects(lab); key=lab[q,c]; o=np.argsort(key); ks=np.searchsorted(key[o],np.arange(n+2))
def box(P,th):
    d=np.array([np.cos(th),np.sin(th)]); e=np.array([-d[1],d[0]]); u,v=P@d,P@e; lo=lambda s:(np.percentile(s,2),np.percentile(s,98)); a,b=lo(u); c_,d_=lo(v); return (b-a),(d_-c_),d*(a+b)/2+e*(c_+d_)/2
def fit(P,h):
    best=None
    for th in np.radians(np.arange(0,180,5)):
        l,w,m=box(P,th)
        if l<w: continue
        s=l*w
        if best is None or s<best[0]: best=(s,l,w,m,th)
    return best
def take(P,h,deep=0):
    if len(P)<9: return
    f=fit(P,h)
    if f is None: return
    s,l,w,m,th=f
    if 2.9<l<6.4 and 1.25<w<2.5: cars.append((*m,th,l,w,np.percentile(h,95),len(P))); return
    if deep>5 or l*w<8: return
    d=np.array([np.cos(th),np.sin(th)]); e=np.array([-d[1],d[0]])         # several side by side or behind each other: cut where there is least between
    u=P@(d if l>5.5 or w<4.5 else e); lo,hi=u.min(),u.max(); cand=np.arange(lo+1.3,hi-1.29,.1)
    if not len(cand): return
    t=min(cand,key=lambda t:(np.abs(u-t)<.3).sum()+.35*abs(((t-lo)/2.6)-round((t-lo)/2.6))*6); take(P[u<t],h[u<t],deep+1); take(P[u>=t],h[u>=t],deep+1)
P=np.c_[x,y]
for i in range(1,n+1):
    j=o[ks[i]:ks[i+1]]; j=j[(z[j]>.45)&(z[j]<2.35)]
    if len(j)<9 or len(j)>6000: continue
    take(P[j],z[j])
C=np.array(cars,float).reshape(-1,7); C=C[(C[:,5]>1.1)&(C[:,6]/(C[:,3]*C[:,4])>1.6)]; pa=paved[((EXT-C[:,1])/r).astype(int),((C[:,0]+EXT)/r).astype(int)]>0; C=C[pa]; np.save(O+'cars.npy',C); print(len(C),'cars',n,'pieces',round(time.time()-t0)); len(C) and print('length',np.percentile(C[:,3],[10,50,90]).round(2),'width',np.percentile(C[:,4],[10,50,90]).round(2),'high',np.percentile(C[:,5],[10,50,90]).round(2))
A=np.load(O+'mosaic.npy',mmap_mode='r'); x0,y0,W=[float(v) for v in (sys.argv[1:4] or (-20,-180,130))]; a=int((x0+EXT)*8); b=int((EXT-y0)*8); k=int(W*8); im=cv2.resize(np.array(A[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/W
for e in C:
    if x0<e[0]<x0+W and y0-W<e[1]<y0: cv2.polylines(im,[cv2.boxPoints((((e[0]-x0)*f,(y0-e[1])*f),(e[3]*f,e[4]*f),-np.degrees(e[2]))).astype(int)],True,(0,220,255),2)
cv2.imwrite('/tmp/v.jpg',im)
