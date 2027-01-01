# Fences the laser missed: a small net learns from the sure ones (s13_fence.py) how a fence looks from above, thin line, shade on one side, a few laser hits, and then looks for more of them
from base import *; import cv2, pickle, time, sys, torch; torch.manual_seed(1); rng=np.random.default_rng(1); t0=time.time()
N=N25; r=.25; Z=np.load(O+'layers.npz'); F=np.load(O+'fields.npz'); hm=Z['hm']>0; A=cv2.resize(np.load(O+'mosaic.npy'),(N,N),interpolation=cv2.INTER_AREA).astype(np.float32); L=np.log(A.mean(-1)+10); L-=cv2.GaussianBlur(L,(0,0),14); g=A[...,1]/(A.sum(-1)+20)*8; g-=cv2.GaussianBlur(g,(0,0),14)
lid=np.load(O+'lidar.npy',mmap_mode='r'); G=np.load(O+'ground.npy'); from s2_roofs import ground_at
X=np.array(lid[:,:2]); ok=(np.abs(X)<EXT-.1).all(1)&~np.isin(np.array(lid[:,3]),(7,18)); X=X[ok]; h=np.array(lid[:,2])[ok]-ground_at(G,X[:,0],X[:,1]); ci=((X[:,0]+EXT)*4).astype(int); ri=((EXT-X[:,1])*4).astype(int)
def splat(m): a=np.zeros((N,N),np.float32); np.add.at(a,(ri[m],ci[m]),1.); return a
fen,low,high=splat((h>.75)&(h<2.4)),splat(h<.35),splat(h>=2.8); tot=cv2.GaussianBlur(fen+low+high,(0,0),4)+.05; M=np.stack([L,g,np.minimum(fen,2)/tot,np.minimum(low,2)/tot,np.minimum(high,2)/tot],-1); del Z,A,lid,X,h,G; print('layers',round(time.time()-t0),M.reshape(-1,5).std(0).round(2)); M/=M.reshape(-1,5).std(0)
NA=16; AN=np.arange(NA)*np.pi/NA; OFF=np.arange(-7,8); LEN=11   # line of 2.75 m, profile of +-1.75 m
def lines(k):
    a=AN[k]; q=np.zeros((LEN+2,LEN+2),np.float32); c=(LEN+1)/2
    for t in np.linspace(-LEN/2,LEN/2,LEN*4):
        x,y=c+t*np.cos(a),c-t*np.sin(a); x0,y0=int(np.floor(x)),int(np.floor(y)); fx,fy=x-x0,y-y0
        for i,j,w in ((0,0,(1-fx)*(1-fy)),(1,0,fx*(1-fy)),(0,1,(1-fx)*fy),(1,1,fx*fy)):
            if 0<=y0+j<LEN+2 and 0<=x0+i<LEN+2: q[y0+j,x0+i]+=w
    return cv2.filter2D(M,-1,q/q.sum(),borderType=cv2.BORDER_REFLECT)
def feats(B,k,R_,C_):
    a=AN[k]; n=np.array([-np.sin(a),np.cos(a)]); out=[]
    for o in OFF:
        c=C_+o*n[0]; q=R_-o*n[1]; out.append(B[np.clip(np.round(q).astype(int),0,N-1),np.clip(np.round(c).astype(int),0,N-1)])
    f=np.stack(out,1); f=f.reshape(len(f),-1); s=np.full((len(f),4),[np.cos(a),np.sin(a),np.cos(2*a),np.sin(2*a)],np.float32); return np.c_[f,s]
