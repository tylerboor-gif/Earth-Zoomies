# Everything known about each 25 cm of ground: colour, texture, laser brightness, shade, what stands above and near it
from facade import *; from sun import sun
import datetime as dt, time, geopandas as gpd
from pyproj import Transformer
N=4096; r=.25; t0=time.time()
A=np.load(O+'mosaic.npy'); M=cv2.resize(A,(N,N),interpolation=cv2.INTER_AREA)
C=np.zeros((N,N,3),np.uint8)
for i in range(16):
    for j in range(16): C[j*256:j*256+256,i*256:i*256+256]=cv2.resize(np.load(f'{O}ortho/{i}_{j}.npy',mmap_mode='r')[1],(256,256),interpolation=cv2.INTER_AREA)
G=np.load(O+'ground.npy'); m=(G.shape[0]-1024*2)//2; g=cv2.resize(G[m:m+2048,m:m+2048],(N,N),interpolation=cv2.INTER_LINEAR)
from s2_roofs import ground_at
xx=-512+(np.arange(N)+.5)*r; yy=512-(np.arange(N)+.5)*r; X,Y=np.meshgrid(xx,yy); g=np.concatenate([ground_at(G,X[k:k+512],Y[k:k+512]) for k in range(0,N,512)]).astype(np.float32); print('ground',round(time.time()-t0))
# roofs from the blocks, as a height map and a mask
H=np.full((N,N),-1.,np.float32); R=pickle.load(open(O+'blocks2.pkl','rb')); hm=np.zeros((N,N),np.uint8)
for q in [q for q in R.values() if q]:
    h=Home(q)
    if not h.blocks: continue
    c=np.concatenate([shapely.get_coordinates(b.W) for b in h.blocks]); w=c@h.M.T+h.c; x0,y0=w.min(0); x1,y1=w.max(0); a0,a1=int((x0+512)/r)-1,int((x1+512)/r)+2; b0,b1=int((512-y1)/r)-1,int((512-y0)/r)+2; a0,b0=max(a0,0),max(b0,0); a1,b1=min(a1,N),min(b1,N)
    if a1<=a0 or b1<=b0: continue
    P=np.stack([X[b0:b1,a0:a1],Y[b0:b1,a0:a1]],-1); uv=((P-h.c)@h.M).reshape(-1,2); z=np.full(len(uv),-1.)
    for b in h.blocks: i=(uv[:,0]>=b.w[0])&(uv[:,0]<=b.w[2])&(uv[:,1]>=b.w[1])&(uv[:,1]<=b.w[3]); z[i]=np.maximum(z[i],b.H(uv[i]))
    z=z.reshape(P.shape[:2]); H[b0:b1,a0:a1]=np.maximum(H[b0:b1,a0:a1],z); hm[b0:b1,a0:a1]|=(z>0).astype(np.uint8)
h=np.where(hm>0,H-g,0)
L=np.load(O+'lidar.npy',mmap_mode='r'); c=((np.array(L[:,0])+512)/r).astype(int); q=((512-np.array(L[:,1]))/r).astype(int); ok=(c>=0)&(c<N)&(q>=0)&(q<N)&(np.array(L[:,3])!=7)&(np.array(L[:,3])!=18); c,q=c[ok],q[ok]; z=np.array(L[:,2])[ok]-g[q,c]; nr=np.array(L[:,5])[ok]
veg=np.zeros((N,N),np.float32); i=(z>.6)&(z<45)&(hm[q,c]==0); np.maximum.at(veg,(q[i],c[i]),z[i]); cnt=np.zeros((N,N),np.float32); np.add.at(cnt,(q,c),1.); up=np.zeros((N,N),np.float32); np.add.at(up,(q[i],c[i]),1.)
B=lambda a,s:cv2.GaussianBlur(a,(0,0),s); dens=B(up,3)/np.maximum(B(cnt,3),.02); vg=cv2.dilate(veg,np.ones((3,3),np.uint8)); print('laser',round(time.time()-t0))
def shade(top,az,el,reach):
    a=np.radians(az); dx,dy=np.sin(a),np.cos(a); tn=np.tan(np.radians(el)); S=np.zeros((N,N),bool)
    for k in range(1,int(reach/tn/r)+1):
        d=k*r; ox,oy=dx*d/r,-dy*d/r; T=np.float32([[1,0,ox],[0,1,oy]]); q=cv2.warpAffine(top,T,(N,N),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderValue=-1); S|=q>g+d*tn
    return S
az,el=sun(dt.datetime(2024,2,6,18,24),37.9887,-84.3995); az-=0.80 ; print('sun',az,el)
S=shade(np.where(hm>0,H,-1).astype(np.float32),az,el,11); V=shade(np.where(vg>1.,vg+g,-1).astype(np.float32),az,el,22); print('shade',round(time.time()-t0))
I=np.load(O+'intensity.npy'); ii=np.isnan(I); I=np.where(ii,45000,I)/50000
tr=Transformer.from_crs(4326,3089,always_xy=True); f=lambda c:np.c_[to_local(*tr.transform(c[:,0],c[:,1]))]
def lines(n): d=gpd.read_parquet(OV+f'lex_{n}.parquet'); d=d.cx[-84.408:-84.391,37.982:37.996]; d=d.set_geometry(shapely.transform(d.geometry.values,f)); return d[d.intersects(box(-600,-600,600,600))]
def dist(geoms,lw=1):
    im=np.full((N,N),255,np.uint8)
    for q in geoms:
        for l in (q.geoms if hasattr(q,'geoms') else [q]): p=np.c_[(shapely.get_coordinates(l)[:,0]+512)/r,(512-shapely.get_coordinates(l)[:,1])/r]; cv2.polylines(im,[np.round(p*16).astype(np.int32)],False,0,lw,cv2.LINE_8,4)
    return np.minimum(cv2.distanceTransform(im,cv2.DIST_L2,5)*r,40)
sg=lines('segment'); wt=lines('water'); sg.to_parquet(O+'streets.parquet'); wt.to_parquet(O+'water.parquet'); print(sg['class'].value_counts().to_dict(),wt['class'].value_counts().to_dict())
road=dist(sg.geometry[sg['class'].isin(['residential','tertiary','secondary','primary','motorway','unclassified','trunk'])]); serv=dist(sg.geometry[sg['class']=='service']); foot=dist(sg.geometry[sg['class'].isin(['footway','cycleway','path','steps'])])
wm=np.zeros((N,N),np.uint8)
for q in wt.geometry[wt.geometry.type.isin(['Polygon','MultiPolygon'])]:
    for l in (q.geoms if hasattr(q,'geoms') else [q]): p=shapely.get_coordinates(l.exterior); cv2.fillPoly(wm,[np.round(np.c_[(p[:,0]+512)/r,(512-p[:,1])/r]).astype(np.int32)],1)
near=np.minimum(cv2.distanceTransform(1-hm,cv2.DIST_L2,5)*r,40)
np.savez(O+'layers.npz',C=C,M=M,g=g,h=h.astype(np.float32),hm=hm,veg=vg,dens=dens.astype(np.float32),S=S,V=V,I=I.astype(np.float32),road=road,serv=serv,foot=foot,wm=wm,near=near); print(round(time.time()-t0))
