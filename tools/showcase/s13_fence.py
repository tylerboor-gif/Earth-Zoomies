# Fences: laser hits at fence height that stand in a line with nothing on either side of it
from base import *; import cv2,sys,time,pickle; from scipy.spatial import cKDTree
N=4096; Z=dict(np.load(O+'layers.npz')); F=dict(np.load(O+'fields.npz')); t0=time.time(); L=np.load(O+'lidar.npy',mmap_mode='r'); c=((np.array(L[:,0])+512)*4).astype(int); q=((512-np.array(L[:,1]))*4).astype(int); cl=np.array(L[:,3]); ok=(c>=0)&(c<N)&(q>=0)&(q<N)&(cl!=7)&(cl!=18); X=np.array(L[ok][:,:3]); c,q=c[ok],q[ok]; h=X[:,2]-Z['g'][q,c]; k=(h>.5)&(h<2.35)&(Z['near'][q,c]>.45)&~F['road'][q,c]&~F['water'][q,c]; P=X[k,:2].astype(float); h=h[k]; print(len(P))
t=cKDTree(P); A=np.radians(np.arange(0,180,5)); best=np.zeros(len(P)); ang=np.zeros(len(P))
nb=t.query_ball_point(P,3.4,workers=3); ln=np.array([len(b) for b in nb]); src=np.repeat(np.arange(len(P)),ln); dst=np.concatenate([np.array(b) for b in nb]); D=P[dst]-P[src]; bins=9
for a in A:
    u=D@[np.cos(a),np.sin(a)]; v=np.abs(D@[-np.sin(a),np.cos(a)]); m=(v<.19)&(np.abs(u)<3.3); b=np.clip(((u[m]+3.3)/6.6*bins).astype(int),0,bins-1); occ=np.zeros((len(P),bins),bool); occ[src[m],b]=True; o=occ.mean(1); s=(v>.34)&(v<1.0)&(np.abs(u)<3.3); side=np.bincount(src[s],minlength=len(P)); on=np.bincount(src[m],minlength=len(P)); sc=o-.55*np.clip(side/np.maximum(on,1)-.12,0,1.3); g=sc>best; best[g]=sc[g]; ang[g]=a
print('scored',round(time.time()-t0),(best>.7).sum()); free=np.ones(len(P),bool); out=[]
for i in np.argsort(-best):
    if best[i]<.68: break
    if not free[i]: continue
    d=np.array([np.cos(ang[i]),np.sin(ang[i])]); o=P[i]; J=np.array(t.query_ball_point(o,40.)); J=J[free[J]]
    for it in range(4):
        r=P[J]-o; u=r@d; v=r@[-d[1],d[0]]; w=np.abs(v)<(.30 if it<2 else .2); s=np.sort(u[w]); a=np.searchsorted(s,0); lo=hi=min(a,len(s)-1)
        while hi+1<len(s) and s[hi+1]-s[hi]<1.7: hi+=1
        while lo>0 and s[lo]-s[lo-1]<1.7: lo-=1
        u0,u1=s[lo],s[hi]; K=w&(u>=u0-1e-6)&(u<=u1+1e-6); Q=P[J[K]]; 
        if len(Q)<5: break
        m=np.median(Q,0); V=np.linalg.svd(Q-m,full_matrices=False)[2][0]; d=V*np.sign(V@d); o2=Q.mean(0); o=o2+d*((P[i]-o2)@d)
    if len(Q)<6 or u1-u0<3.: continue
    r=P[J]-o; u=r@d; v=np.abs(r@[-d[1],d[0]]); on=(v<.2)&(u>=u0-.2)&(u<=u1+.2); off=(v>.34)&(v<1.)&(u>=u0)&(u<=u1); occ=len(np.unique(((u[on]-u0)/.75).astype(int)))/max(np.ceil((u1-u0)/.75),1)
    if occ<.55 or off.sum()>1.25*on.sum(): continue
    free[J[on]]=False; H=np.percentile(h[J[on]],92); out.append([o+d*u0,o+d*u1,H,occ,on.sum()/(u1-u0),off.sum()/max(on.sum(),1)])
print(len(out),round(sum(np.linalg.norm(a[1]-a[0]) for a in out)),'m',round(time.time()-t0))
# loose ends meet: run on to the corner that two fences share, or up to the house
E=[[a[0].copy(),a[1].copy()] for a in out]; n=len(E)
def cross(p,d,q,e):
    k=d[0]*e[1]-d[1]*e[0]
    if abs(k)<.2: return None
    w=q-p; return (w[0]*e[1]-w[1]*e[0])/k,(w[0]*d[1]-w[1]*d[0])/k
for i in range(n):
    for s in (0,1):
        p=E[i][s]; d=p-E[i][1-s]; l=np.linalg.norm(d); d=d/l; bestm=None
        for j in range(n):
            if j==i: continue
            q0,q1=E[j]; e=q1-q0; le=np.linalg.norm(e); 
            if min(np.linalg.norm(p-q0),np.linalg.norm(p-q1),abs(np.dot(p-q0,[-e[1],e[0]]))/le if -2<np.dot(p-q0,e)/le<le+2 else 99)>2.2: continue
            x=cross(p,d,q0,e/le)
            if x is None:
                for z in (q0,q1):
                    if np.linalg.norm(z-p)<1.6 and (bestm is None or np.linalg.norm(z-p)<bestm[0]): bestm=(np.linalg.norm(z-p),z.copy())
                continue
            if -1.4<x[0]<2.2 and -1.4<x[1]<le+1.4 and (bestm is None or abs(x[0])<bestm[0]): bestm=(abs(x[0]),p+d*x[0])
        if bestm is not None: E[i][s]=bestm[1]
A_=np.load(O+'mosaic.npy',mmap_mode='r'); res=[]
for a,e in zip(out,E):
    m=np.linspace(e[0],e[1],max(int(np.linalg.norm(e[1]-e[0])*4),2)); col=A_[np.clip(((512-m[:,1])*8).astype(int),0,8191),np.clip(((m[:,0]+512)*8).astype(int),0,8191)].mean(0); res.append(dict(a=e[0],b=e[1],h=float(a[2]),occ=float(a[3]),dens=float(a[4]),off=float(a[5]),col=col))
pickle.dump(res,open(O+'fences.pkl','wb')); print('heights',np.percentile([f['h'] for f in res],[5,25,50,75,95]).round(2),'dens',np.percentile([f['dens'] for f in res],[5,25,50,75,95]).round(2))
x0,y0,W=[float(v) for v in (sys.argv[1:4] or (-20,-180,130))]; a=int((x0+512)*8); b=int((512-y0)*8); k=int(W*8); im=cv2.resize(np.array(A_[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/W
for r in res: cv2.line(im,(int((r['a'][0]-x0)*f),int((y0-r['a'][1])*f)),(int((r['b'][0]-x0)*f),int((y0-r['b'][1])*f)),(0,255,255) if r['h']>1.55 else (255,120,0),2)
cv2.imwrite('/tmp/v.jpg',im)
