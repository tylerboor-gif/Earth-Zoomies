# What each 25 cm of ground is, learnt from the map's lines and a few hundred points looked at by eye
from base import *
import numpy as np, cv2, sys, json, os, time
import torch; torch.set_num_threads(2)
N=N25; t0=time.time(); Z=ALL=dict(np.load(O+'layers.npz')); B=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s)
NAMES=['lawn','street','concrete','bed','water','rough','woods','lot']
EDGE=96; ROWS=544      # the widest blur reaches 64 cells; so many rows at once, or it takes 10 GB
def feats(a,b):
    """rows a to b"""
    u,v=max(a-EDGE,0),min(b+EDGE,N); Z={k:q[u:v] for k,q in ALL.items()}
    F=[]; C=Z['C'].astype(np.float32); M=Z['M'].astype(np.float32); sh=Z['S']; 
    for A in (C,M):
        l=np.log(A+4); L=l.mean(-1); F+=[L,l[...,0]-l[...,1],l[...,2]-l[...,1]]
        for s in (1.5,5): F+=[B(L,s),B(l[...,0]-l[...,1],s),B(l[...,2]-l[...,1],s)]
        F+=[np.sqrt(np.maximum(B(L*L,2)-B(L,2)**2,0))]
    ref=B(np.where(sh,0,L),12)/np.maximum(B(1.-sh,12),.02); F+=[L-ref]
    hs=sh&(Z['hm']==0); lc=np.log(C+4); F+=[np.where(sh,lc[...,k]-B(np.where(hs,lc[...,k],0),12)/np.maximum(B(hs,12),.02),0) for k in range(3)]
    I=Z['I']; F+=[I,B(I,2),B(I,6),sh,B(sh,1.5),B(Z['V'],3),Z['veg'],B(Z['veg'],8),Z['dens'],B(Z['dens'],16),Z['road'],Z['serv'],Z['foot'],Z['near'],Z['wm'],B(Z['wm'],4)]
    g=B(Z['g'],2); F+=[np.hypot(cv2.Sobel(g,5,1,0),cv2.Sobel(g,5,0,1))]
    return np.stack([f[a-u:b-u].astype(np.float32) for f in F],-1).reshape((b-a)*N,-1)
def weak(rng,k=4000):
    """labels that follow from the map and the laser alone"""
    I=Z['I']; ok=(Z['hm']==0)&(Z['near']>.6); C=Z['C'].astype(np.float32); grn=C[...,1]-(C[...,0]+C[...,2])/2
    W={0:ok&(I>1.02)&(Z['near']<25)&(Z['dens']<.05)&(Z['foot']>1.5)&(Z['road']>7)&(Z['veg']<.5),1:ok&(Z['road']<2.5)&(I<.9),4:(Z['wm']>0)&(cv2.erode(Z['wm'],np.ones((9,9)))>0),6:(cv2.GaussianBlur(Z['dens'],(0,0),20)>.45)&(Z['veg']>3)&(Z['near']>15)}
    X=[];y=[]
    for c,m in W.items(): i=np.flatnonzero(m); i=rng.choice(i,min(k,len(i)),False); X.append(i); y.append(np.full(len(i),c))
    return np.concatenate(X),np.concatenate(y)
