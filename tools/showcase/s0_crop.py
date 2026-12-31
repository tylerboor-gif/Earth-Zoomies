# Keep only the part of each photo that shows the area. Saves disk; offsets go to crops.json
from cams import *; import rasterio, json, sys
from rasterio.windows import Window
from concurrent.futures import ThreadPoolExecutor
C=load(); os.makedirs(D+'crop',exist_ok=True); J={}
def f(c):
    e=np.array([[x,y,z] for x in np.linspace(-HALF-15,HALF+15,9) for y in np.linspace(-HALF-15,HALF+15,9) for z in (298,335)]); uv,_=c.project(e)
    u0,v0=np.maximum(uv.min(0),0).astype(int)//16*16; u1,v1=np.minimum(uv.max(0),[c.w,c.h]).astype(int)
    if u1-u0<200 or v1-v0<200: os.remove(c.file); return c.id,None
    with rasterio.open(c.file) as r: im=r.read([1,2,3],window=Window(u0,v0,u1-u0,v1-v0))
    with rasterio.open(D+f'crop/{c.id}.tif','w',driver='GTiff',width=u1-u0,height=v1-v0,count=3,dtype='uint8',tiled=True,blockxsize=512,blockysize=512,compress='jpeg',photometric='ycbcr',JPEG_QUALITY=90) as w: w.write(im)
    os.remove(c.file); return c.id,[int(u0),int(v0),int(u1-u0),int(v1-v0)]
with ThreadPoolExecutor(3) as p:
    for k,v in p.map(f,[c for c in C.values() if os.path.exists(c.file)]): J[k]=v
json.dump(J,open(D+'crops.json','w')); print(len(J),sum(v is not None for v in J.values()))
