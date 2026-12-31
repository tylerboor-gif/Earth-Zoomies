# Every tree on its own: where it stands, how high, how wide, and whether it keeps its needles in winter
from base import *; import cv2, pickle, sys, time
from skimage.segmentation import watershed; from skimage.feature import peak_local_max
N=4096; r=.25; Z=dict(np.load(O+'layers.npz')); F=dict(np.load(O+'fields.npz')); B=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s); t0=time.time()
L=np.load(O+'lidar.npy',mmap_mode='r'); c=((np.array(L[:,0])+512)/r).astype(int); q=((512-np.array(L[:,1]))/r).astype(int); cl=np.array(L[:,3]); ok=(c>=0)&(c<N)&(q>=0)&(q<N)&(cl!=7)&(cl!=18); c,q=c[ok],q[ok]; z=np.array(L[:,2])[ok]-Z['g'][q,c]; hm=cv2.dilate(Z['hm'],np.ones((5,5),np.uint8))>0
top=np.zeros((N,N),np.float32); i=(z>1.)&(z<40)&~hm[q,c]; np.maximum.at(top,(q[i],c[i]),z[i]); hit=np.zeros((N,N),np.float32); np.add.at(hit,(q[i],c[i]),1.); low=np.zeros((N,N),np.float32); j=(z<.5); np.add.at(low,(q[j],c[j]),1.)
ch=cv2.morphologyEx(top,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7))); s=B(ch,2.2); s2=B(ch,4.5); s=np.where(s2>9,s2,s); pk=[]
for lo,hi,d in ((1.3,5,4),(5,9,6),(9,15,8),(15,45,10)):
    p=peak_local_max(np.where(s>lo,s,0),min_distance=d,threshold_abs=lo,exclude_border=False); v=s[p[:,0],p[:,1]]; pk.append(p[(v>lo)&(v<=hi)])
p=np.concatenate(pk); p=p[np.argsort(-s[p[:,0],p[:,1]])]; keep=[]; used=np.zeros((N,N),bool)
for a in p:
    if used[a[0],a[1]]: continue
    R=int(np.clip((.55+.115*s[a[0],a[1]])/r,3,12)); cv2.circle(m:=used.view(np.uint8),(int(a[1]),int(a[0])),R,1,-1); keep.append(a)
p=np.array(keep); mk=np.zeros((N,N),np.int32); mk[p[:,0],p[:,1]]=np.arange(1,len(p)+1); w=watershed(-s,mk,mask=(ch>1.)); n=len(p)+1; area=np.bincount(w.ravel(),minlength=n)[1:]*r*r; H=np.zeros(n); np.maximum.at(H,w[q[i],c[i]],z[i]); H=H[1:]; hits=np.bincount(w.ravel(),hit.ravel(),n)[1:]; lows=np.bincount(w.ravel(),low.ravel(),n)[1:]
C=Z['C'].astype(np.float32); M=Z['M'].astype(np.float32); gr=((2*M[...,1]-M[...,0]-M[...,2])/(M.sum(-1)+20)); br=M.mean(-1); G=np.bincount(w.ravel(),gr.ravel(),n)[1:]/np.maximum(np.bincount(w.ravel(),minlength=n)[1:],1); D=np.bincount(w.ravel(),br.ravel(),n)[1:]/np.maximum(np.bincount(w.ravel(),minlength=n)[1:],1); shut=hits/np.maximum(hits+lows,1)
print(len(p),'peaks',round(time.time()-t0)); x=-512+(p[:,1]+.5)*r; y=512-(p[:,0]+.5)*r; T=dict(x=x,y=y,h=H,area=area,green=G,bright=D,shut=shut,hits=hits,near=Z['near'][p[:,0],p[:,1]],dens=B(Z['dens'],10)[p[:,0],p[:,1]],paved=(F['road']|F['conc'])[p[:,0],p[:,1]],water=F['water'][p[:,0],p[:,1]],woods=0); np.savez(O+'peaks.npz',**T)
for k in ('h','area','green','bright','shut'): print(k,np.percentile(T[k],[5,25,50,75,95]).round(3))
A=np.load(O+'mosaic.npy',mmap_mode='r'); x0,y0,W=[float(v) for v in (sys.argv[1:4] or (-20,-180,130))]; a=int((x0+512)*8); b=int((512-y0)*8); k=int(W*8); im=cv2.resize(np.array(A[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/W; ever=(shut>.55)&(G>.02)
for e in range(len(x)):
    if x0<x[e]<x0+W and y0-W<y[e]<y0: cv2.circle(im,(int((x[e]-x0)*f),int((y0-y[e])*f)),int(np.sqrt(area[e]/np.pi)*f),(80,255,80) if ever[e] else (0,200,255),2); cv2.putText(im,f'{H[e]:.0f} {shut[e]:.1f} {G[e]*100:.0f}',(int((x[e]-x0)*f)-20,int((y0-y[e])*f)),0,.42,(255,255,255),1)
cv2.imwrite('/tmp/v.jpg',im)
