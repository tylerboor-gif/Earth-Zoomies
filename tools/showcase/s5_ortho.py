# The ground from straight above, 16 pixels to a metre, one picture for each flight line, so that shadows can be told from paint
from facade import *; from s2_roofs import ground_at
G=np.load(O+'ground.npy'); PX=16; TM=64; T=TM*PX; NT=16; EXT=512
os.makedirs(O+'ortho',exist_ok=True); lines=sorted({c.id.split('_')[1] for c in NAD}); print(lines,[len([c for c in NAD if c.id.split('_')[1]==l]) for l in lines])
def tile(a):
    i,j=a; e0=-EXT+i*TM; n1=EXT-j*TM; k=np.linspace(0,T,65); ex=e0+k/PX; ny=n1-k/PX; X,Y=np.meshgrid(ex,ny); Z=ground_at(G,X,Y); P=np.stack([X,Y,Z],-1); out=[]
    for l in lines:
        best=None
        for c in NAD:
            if c.id.split('_')[1]!=l: continue
            uv,_=c.project(P); a_=CR[c.id]
            if (uv.min((0,1))<np.array(a_[:2])+3).any() or (uv.max((0,1))>np.array([a_[0]+a_[2],a_[1]+a_[3]])-3).any(): continue
            d=np.hypot(*(uv.mean((0,1))-[c.w/2,c.h/2]))
            if best is None or d<best[0]: best=(d,c,uv)
        if best is None: out.append(np.zeros((T,T,3),np.uint8)); continue
        d,c,uv=best; u0,v0=np.floor(uv.min((0,1))).astype(int)-3; u1,v1=np.ceil(uv.max((0,1))).astype(int)+4
        f=cv2.warpAffine(uv.astype(np.float32),np.array([[1/ (T/64),0,.5/(T/64)],[0,1/(T/64),.5/(T/64)]],np.float32),(T,T),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderMode=cv2.BORDER_REPLICATE)
        out.append(cv2.remap(patch(c,u0,v0,u1,v1),(f[...,0]-u0-.5).astype(np.float32),(f[...,1]-v0-.5).astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE))
    np.save(O+f'ortho/{i}_{j}.npy',np.stack(out)); return i,j,[int(o.any()) for o in out]
if __name__=='__main__':
    import multiprocessing as mp,time; t=time.time()
    with mp.Pool(2) as p: r=p.map(tile,[(i,j) for i in range(NT) for j in range(NT)],chunksize=4)
    print(np.sum([x[2] for x in r],0),round(time.time()-t))
