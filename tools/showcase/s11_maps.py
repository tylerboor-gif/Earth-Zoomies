# Two pictures over the whole square, 25 cm a pixel: what the soil is, and how much lighter, darker or browner the photo shows it than usual
from base import *; import cv2, os, sys, time
N=N25; Z=dict(np.load(O+'layers.npz')); F=dict(np.load(O+'fields.npz')); P=np.load(O+'prob.npy').astype(np.float32); B=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s); t0=time.time()
hm=Z['hm']>0; w=(~hm).astype(np.float32); k=[]
for c,s in ((3,1.),(5,3.),(6,4.)): p=P[...,c]*w; k.append(np.clip((B(p,s)/np.maximum(B(w,s),.05)-.25)/.5,0,1))
under=np.clip((B(Z['dens'],3)-.25)*3,0,1)*(Z['near']>3)*(Z['veg']>2.5)*np.clip((k[1]+k[2]),0,1); k[2]=np.maximum(k[2],under)
# a bed runs along most walls, as wide as a shrub
kind=np.stack(k,-1)
# neighbours have to agree on a field that lies in both: who came first has named it
def strip(a,i,j):
    """the part that a piece shares with the one i east and j north of it"""
    w=int((EXT-CUT)*8); x=slice(N-w,N) if i>0 else slice(0,w) if i<0 else slice(0,N); y=slice(0,w) if j>0 else slice(N-w,N) if j<0 else slice(0,N); return a[y,x]
PASTURE,HAY,CROP,MEADOW=1,2,3,4
def beside(l,n):
    """Open land that is part of a neighbour's field, however small its corner here; and where the neighbour has none, so that ours ends before the edge as if fenced."""
    t=np.zeros(n); bare=np.zeros((N,N),np.uint8)
    for i in (-1,0,1):
        for j in (-1,0,1):
            f=SH+f'country_{PI+i}_{PJ+j}.npz'
            if (i or j) and os.path.exists(f): a=strip(np.load(f)['c'],-i,-j); b=strip(l,i,j); t+=np.bincount(b[a>0],minlength=n); q=cv2.morphologyEx(((a==0)&(b>0)).astype(np.uint8),cv2.MORPH_OPEN,np.ones((33,33),np.uint8)); strip(bare,i,j)[:]|=q
    t[0]=0; return t>1600,cv2.dilate(bare,np.ones((49,49),np.uint8))>0
