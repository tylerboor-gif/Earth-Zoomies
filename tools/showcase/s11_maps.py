# Two pictures over the whole square, 25 cm a pixel: what the soil is, and how much lighter, darker or browner the photo shows it than usual
from base import *; import cv2, os, sys, time
N=N25; Z=dict(np.load(O+'layers.npz')); F=dict(np.load(O+'fields.npz')); P=np.load(O+'prob.npy').astype(np.float32); B=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s); t0=time.time()
hm=Z['hm']>0; w=(~hm).astype(np.float32); k=[]
for c,s in ((3,1.),(5,3.),(6,4.)): p=P[...,c]*w; k.append(np.clip((B(p,s)/np.maximum(B(w,s),.05)-.25)/.5,0,1))
under=np.clip((B(Z['dens'],3)-.25)*3,0,1)*(Z['near']>3)*(Z['veg']>2.5)*np.clip((k[1]+k[2]),0,1); k[2]=np.maximum(k[2],under)
# a bed runs along most walls, as wide as a shrub
kind=np.stack(k,-1); M=(Z['M'].astype(np.float32)/255)**2.2; sh=Z['S']|(B(Z['V'],1.)>.35); road=F['road']; conc=F['conc']; soil=~(road|conc|hm|F['water'])
tint=np.ones((N,N,3),np.float32)
def spread(m,ok,s):
    out=None
    for q in s:
        a=np.stack([B(M[...,i]*ok,q) for i in range(3)],-1)/np.maximum(B(ok,q),1e-4)[...,None]; c=np.clip(B(ok,q)*4-.2,0,1)[...,None]; out=a if out is None else out
        if q is not s[0]: out=np.where(done>0,out,a); done=np.maximum(done,(c>0))
        else: done=(c>.5)
    return out
MEAN=[]
def usual(a,k):
    """what counts as the usual colour must be the same in every piece, or their lawns change colour along the common edge: Chilesburg's"""
    f=SH+f'usual_{k}.npy'
    if PIECE=='0_0': np.save(f,a)
    return np.load(f)
for m,s in ((soil,(5,14,60)),(road,(1.2,6,30)),(conc,(1.5,6,30))):
    ok=(m&~sh&(Z['veg']<.4)&~cv2.dilate((~m).astype(np.uint8),np.ones((3,3))).astype(bool)).astype(np.float32); a=spread(m,ok,s); mean=usual(np.array([np.median(M[...,i][ok>0]) for i in range(3)]),len(MEAN)); MEAN.append(mean); print('mean',mean,round(time.time()-t0)); tint[m]=np.clip(a/mean,.3,2.)[m]
np.save(O+'kind.npy',np.clip(kind*255,0,255).astype(np.uint8)); e=int((EXT-CUT)*4); kind,tint=kind[e:-e,e:-e],tint[e:-e,e:-e]; os.makedirs(sys.argv[1],exist_ok=True); cv2.imwrite(sys.argv[1]+'/T_ground_kind.png',np.clip(kind[...,::-1]*255,0,255).astype(np.uint8)); cv2.imwrite(sys.argv[1]+'/T_ground_tint.jpg',np.clip(tint[...,::-1]*127.5,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,92]); cv2.imwrite('/tmp/v.jpg',np.hstack([cv2.resize(np.clip(kind[...,::-1]*255,0,255).astype(np.uint8),(1000,1000),interpolation=cv2.INTER_AREA),cv2.resize(np.clip(tint[...,::-1]*127,0,255).astype(np.uint8),(1000,1000),interpolation=cv2.INTER_AREA)])); print(round(time.time()-t0))
