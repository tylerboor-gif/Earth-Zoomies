# When each strip of the photo was taken, and so where the sun stood. The finished photo takes each spot from the nearest strip.
from base import *; import geopandas as gpd, datetime as dt, cv2; from sun import sun; from pyproj import Transformer
LON0,LAT0=Transformer.from_crs(3089,4326,always_xy=True).transform(E0,N0)
def strips():
    """list of dict(az, el, y): the sun from the grid's north, clockwise; y: where the strip runs, metres north"""
    import pack; g=gpd.read_parquet(D+'frames.parquet'); c=g.geometry.centroid; x,y=to_local(c.x.values,c.y.values); g=g.assign(x=x,y=y); g=g[(abs(g.x)<700)&(abs(g.y)<2200)]; out=[]
    for fl,q in g.groupby('FL'):
        r=q.iloc[int(np.argmin(abs(q.x.values)))]; z=int(r.TimeZone.split('(')[1].split(')')[0]); t=dt.datetime.fromisoformat(f'{str(r.FlightDate)[:10]}T{r.FlightTime}')-dt.timedelta(hours=z); az,el=sun(t,LAT0,LON0); out.append(dict(fl=fl,az=az+np.degrees(pack.TURN),el=el,y=float(np.median(q.y)),t=t))
    return sorted(out,key=lambda a:a['y'])
def nearest(S):
    """for every row of 25 cm the number of its strip"""
    y=EXT-(np.arange(N25)+.5)*.25; return np.argmin(np.abs(y[:,None]-np.array([s['y'] for s in S])),1)
if __name__=='__main__':
    for s in strips(): print(s)
