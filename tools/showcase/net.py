import torch, torch.nn as nn, torch.nn.functional as Fn, numpy as np, sys, time
class C(nn.Sequential):
    def __init__(s,a,b): super().__init__(nn.Conv2d(a,b,3,padding=1,bias=False),nn.BatchNorm2d(b),nn.ReLU(True),nn.Conv2d(b,b,3,padding=1,bias=False),nn.BatchNorm2d(b),nn.ReLU(True))
class Net(nn.Module):
    def __init__(s,n=5,w=(20,40,72,112,144),inp=3):
        super().__init__(); s.d=nn.ModuleList([C(inp,w[0])]+[C(a,b) for a,b in zip(w,w[1:])]); s.u=nn.ModuleList([C(a+b,a) for a,b in zip(w,w[1:])]); s.o=nn.Conv2d(w[0],n,1)
    def forward(s,x):
        k=[]
        for i,d in enumerate(s.d): x=d(x if i==0 else Fn.max_pool2d(x,2)); k.append(x)
        for i in range(len(s.u)-1,-1,-1): x=s.u[i](torch.cat([k[i],Fn.interpolate(x,scale_factor=2,mode='nearest')],1))
        return s.o(x)
if __name__=='__main__':
    from synth import *; import multiprocessing as mp, os
    torch.set_num_threads(3); torch.manual_seed(0); T=int(sys.argv[1]); out=sys.argv[2]; B=10
    def gen(k):
        r=np.random.default_rng(k); a=[make(r) for _ in range(B)]; return np.stack([norm(x[0]).transpose(2,0,1) for x in a]),np.stack([x[1] for x in a]).astype(np.int64)
    m=Net(); 
    if len(sys.argv)>3: m.load_state_dict(torch.load(sys.argv[3]))
    o=torch.optim.AdamW(m.parameters(),2e-3,weight_decay=1e-3); t=time.time(); w=torch.tensor([.35,1,1.3,.8,1.2]); k=0; hist=[]
    with mp.Pool(1) as P:
        for x,y in P.imap(gen,range(int(time.time())%100000,10**9)):
            f=min(1,(time.time()-t)/T); 
            for g in o.param_groups: g['lr']=2e-3*min(1,k/40)*(1-f)**.9+1e-5
            l=Fn.cross_entropy(m(torch.from_numpy(x)),torch.from_numpy(y),weight=w); o.zero_grad(); l.backward(); o.step(); hist.append(l.item()); k+=1
            if k%100==0: print(k,round(np.mean(hist[-100:]),4),round(time.time()-t),flush=True); torch.save(m.state_dict(),out)
            if f>=1: break
    torch.save(m.state_dict(),out)