# open country: a large field far from any house was cut for hay if the photo shows it pale all over, otherwise cattle and horses keep it short and green
op=cv2.morphologyEx((((k[1]>.5)|(P[...,0]>.5))&(k[2]<.5)&~hm&(Z['near']>25)&~F['road']&~F['conc']&~F['water']).astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(61,61))); n_,l_,s_,_=cv2.connectedComponentsWithStats(op); ours,bare=beside(l_,n_); op=((s_[:,4]*.0625>6000)|ours)[l_]&(l_>0)&~bare; small=lambda a:cv2.resize(a.astype(np.float32),(N//8,N//8),interpolation=cv2.INTER_AREA); g_=small(op); q_=small((Z['M'].astype(np.float32).mean(-1)/255)**2.2*op)
op=op&(B(op,14)>.5); lin=(Z['M'].astype(np.float32)/255)**2.2; n_,l_=cv2.connectedComponents(op.astype(np.uint8)); ar=np.bincount(l_.ravel(),minlength=n_); what=np.zeros(n_,np.uint8); mean=np.stack([np.bincount(l_.ravel(),lin[...,i].ravel(),n_)/np.maximum(ar,1) for i in range(3)],1)
told=np.zeros((n_,5))
for i in (-1,0,1):
    for j in (-1,0,1):
        f=SH+f'country_{PI+i}_{PJ+j}.npz'
        if (i or j) and os.path.exists(f): a=np.load(f)['c']; b=strip(a,-i,-j); l=strip(l_,i,j); np.add.at(told,(l.ravel(),b.ravel()),1)
told[:,0]=0
for k in range(1,n_):
    (R_,G_,B_),L_=mean[k],mean[k]@[.3,.59,.11]; what[k]=HAY if L_>.335 else PASTURE if G_/R_>1.12 or L_<.2 else CROP if B_/R_>.70 else MEADOW
    if told[k].sum()>1600: what[k]=told[k].argmax()
    print('field',k,round(ar[k]*.0625/1e4,1),'ha',['','pasture','hay','crop','meadow'][what[k]],'light',round(float(L_),2),'told' if told[k].sum()>1600 else '')
land=what[l_]; hay=land==HAY; np.save(O+'country.npy',land); np.save(O+'hay.npy',np.packbits(hay))
# the rows that were drilled or mown, as the photo shows them: what is striped is smoothed along its stripes, and made as strong everywhere.
# a tractor keeps its direction over a whole field: another one counts only where it is clearly stronger over half a hectare, as at the ends of a field
half=cv2.resize(lin@np.array([.3,.59,.11],np.float32),(N//2,N//2),interpolation=cv2.INTER_AREA); mine=cv2.resize((land>0).astype(np.uint8),(N//2,N//2),interpolation=cv2.INTER_NEAREST).astype(np.float32); near=B(mine,5); band=(B(half*mine,1)/np.maximum(B(mine,1),.05)-B(half*mine,5)/np.maximum(near,.05))*mine; band=np.clip(band,-.06,.06)
TURN=24; f8=l_[4::8,4::8][:N//8,:N//8]; way=None
def along(a,r=40):
    k=np.zeros((2*r+1,2*r+1),np.float32); c,s=r*np.cos(a*np.pi/TURN),r*np.sin(a*np.pi/TURN); cv2.line(k,(int(round((r-c)*16)),int(round((r-s)*16))),(int(round((r+c)*16)),int(round((r+s)*16))),1,1,cv2.LINE_AA,4); return cv2.filter2D(band,-1,k/k.sum())/np.maximum(cv2.filter2D(mine,-1,k/k.sum()),.2)*mine
if land.any():
    E=np.stack([cv2.resize(along(a)**2,(N//8,N//8),interpolation=cv2.INTER_AREA) for a in range(TURN)]); m8=(land[4::8,4::8]>0).astype(np.float32); main=np.stack([np.bincount(f8.ravel(),e.ravel(),n_) for e in E]).argmax(0); E=np.stack([B(e,20)/np.maximum(B(m8,20),.05) for e in E]); E/=np.maximum(E.max(0),1e-12)
    for a in range(TURN): E[a]+=.5*((main==a)|(main==(a+1)%TURN)|(main==(a-1)%TURN))[f8]
    for i in (-1,0,1):              # the neighbour that came first keeps its direction across the edge
        for j in (-1,0,1):
            f=SH+f'country_{PI+i}_{PJ+j}.npz'; w=int(EXT-CUT); cut=lambda a,i,j:a[...,slice(0,w) if j>0 else slice(N//8-w,N//8) if j<0 else slice(0,N//8),slice(N//8-w,N//8) if i>0 else slice(0,w) if i<0 else slice(0,N//8)]
            if (i or j) and os.path.exists(f) and 'way' in (q:=np.load(f)):
                d=cut(q['way'],-i,-j); T=np.zeros((TURN,N//8,N//8),np.float32); cut(T,i,j)[:]=[(d==a) for a in range(TURN)]; E+=np.stack([np.minimum(6*B(e,10),3.) for e in T])
    way=np.where(m8>0,E.argmax(0),255).astype(np.uint8); W_=cv2.resize(E.argmax(0).astype(np.uint8),(N//2,N//2),interpolation=cv2.INTER_NEAREST); rows_=np.zeros_like(half); best=np.zeros_like(half)
    for a in np.unique(W_): m=W_==a; q=along(a); rows_[m]=q[m]; best[m]=B(q*q,60)[m]
    print('rows',round(time.time()-t0),[(k,int(main[k])) for k in range(1,n_) if ar[k]*.0625>1e4])
else: rows_=best=None
np.savez_compressed(SH+f'country_{PIECE}.npz',c=land,**({} if way is None else dict(way=way)))
rows_=np.zeros_like(half) if rows_ is None else np.clip(rows_/np.sqrt(np.maximum(best/np.maximum(B(mine,60),.1),1e-9)),-1.8,1.8)/1.8; rows_=cv2.resize(rows_,(N,N),interpolation=cv2.INTER_LINEAR); soft=lambda m,s=3:cv2.GaussianBlur(m.astype(np.float32),(0,0),s)
kind[...,1]*=1-.62*soft(land==PASTURE,6); g_=soft(hay|(land==MEADOW)); kind[...,1]=np.maximum(kind[...,1],g_); g_=soft(land==CROP,1.5); kind=np.maximum(kind*(1-g_[...,None]*np.array([0,0,1.],np.float32)),g_[...,None]*np.array([1,1,0.],np.float32))         # bark and long grass at once: that means a crop
M=(Z['M'].astype(np.float32)/255)**2.2; sh=Z['S']|(B(Z['V'],1.)>.35); road=F['road']|F['deck'] if 'deck' in F else F['road']; conc=F['conc']&~road; soil=~(road|conc|hm|F['water'])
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
for k,c,w in ((HAY,(1.22,1.14,.92),.30),(CROP,(1.,1.,1.),.42),(PASTURE,(.98,1.03,.95),.09),(MEADOW,(1.1,1.08,.95),.10)):        # the colour of summer, the rows and a little of the unevenness of the photo
    m=soft(land==k,1.5)[...,None]; u=(tint@np.array([.3,.59,.11],np.float32)); u=np.clip(u/np.maximum(B(u*(land==k),60)/np.maximum(B(land==k,60),.05),.1),.75,1.3); tint=tint*(1-m)+m*(np.array(c,np.float32)*((1+w*rows_)*(1+.5*(B(u,4)-1)))[...,None]) if (land==k).any() else tint
np.save(O+'kind.npy',np.clip(kind*255,0,255).astype(np.uint8)); e=int((EXT-CUT)*4); kind,tint=kind[e:-e,e:-e],tint[e:-e,e:-e]; os.makedirs(sys.argv[1],exist_ok=True); cv2.imwrite(sys.argv[1]+'/T_ground_kind.png',np.clip(kind[...,::-1]*255,0,255).astype(np.uint8)); cv2.imwrite(sys.argv[1]+'/T_ground_tint.jpg',np.clip(tint[...,::-1]*127.5,0,255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,92]); cv2.imwrite('/tmp/v.jpg',np.hstack([cv2.resize(np.clip(kind[...,::-1]*255,0,255).astype(np.uint8),(1000,1000),interpolation=cv2.INTER_AREA),cv2.resize(np.clip(tint[...,::-1]*127,0,255).astype(np.uint8),(1000,1000),interpolation=cv2.INTER_AREA)])); print(round(time.time()-t0))