PAL=np.array([[90,170,70],[120,120,130],[230,220,200],[140,90,50],[40,90,200],[190,190,80],[30,90,40],[60,60,70]],np.uint8)
def view(cl,x,y,s,f,side=1100,grid=10):
    """x,y: metres of the north-west corner, s: metres across"""
    A=np.load(O+'mosaic.npy',mmap_mode='r'); a=int((x+EXT)*8); b=int((EXT-y)*8); q=int(s*8); im=cv2.resize(np.array(A[b:b+q,a:a+q]),(side,side),interpolation=cv2.INTER_AREA)
    c=cv2.resize(PAL[cl[b//2:(b+q)//2,a//2:(a+q)//2]],(side,side),interpolation=cv2.INTER_NEAREST); hm=cv2.resize(Z['hm'][b//2:(b+q)//2,a//2:(a+q)//2],(side,side),interpolation=cv2.INTER_NEAREST); c[hm>0]=(255,120,120)
    for k in range(int(np.ceil(x/grid))*grid,int(x+s)+1,grid):
        p=int((k-x)/s*side)
        for m in (im,c): cv2.line(m,(p,0),(p,6),(255,255,0),1); cv2.putText(m,str(k),(p+2,14),0,.35,(255,255,0),1)
    for k in range(int(np.ceil((y-s)/grid))*grid,int(y)+1,grid):
        p=int((y-k)/s*side)
        for m in (im,c): cv2.line(m,(0,p),(6,p),(255,255,0),1); cv2.putText(m,str(k),(2,p-2),0,.35,(255,255,0),1)
    cv2.imwrite(f,np.hstack([im,c])[...,::-1])
if __name__=='__main__':
    mk=lambda n:torch.nn.Sequential(torch.nn.Linear(n,64),torch.nn.SiLU(),torch.nn.Linear(64,48),torch.nn.SiLU(),torch.nn.Linear(48,8)); KNOWN=SH+'eye.pt'
    if PIECE=='0_0' and not (os.path.exists(KNOWN) and os.environ.get('KEEP_EYE')):      # its points were looked at by eye; every other piece uses what was learnt there
        rng=np.random.default_rng(0); X,y=weak(rng); w=np.full(len(X),.2); L=json.load(open(HERE+'/labels.json'))
        for c,x0,y0,rad in L:
            a=(x0+EXT)/.25; b=(EXT-y0)/.25; R=rad/.25; q=np.mgrid[int(b-R):int(b+R)+1,int(a-R):int(a+R)+1].reshape(2,-1).T; q=q[(np.hypot(q[:,0]+.5-b,q[:,1]+.5-a)<=max(R,.7))&(q>=0).all(1)&(q<N).all(1)]; X=np.r_[X,q[:,0]*N+q[:,1]]; y=np.r_[y,np.full(len(q),NAMES.index(c))]; w=np.r_[w,np.full(len(q),20./len(q))]
        cnt=np.bincount(y,w,minlength=8); w=w/np.maximum(cnt[y],1)*100; FX=None
        for a_ in range(0,N,ROWS):
            i=np.flatnonzero((X>=a_*N)&(X<(a_+ROWS)*N)); q=feats(a_,min(a_+ROWS,N)); FX=np.zeros((len(X),q.shape[1]),np.float32) if FX is None else FX; FX[i]=q[X[i]-a_*N]
        mu=FX.mean(0); sd=FX.std(0)+1e-3; torch.manual_seed(0); net=mk(FX.shape[1]); op=torch.optim.AdamW(net.parameters(),3e-3,weight_decay=.05); xt=torch.from_numpy(np.clip((FX-mu)/sd,-4,4).astype(np.float32)); yt=torch.from_numpy(y.astype(np.int64)); pw=torch.from_numpy(w/w.sum()).float(); S=900
        for k in range(S):
            i=torch.multinomial(pw,2048,True); q=xt[i]; q=q+.08*torch.randn_like(q); op.param_groups[0]['lr']=3e-3*(1-k/S)+1e-4; l=torch.nn.functional.cross_entropy(net(q),yt[i],label_smoothing=.03); op.zero_grad(); l.backward(); op.step()
        print('learnt',round(time.time()-t0),float(l)); torch.save(dict(net=net.state_dict(),mu=mu,sd=sd,absent=[bool(n==0) for n in cnt]),KNOWN)
    K=torch.load(KNOWN,weights_only=False); net=mk(len(K['mu'])); net.load_state_dict(K['net']); mu,sd=K['mu'],K['sd']; T=lambda a:torch.from_numpy(np.clip((a-mu)/sd,-4,4).astype(np.float32)); absent=torch.tensor(K['absent']); P=np.zeros((N*N,8),np.float16)
    with torch.inference_mode():
        for a_ in range(0,N,ROWS):
            q=feats(a_,min(a_+ROWS,N))
            for k in range(0,len(q),N*64): P[a_*N+k:a_*N+min(k+N*64,len(q))]=net(T(q[k:k+N*64])).masked_fill(absent,-1e9).softmax(-1).numpy()
    P=P.reshape(N,N,8); np.save(O+'prob.npy',P); wd=(B(Z['dens'],12)>.33)&(Z['near']>9); P[...,6]*=wd; cl=P.argmax(-1).astype(np.uint8); np.save(O+'class.npy',cl); print('done',round(time.time()-t0),np.bincount(cl.ravel(),minlength=8)/N/N)
    view(cl,-20,-180,130,'/tmp/v.jpg')
