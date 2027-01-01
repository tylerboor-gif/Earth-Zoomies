# Fetches what one piece needs: laser tiles and the finished photo from above (7.6 cm a pixel, read straight from the state's store), put together at 12.5 cm. Only public data; nothing is asked for but these files.
from base import *; import cv2, subprocess, time, warnings, geopandas as gpd; warnings.filterwarnings('ignore')
from shapely.geometry import box
S3='https://kyfromabove.s3.us-west-2.amazonaws.com/'; t0=time.time(); M=HALF+62; Q=box(*to_sp(-M,-M),*to_sp(M,M))
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_NUM_THREADS='4',VSI_CACHE='TRUE',CPL_VSIL_CURL_CHUNK_SIZE='2097152',GDAL_CACHEMAX='512',GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES',GDAL_HTTP_MAX_RETRY='5',GDAL_HTTP_RETRY_DELAY='2')
import rasterio; from rasterio.windows import Window
g=gpd.read_file(D+'kyfromabove_phase3_pointcloud_5k_grid.gpkg',layer='phase3_pointcloud_tile_index').to_crs(3089); g=g[g.intersects(Q)]; os.makedirs(D+'lidar',exist_ok=True); size=0
for n,u in zip(g.tilename,g.aws_url):
    f=D+f'lidar/{n}.copc.laz'
    if not os.path.exists(f): subprocess.run(['curl','-sf','--retry','5','-o',f+'.part',u],check=True); os.rename(f+'.part',f)
open(O+'laser.txt','w').write('\n'.join(g.tilename)); n=N125; A=np.zeros((n,n,3),np.uint8); E=EXT; done=np.zeros((n,n),bool)
# every pixel takes the mean of the photo below it; the photo's grid is the same state grid, in feet
for name,q in zip(g.tilename,g.geometry):
    u=S3+f'imagery/orthos/Phase3/KY_KYAPED_2024_Season1_3IN/{name}_2024_Season1_3IN_cog.tif'
    with rasterio.open('/vsicurl/'+u) as r:
        b=r.bounds; x0,y0=to_local(b.left,b.bottom); x1,y1=to_local(b.right,b.top); c0,c1=max(int(np.floor((x0+E)*8)),0),min(int(np.ceil((x1+E)*8)),n); r0,r1=max(int(np.floor((E-y1)*8)),0),min(int(np.ceil((E-y0)*8)),n)
        if c1<=c0 or r1<=r0: continue
        for a in range(r0,r1,1024):
            e=min(a+1024,r1); L,T=to_sp(c0/8-E,E-a/8); R,B=to_sp(c1/8-E,E-e/8); pw=.25; u0,u1=int(np.floor((L-b.left)/pw))-2,int(np.ceil((R-b.left)/pw))+2; v0,v1=int(np.floor((b.top-T)/pw))-2,int(np.ceil((b.top-B)/pw))+2; u0,v0=max(u0,0),max(v0,0); u1,v1=min(u1,r.width),min(v1,r.height)
            if u1-u0<2 or v1-v0<2: continue
            im=r.read([1,2,3],window=Window(u0,v0,u1-u0,v1-v0)).transpose(1,2,0); s=.125/F/pw     # photo pixels in one of ours: 1.64
            im=cv2.GaussianBlur(im,(0,0),.45*np.sqrt(s*s-1)); X=((c0+np.arange(c1-c0)+.5)*.125/F+(to_sp(-E,0)[0]-b.left))/pw-u0-.5; Y=((a+np.arange(e-a)+.5)*.125/F+(b.top-to_sp(0,E)[1]))/pw-v0-.5
            X,Y=np.meshgrid(X.astype(np.float32),Y.astype(np.float32)); ok=(X>-.6)&(Y>-.6)&(X<im.shape[1]-.4)&(Y<im.shape[0]-.4)&~done[a:e,c0:c1]; q_=cv2.remap(im,X,Y,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE); A[a:e,c0:c1][ok]=q_[ok]; done[a:e,c0:c1]|=ok
print('photo covers',round(float(done.mean()),4),round(time.time()-t0)); assert done.mean()>.999
np.save(O+'mosaic.npy',A); cv2.imwrite(O+'look.jpg',cv2.resize(A[...,::-1],(1360,1360),interpolation=cv2.INTER_AREA))
