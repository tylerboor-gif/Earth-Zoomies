# Where streets cross the edge of a piece: camera lines for the robot player, looking outward along the street from 25 m inside. usage: border.py <folder of the piece> e|w|n|s
import sys, os, re, math, struct, numpy as np, shapely, geopandas as gpd
DIR,SIDE=sys.argv[1:3]; os.environ['PIECE']=re.search(r'p_(-?\d+_-?\d+)',DIR)[1]; from base import O; from pack import TE
lon,lat=struct.unpack_from('<2d',open(DIR+'/layout.bin','rb').read(),4); S=gpd.read_parquet(O+'streets.parquet'); a={'e':(512,0),'w':(-512,0),'n':(0,512),'s':(0,-512)}[SIDE]; out=np.sign(a); line=shapely.LineString([np.array(a)+np.array([a[1],a[0]]),np.array(a)-np.array([a[1],a[0]])])
def still(e,t,h,drop=3): e,t=TE@np.asarray(e,float),TE@np.asarray(t,float); d=t-e; return f'still {lat+e[1]/110990:.6f} {lon+e[0]/(111320*math.cos(math.radians(lat))):.6f} {h} {math.degrees(math.atan2(*d))%360:.0f} {-drop}'
if __name__=='__main__':
    for g,c in zip(S.geometry,S['class']):
        for l in (g.geoms if hasattr(g,'geoms') else [g]):
            x=l.intersection(line)
            for p in (getattr(x,'geoms',[x]) if not x.is_empty else []):
                if p.geom_type!='Point': continue
                s=l.project(p); q=[np.array(l.interpolate(max(0,min(l.length,s+k))).coords[0]) for k in (-25,25)]; q=sorted(q,key=lambda v:v@out); print(still(q[0],q[1],1.9),'  #',c,np.round(p.coords[0],0))
