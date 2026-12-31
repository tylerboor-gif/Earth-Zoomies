# Where the sun stood. Good to about .1 degree.
import numpy as np, datetime as dt
def sun(t,lat,lon):
    """t: UTC datetime -> azimuth from north clockwise, elevation, degrees"""
    d=(t-dt.datetime(2000,1,1,12)).total_seconds()/86400; g=np.radians((357.529+.98560028*d)%360); q=(280.459+.98564736*d)%360; L=np.radians(q+1.915*np.sin(g)+.02*np.sin(2*g)); e=np.radians(23.439-3.6e-7*d)
    ra=np.arctan2(np.cos(e)*np.sin(L),np.cos(L)); de=np.arcsin(np.sin(e)*np.sin(L)); gmst=(18.697374558+24.06570982441908*d)%24; H=np.radians(gmst*15+lon)-ra; la=np.radians(lat)
    el=np.arcsin(np.sin(la)*np.sin(de)+np.cos(la)*np.cos(de)*np.cos(H)); az=np.arctan2(-np.sin(H),np.tan(de)*np.cos(la)-np.sin(la)*np.cos(H)); return np.degrees(az)%360,np.degrees(el)
