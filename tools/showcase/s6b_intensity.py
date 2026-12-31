from base import *
import numpy as np, cv2
L=np.load(O+'lidar.npy',mmap_mode='r'); g=L[:,3]==2; P=np.array(L[g]); print(len(P),np.percentile(P[:,6],[1,5,25,50,75,95,99]))
r=.25; n=int(1024/r); c=((P[:,0]+512)/r).astype(int); q=((512-P[:,1])/r).astype(int); ok=(c>=0)&(c<n)&(q>=0)&(q<n); s=np.zeros((n,n),np.float32); w=s.copy(); np.add.at(s,(q[ok],c[ok]),P[ok,6]); np.add.at(w,(q[ok],c[ok]),1)
B=lambda a,k:cv2.GaussianBlur(a,(0,0),k); I=B(s,1.2)/np.maximum(B(w,1.2),1e-3); np.save(O+'intensity.npy',np.where(B(w,1.2)>.01,I,np.nan).astype(np.float32))
v=np.clip((I-np.percentile(P[:,6],2))/(np.percentile(P[:,6],98)-np.percentile(P[:,6],2)),0,1); A=np.load(O+'mosaic.npy'); x,y=3600,3000; a=A[y:y+1600,x:x+1600,::-1]; b=cv2.resize((v[y//2:y//2+800,x//2:x//2+800]*255).astype(np.uint8),(1600,1600)); cv2.imwrite('/tmp/v.jpg',cv2.resize(np.hstack([a,cv2.cvtColor(b,cv2.COLOR_GRAY2BGR)]),(2000,1000),interpolation=cv2.INTER_AREA))
