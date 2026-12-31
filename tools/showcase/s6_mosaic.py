# One picture of the whole square, 12.5 cm a pixel, row 0 = north. Leaning trees and cars differ between flight lines, so the middle value wins where there are several.
from base import *
import numpy as np, cv2, glob, os
N=16; S=512; A=np.zeros((N*S,N*S,3),np.uint8)
t=np.load(O+'ortho/8_8.npy',allow_pickle=True); print(t.shape,t.dtype)
for i in range(N):
    for j in range(N):
        t=np.load(f'{O}ortho/{i}_{j}.npy'); ok=t.reshape(3,-1).any(1) if t.ndim==4 else [1]
        L=[cv2.resize(x,(S,S),interpolation=cv2.INTER_AREA) for x,o in zip(t,ok) if o and (x.max(-1)>0).mean()>.98]
        A[j*S:(j+1)*S,i*S:(i+1)*S]=np.median(np.stack(L),0) if len(L)>2 else L[0] if len(L)==1 else np.minimum(L[0],L[1])
np.save(O+'mosaic.npy',A); cv2.imwrite('/tmp/m.jpg',cv2.resize(A[...,::-1],(1600,1600),interpolation=cv2.INTER_AREA))
