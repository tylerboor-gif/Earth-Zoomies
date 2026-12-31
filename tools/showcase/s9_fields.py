# Clean areas of road, concrete and water, and one smooth surface for each of them
from facade import *; from skimage import measure; import time, geopandas as gpd
N=4096; r=.25; t0=time.time(); Z=dict(np.load(O+'layers.npz')); P=np.load(O+'prob.npy').astype(np.float32); B=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s)
# where houses stand nobody knows the ground; let it be soil
hm=Z['hm']>0
def drop(m,lo,hi):
    """fill holes under hi m2, forget islands under lo m2"""
    n,l,s,_=cv2.connectedComponentsWithStats(m.astype(np.uint8),connectivity=4); m=(s[:,4]*r*r>=lo)[l]&(l>0); n,l,s,_=cv2.connectedComponentsWithStats((~m).astype(np.uint8),connectivity=4); return m|((s[:,4]*r*r<hi)[l]&(l>0))
pr=P[...,1]+P[...,7]; pc=P[...,2].copy(); pw=np.maximum(P[...,4],0)
road=drop(B(pr,1.2)>.5,60,9); near_road=cv2.dilate(road.astype(np.uint8),np.ones((9,9)))>0
# asphalt that isn't tied to a street is a patio, a trampoline or a shadow
pave=(B(pr+pc,1.)>.5)&~hm; conc=drop(pave&~road,2.5,1.5); conc=cv2.morphologyEx(conc.astype(np.uint8),cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(3,3)))>0; conc=drop(conc,2.5,1.5)&~road
water=drop(B(pw,1.2)>.5,8,8)&~hm; road&=~water; conc&=~water
np.savez(O+'masks.npz',road=road,conc=conc,water=water,hm=hm)
import subprocess, sys, os; os.environ.get('PLANNED') or subprocess.run([sys.executable,HERE+'/s9a_plan.py'],check=True); q=np.load(O+'plan.npz'); road,conc=[np.unpackbits(q[k]).reshape(N,N).astype(bool) for k in ('road','conc')]; water&=~(road|conc)
print('masks',round(time.time()-t0),road.mean(),conc.mean(),water.mean())
g=Z['g']
def field(m,s,s2=8):
    """heights of one kind of surface, smoothed among its own points and carried on beyond its edge"""
    w=cv2.erode(m.astype(np.uint8),np.ones((3,3))).astype(np.float32); a=B(g*w,s)/np.maximum(B(w,s),1e-6); k=B(w,s); b=B(g*w,s2)/np.maximum(B(w,s2),1e-9); k2=B(w,s2); t=np.clip(k*8,0,1); out=a*t+b*(1-t); return np.where(k2>1e-5,out,g).astype(np.float32)
zr=field(road,4,10); zc=field(conc,2.2,6)
dR=cv2.distanceTransform((~road).astype(np.uint8),cv2.DIST_L2,5)*r; dC=cv2.distanceTransform((~conc).astype(np.uint8),cv2.DIST_L2,5)*r
S=lambda x:np.clip(x,0,1)**2*(3-2*np.clip(x,0,1))
# near the street a drive comes down to the gutter
zc=zr+.025+(np.maximum(zc-zr,.0)-.025)*S(dR/2.2); zc=np.where(dR>8,field(conc,2.2,6),zc)
way=drop(np.isin(np.arange(1),[0]),0,0) if False else None
KERB=.13; mot=np.zeros((N,N),np.uint8)
sg=gpd.read_parquet(O+'streets.parquet')
for q in sg.geometry[sg['class']=='motorway']:
    for l in (q.geoms if hasattr(q,'geoms') else [q]): p=shapely.get_coordinates(l); cv2.polylines(mot,[np.round(np.c_[(p[:,0]+512)/r,(512-p[:,1])/r]).astype(np.int32)],False,1,int(34/r))
kerb=np.where(mot>0,0.,KERB).astype(np.float32); kerb*=S((dC-.15)/.7)*1.; kerb=np.maximum(kerb,.02)
soil=B(g,1.2); soil=zr+kerb*.95+(soil-zr-kerb*.95)*S(dR/2.4); m=S((dC-.1)/1.); soil=np.where(conc,zc-.03,zc-.02+(soil-zc+.02)*m)
wl=[]; n,l,s,c=cv2.connectedComponentsWithStats(water.astype(np.uint8)); level=np.full((N,N),np.nan,np.float32)
for i in range(1,n):
    e=(cv2.dilate((l==i).astype(np.uint8),np.ones((3,3)))>0)&(l!=i); big=s[i,4]*r*r>150; z=np.percentile(g[l==i],25) if big else np.median(g[e])-.12; level[l==i]=z; wl.append((i,round(s[i,4]*r*r),round(float(z),2),big))
print(wl[:12],len(wl),round(time.time()-t0))
np.savez(O+'fields.npz',road=road,conc=conc,water=water,zr=zr,zc=zc,soil=soil.astype(np.float32),kerb=kerb,level=level,dR=dR,dC=dC,hm=hm)