near=cv2.distanceTransform((~hm).astype(np.uint8),cv2.DIST_L2,5)*r; road=cv2.dilate((F['road']|F['water']).astype(np.uint8),np.ones((5,5)))>0; YARD=(near<32)&(near>.6)&~road; yr,yc=np.nonzero(YARD); torch.set_num_threads(3)
make=lambda n:torch.nn.Sequential(torch.nn.Linear(n,64),torch.nn.GELU(),torch.nn.Dropout(.15),torch.nn.Linear(64,32),torch.nn.GELU(),torch.nn.Linear(32,1)); KNOWN=SH+'fence_eye.pt'
if PIECE=='0_0' or not os.path.exists(KNOWN):       # learnt at Chilesburg from the fences that the laser saw, then used everywhere
    fs=pickle.load(open(O+'fences.pkl','rb')); P=[];T=[]
    for f in fs:
        d=f['b']-f['a']; l=np.linalg.norm(d)
        if l<5 or f['occ']<.62: continue
        s=np.arange(.8,l-.7,.4); P.append(f['a']+d/l*s[:,None]); T.append(np.full(len(s),np.arctan2(d[1],d[0])%np.pi))
    P=np.concatenate(P); T=np.concatenate(T); hid=((P[:,0]//128+P[:,1]//128)%5==0)
    line=np.zeros((N,N),np.uint8)
    for f in fs: cv2.line(line,(int((f['a'][0]+EXT)*4),int((EXT-f['a'][1])*4)),(int((f['b'][0]+EXT)*4),int((EXT-f['b'][1])*4)),1,1)
    dl=cv2.distanceTransform((line==0).astype(np.uint8),cv2.DIST_L2,5)*r; print('yard',len(yr),'fence points',len(P))
    xs=[];ys=[];ho=[];K=[]
    for k in range(NA):
        B=lines(k); da=np.abs((T-AN[k]+np.pi/2)%np.pi-np.pi/2)
        on=np.flatnonzero(da<np.radians(7)); rr=(EXT-P[on,1])*4-.5; cc=(P[on,0]+EXT)*4-.5; xs.append(feats(B,k,rr,cc)); ys.append(np.ones(len(on))); ho.append(hid[on]); K.append(np.zeros(len(on)))
        off=rng.choice(np.flatnonzero(da>np.radians(25)),1500); xs.append(feats(B,k,(EXT-P[off,1])*4-.5,(P[off,0]+EXT)*4-.5)); ys.append(np.zeros(1500)); ho.append(hid[off]); K.append(np.ones(1500))
        if len(on)>50:
            o=rng.choice(on,1200); sh=rng.uniform(.5,1.7,1200)*rng.choice([-1,1],1200); xs.append(feats(B,k,(EXT-P[o,1]-np.cos(AN[k])*sh)*4-.5,(P[o,0]-np.sin(AN[k])*sh+EXT)*4-.5)); ys.append(np.zeros(1200)); ho.append(hid[o]); K.append(np.full(1200,2))
        j=rng.integers(0,len(yr),9000); j=j[dl[yr[j],yc[j]]>.8]; xs.append(feats(B,k,yr[j].astype(float),yc[j].astype(float))); ys.append(np.zeros(len(j))); ho.append((((yc[j]*r-EXT)//128+(EXT-yr[j]*r)//128)%5==0)); K.append(np.full(len(j),3))
    xs=torch.tensor(np.concatenate(xs),dtype=torch.float32).clamp(-5,5); ys=torch.tensor(np.concatenate(ys),dtype=torch.float32); ho=np.concatenate(ho); K=np.concatenate(K); print('samples',len(xs),int(ys.sum()),round(time.time()-t0)); torch.set_num_threads(3)
    net=make(xs.shape[1]); op=torch.optim.AdamW(net.parameters(),3e-3,weight_decay=.02); tr=np.flatnonzero(~ho); w=torch.ones(len(xs))
    for ep in range(14):
        if ep==6:        # random places that look very much like a fence probably are one
            with torch.no_grad(): net.eval(); s=torch.sigmoid(net(xs))[:,0]; net.train(); m=(torch.tensor(K)==3)&(s>.6); w[m]=0; print('left out',int(m.sum()))
        for i in np.array_split(rng.permutation(tr),len(tr)//2048):
            l=(torch.nn.functional.binary_cross_entropy_with_logits(net(xs[i])[:,0],ys[i],reduction='none')*w[i]).mean(); op.zero_grad(); l.backward(); op.step()
    net.eval()
    with torch.no_grad(): s=torch.sigmoid(net(xs[ho]))[:,0].numpy()
    y=ys[ho].numpy(); k=K[ho]; print('held out: found',[(t,round(float((s[y>0]>t).mean()),3)) for t in (.3,.5,.7)],'false: turned',round(float((s[k==1]>.5).mean()),3),'beside',round(float((s[k==2]>.5).mean()),3),'elsewhere',round(float((s[k==3]>.5).mean()),4),round(time.time()-t0))
    torch.save((xs.shape[1],net.state_dict()),KNOWN)
n_,w_=torch.load(KNOWN); net=make(n_); net.load_state_dict(w_); net.eval()
S=np.zeros((N,N),np.float32); TH=np.zeros((N,N),np.uint8)
with torch.no_grad():
    for k in range(NA):
        B=lines(k)
        for a in range(0,len(yr),400000):
            q=slice(a,a+400000); v=torch.sigmoid(net(torch.from_numpy(feats(B,k,yr[q].astype(np.float32),yc[q].astype(np.float32)).astype(np.float32)).clamp(-5,5)))[:,0].numpy(); o=S[yr[q],yc[q]]; m=v>o; S[yr[q][m],yc[q][m]]=v[m]; TH[yr[q][m],yc[q][m]]=k
        print(k,round(time.time()-t0),flush=True)
np.savez_compressed(O+'fence_seen.npz',S=(S*255).astype(np.uint8),TH=TH); print('share over .5',(S>.5).mean(),round(time.time()-t0))
