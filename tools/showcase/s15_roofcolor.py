# What colour every roof is, from the picture from above: sunlit parts only, the slope's share of the sun taken out, streets and concrete as the measure
from facade import *; import cv2, geopandas as gpd, datetime as dt
import flight
Z=np.load(O+'layers.npz'); M=Z['M'].astype(np.float32)/255; S=cv2.dilate(Z['S'].astype(np.uint8),np.ones((3,3)))>0; V=Z['V']; F=np.load(O+'fields.npz'); N=N25
ST=flight.strips(); k=ST[int(np.bincount(flight.nearest(ST)).argmax())]; az,el=np.radians(k['az']),np.radians(k['el']); s=np.array([np.sin(az)*np.cos(el),np.cos(az)*np.cos(el),np.sin(el)])
ref=(V<.1)&(Z['veg']<.4)&~S; v=lambda m,q:np.array([np.median(M[...,i][m&q]) for i in range(3)])
road=v(cv2.erode(F['road'].astype(np.uint8),np.ones((5,5)))>0,ref); conc=v(cv2.erode(F['conc'].astype(np.uint8),np.ones((3,3)))>0,ref); dark=v(cv2.erode(F['conc'].astype(np.uint8),np.ones((3,3)))>0,(cv2.erode(Z['S'].astype(np.uint8),np.ones((5,5)))>0)&(Z['veg']<.4))
# light that comes back, as a share of what falls on level ground in the sun: street .20, concrete .36, concrete in the shade .36 x .15
dark=road/road.mean()*dark.mean()       # shade is lit by the blue sky; a dark roof in the sun isn't, so only the brightness of the shade counts
a_r,a_c,sky=.20,.36,.15; curve=[(np.array([0,dark[i],road[i],conc[i],1.]),np.array([.004,a_c*sky,a_r,a_c,.62])) for i in range(3)]
print('street',road,'concrete',conc,'in the shade',dark)
def light(p): return np.stack([np.interp(p[...,i],*curve[i]) for i in range(3)],-1)
R=pickle.load(open(O+'blocks2.pkl','rb')); out={}
for k,q in R.items():
    if not isinstance(q,dict): continue
    h=Home(q); got=[]; w8=[]
    for f in roofs(h.blocks):
        g=shapely.affinity.affine_transform(f['poly'].buffer(-.45),[h.M[0,0],h.M[0,1],h.M[1,0],h.M[1,1],*h.c]) if not f['poly'].buffer(-.45).is_empty else None
        if g is None or g.area<2: continue
        p=h.blocks[f['block']].P[f['plane']]; n=np.r_[-(h.M@p[:2]),1.]; n/=np.linalg.norm(n); E=sky*(1+n[2])/2+(1-sky)*max(n@s,0)/s[2]
        if n@s<.25: continue
        x0,y0,x1,y1=g.bounds; a,b=max(int((x0+EXT)*4),0),max(int((EXT-y1)*4),0); W,Hh=min(int((x1+EXT)*4)+2,N)-a,min(int((EXT-y0)*4)+2,N)-b
        if W<2 or Hh<2: continue
        m=np.zeros((Hh,W),np.uint8)
        for pg in polys(g): cv2.fillPoly(m,[np.round(np.c_[(np.array(pg.exterior.coords)[:,0]+EXT)*4-a-.5,(EXT-np.array(pg.exterior.coords)[:,1])*4-b-.5]).astype(np.int32)],1)
        i=m>0
        if i.sum()<20: continue
        got.append(light(M[b:b+Hh,a:a+W][i])/E); w8.append(np.full(i.sum(),n@s))
    if not got: continue
    c=np.concatenate(got); med=np.median(c[c.sum(1)>=np.median(c.sum(1))*.9],0); near=np.abs(c-med).max(1)<.05; out[k]=dict(rgb=np.median(c[near],0) if near.sum()>20 else med,n=len(c),spread=float(np.median(np.abs(c-med).max(1))))
# under a golden sun blue slates and brown ones look the same gray: what the photo tells apart is set further apart, around a plain gray
for o in out.values(): g=float(np.mean(o['rgb'])); o['rgb']=np.clip(g*1.05*np.clip((np.asarray(o['rgb'])/max(g,1e-3))**1.5,.72,1.4)*(g/.12)**.25,.02,.5)
pickle.dump(out,open(O+'roofcolor.pkl','wb')); c=np.array([o['rgb'] for o in out.values()]); print(len(out),'of',len(R),'share of light, 5/50/95 %',np.percentile(c,[5,50,95],axis=0).round(3).tolist(),'spread',np.median([o['spread'] for o in out.values()]))
