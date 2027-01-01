# Lays finished pieces side by side: how well do heights, surfaces and colours meet at their edges? Also draws one map of all. usage: seams.py <Content/Place> <map.jpg>
import sys, glob, re, struct, numpy as np, cv2
TOP,OUT=sys.argv[1:3]; P={}
def cstr(b,o): n,=struct.unpack_from('<i',b,o); return b[o+4:o+3+n].decode(),o+4+n
def layout(f):
    L=open(f,'rb').read(); o=4+48+64
    for _ in range(4): nc,=struct.unpack_from('<I',L,o); o+=4+24*nc
    ng,=struct.unpack_from('<I',L,o); o+=4
    for _ in range(ng): _,o=cstr(L,o); kind,k,reach,n=struct.unpack_from('<BBfI',L,o); o+=10+28*n+4*k*n
    nh,=struct.unpack_from('<I',L,o); o+=4
    for _ in range(nh): o+=36; _,o=cstr(L,o); k,=struct.unpack_from('<I',L,o); o+=4+8*k
    side,cell=struct.unpack_from('<if',L,o); o+=8; G=np.frombuffer(L,np.uint8,side*side,o).reshape(side,side); H=np.frombuffer(L,'<i2',side*side,o+side*side).reshape(side,side)/100; base=struct.unpack_from('<6d',L,4)
    return G,H,cell/100,base
for d in sorted(glob.glob(TOP+'/p_*/layout.bin')):
    i,j=map(int,re.search(r'p_(-?\d+)_(-?\d+)/',d).groups()); G,H,c,b=layout(d); f=d[:-10]; P[i,j]=(G,H,cv2.imread(f+'T_ground_tint.jpg'),cv2.imread(f+'T_ground_kind.png'),b)
    assert c==.5, f'{f}: cells of {c} m'
    if len(P)==1: print('grid',G.shape,c,'m; tint',P[i,j][2].shape,'; numbers in front',np.round(b,3))
import pack; iv=np.linalg.inv(pack.TE)          # the height map lies along true north, the pieces along the state's grid
def edge(A,di,dj):
    H,c=A[1],.5; n=len(H); a=np.arange(-511.5,512,.5); g=np.c_[np.full(len(a),512.*di),a] if di else np.c_[a,np.full(len(a),512.*dj)]; q=g@pack.TE.T; r=(n*c/2-q[:,1])/c-.5; k=(q[:,0]+n*c/2)/c-.5
    v=cv2.remap(H.astype(np.float32),k[None].astype(np.float32),r[None].astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)[0]; return v
for (i,j),A in P.items():
    for di,dj,a,b in ((1,0,np.s_[:,-1],np.s_[:,0]),(0,1,np.s_[0,:],np.s_[-1,:])):
        B=P.get((i+di,j+dj))
        if B is None: continue
        dh=edge(A,di,dj)-edge(B,-di,-dj); q=abs(dh-np.nanmedian(dh)); t=lambda I,s:cv2.GaussianBlur(I,(0,0),3)[s].astype(float); dt=abs(t(A[2],a)-t(B[2],b)).mean(1); dk=abs(t(A[3],a)-t(B[3],b)).max(1)
        print(f'{i},{j} to {i+di},{j+dj}: height median {np.nanmedian(dh):+.3f} m, off by 90% < {np.nanquantile(q,.9):.3f}, worst {np.nanmax(q):.2f} at {int(np.nanargmax(q))}; colour {dt.mean():.1f} of 255, 95% {np.quantile(dt,.95):.0f}; kind differs on {(dk>60).mean():.1%}')
I=[k[0] for k in P]; J=[k[1] for k in P]; s=700; M=np.full(((max(J)-min(J)+1)*s,(max(I)-min(I)+1)*s,3),40,np.uint8)
for (i,j),A in P.items():
    t=cv2.resize(A[2],(s,s),interpolation=cv2.INTER_AREA).astype(float)/128; k=cv2.resize(A[3],(s,s),interpolation=cv2.INTER_AREA).astype(float)[...,::-1]/255; m=(len(A[0])-2048)//2; g=cv2.resize(A[0][m:m+2048,m:m+2048],(s,s),interpolation=cv2.INTER_NEAREST)
    col=np.array([70,120,80.])*t; crop=np.minimum(k[...,0],k[...,1])[...,None]
    for q,cc in ((1,(110,170,175)),(2,(60,80,90)),(0,(40,60,85))): col+=(np.array(cc)*t-col)*np.maximum(k[...,q:q+1]-crop*(q<2),0)
    col+=(np.array([40,80,50])*t-col)*crop; r=(max(J)-j)*s; c=(i-min(I))*s; col=np.where((g==0)[...,None],col,col*.5+np.array([[0,0,0],[90,90,90],[130,140,145],[120,60,30],[100,100,160],[140,140,140],[60,60,60],[90,90,90]])[g%8]*.5+20); M[r:r+s,c:c+s]=col.clip(0,255)
cv2.imwrite(OUT,M,[1,88]); print({k:dict(zip(*np.unique(v[0],return_counts=True))) for k,v in list(P.items())[:1]})
