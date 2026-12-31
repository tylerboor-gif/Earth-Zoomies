# From the map of how much each spot looks like a fence (s13b_learn.py) to straight pieces, with the height the laser gives them
from base import *; import cv2, pickle, sys, time; from scipy.spatial import cKDTree; from s2_roofs import ground_at
t0=time.time(); N=4096; r=.25; q=np.load(O+'fence_seen.npz'); S=q['S'].astype(np.float32)/255; TH=q['TH']; AN=np.arange(16)*np.pi/16; S=cv2.GaussianBlur(S,(0,0),.6)
def rm(x,y): return np.concatenate([cv2.remap(S,np.asarray(x[k:k+30000],np.float32)[None],np.asarray(y[k:k+30000],np.float32)[None],cv2.INTER_LINEAR)[0] for k in range(0,len(x),30000)])
yy,xx=np.nonzero(S>.33); a=AN[TH[yy,xx]]; nx,ny=-np.sin(a),-np.cos(a); s0=S[yy,xx]; ok=np.ones(len(yy),bool)
for k in (1,2): 
    for sg in (-1,1): ok&=s0>=rm(xx+sg*k*nx,yy+sg*k*ny)-1e-4
yy,xx,a,s0=yy[ok],xx[ok],a[ok],s0[ok]; P=np.c_[(xx+.5)*r-512,512-(yy+.5)*r]; T=cKDTree(P); free=np.ones(len(P),bool); print('points',len(P)); out=[]
for i in np.argsort(-s0):
    if s0[i]<.6: break
    if not free[i]: continue
    J=np.array(T.query_ball_point(P[i],45.)); J=J[free[J]]; d=np.array([np.cos(a[i]),np.sin(a[i])]); o=P[i]; J=J[np.abs((a[J]-a[i]+np.pi/2)%np.pi-np.pi/2)<np.radians(20)]
    for it in range(5):
        R=P[J]-o; u=R@d; v=R@[-d[1],d[0]]; w=np.abs(v)<(.45 if it<2 else .3); s=np.sort(u[w]); lo=hi=min(np.searchsorted(s,0),len(s)-1)
        if len(s)<4: break
        while hi+1<len(s) and s[hi+1]-s[hi]<1.6: hi+=1
        while lo>0 and s[lo]-s[lo-1]<1.6: lo-=1
        u0,u1=s[lo],s[hi]; K=w&(u>=u0-1e-6)&(u<=u1+1e-6); Q=P[J[K]]
        if len(Q)<4: break
        W=s0[J[K]]; m=(Q*W[:,None]).sum(0)/W.sum(); V=np.linalg.svd((Q-m)*W[:,None]**.5,full_matrices=False)[2][0]; d=V*np.sign(V@d); o=m+d*((o-m)@d)
    if len(s)<4 or len(Q)<4 or u1-u0<2.2: free[i]=False; continue
    A=P[T.query_ball_point(o+d*(u0+u1)/2,(u1-u0)/2+1)]; I=np.array(T.query_ball_point(o+d*(u0+u1)/2,(u1-u0)/2+1)); R=A-o; free[I[(np.abs(R@[-d[1],d[0]])<.8)&(R@d>u0-.4)&(R@d<u1+.4)]]=False; free[i]=False
    t=np.arange(u0,u1+.01,.25); l=o+d*t[:,None]; sc=cv2.remap(S,((l[:,0]+512)*4-.5).astype(np.float32)[None],((512-l[:,1])*4-.5).astype(np.float32)[None],cv2.INTER_LINEAR)[0]
    if sc.mean()<.5: continue
    out.append(dict(a=o+d*u0,b=o+d*u1,s=float(sc.mean())))
print(len(out),round(sum(np.linalg.norm(f['b']-f['a']) for f in out)),'m',round(time.time()-t0))
L=np.load(O+'lidar.npy',mmap_mode='r'); X=np.array(L[:,:2]); ok=(np.abs(X)<511.9).all(1)&~np.isin(np.array(L[:,3]),(7,18)); X=X[ok]; h=np.array(L[:,2])[ok]-ground_at(np.load(O+'ground.npy'),X[:,0],X[:,1]); m=(h>.7)&(h<2.5); X,h=X[m],h[m]; TL=cKDTree(X)
for f in out:
    n=np.linalg.norm(f['b']-f['a']); d=(f['b']-f['a'])/n; I=np.array(TL.query_ball_point((f['a']+f['b'])/2,n/2+.3),int); R=X[I]-f['a']; I=I[(np.abs(R@[-d[1],d[0]])<.3)&(R@d>-.2)&(R@d<n+.2)] if len(I) else I
    f['dens']=len(I)/n; f['h']=float(np.percentile(h[I],92)) if len(I)>=4 else np.nan
# a piece without laser hits is as high as the fences around it
C=np.array([(f['a']+f['b'])/2 for f in out]); H=np.array([f['h'] for f in out]); g=~np.isnan(H); K=cKDTree(C[g])
for i in np.flatnonzero(~g): d,j=K.query(C[i],5); out[i]['h']=float(np.median(H[g][j])); out[i]['dens']=2.5
pickle.dump(out,open(O+'fences2.pkl','wb')); print('without laser',int((~g).sum()),'heights',np.nanpercentile(H,[5,25,50,75,95]).round(2),round(time.time()-t0))
A_=np.load(O+'mosaic.npy',mmap_mode='r'); ims=[]
for x0,y0,W in ((150,-140,160),(-420,-150,160)):
    a=int((x0+512)*8); b=int((512-y0)*8); k=int(W*8); im=cv2.resize(np.array(A_[b:b+k,a:a+k,::-1]),(1000,1000)); f_=1000/W; jm=im.copy()
    for z,c,w in ((pickle.load(open(O+'fences.pkl','rb')),(255,140,0),3),(out,(0,255,255),1)):
        for f in z: cv2.line(jm,(int((f['a'][0]-x0)*f_),int((y0-f['a'][1])*f_)),(int((f['b'][0]-x0)*f_),int((y0-f['b'][1])*f_)),c,w)
    ims.append(np.hstack([im,jm]))
cv2.imwrite('/tmp/v.jpg',np.vstack(ims))
