from base import *
import geopandas as gpd, rasterio, cv2
from rasterio.windows import from_bounds
from scipy.spatial import cKDTree
# bare ground, 0.5 m cells from ground returns
L=np.load(O+'lidar.npy'); G=L[(L[:,3]==2)]
n=int((HALF+50)*2/.5); a=np.arange(n)*.5-(HALF+50)+.25
t=cKDTree(G[:,:2]); X,Y=np.meshgrid(a,a); d,i=t.query(np.c_[X.ravel(),Y.ravel()],k=6,workers=-1)
w=1/(d+.15)**2; z=(G[i,2]*w).sum(1)/w.sum(1); g=z.reshape(n,n).astype(np.float32); g=cv2.GaussianBlur(g,(0,0),1.2)
np.save(O+'ground.npy',g); print(g.shape,g.min(),g.max(), 'gap max',d[:,0].max())
b=gpd.read_parquet(OV+'lex_building.parquet').to_crs(3089)
from shapely.affinity import affine_transform
b['geometry']=b.geometry.map(lambda p:affine_transform(p,[F,0,0,F,-E0*F,-N0*F]))
from shapely.geometry import box; b=b[b.intersects(box(-HALF,-HALF,HALF,HALF))].sort_values('id').reset_index(drop=True); b=b.set_crs(None,allow_override=True)
b['src']=b['sources'].map(lambda s:s[0]['dataset']); print(len(b),b.src.value_counts().to_dict(), b['class'].value_counts().to_dict()); 
b[['id','class','height','num_floors','src','geometry']].to_parquet(O+'foot.parquet'); print(b.area.describe())
