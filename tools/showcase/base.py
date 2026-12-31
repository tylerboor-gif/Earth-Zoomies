# Shared: the local frame. Metres east, north, up from a point in the middle of the area. State plane feet (EPSG 3089) in, metres out.
import numpy as np, os
F=1200/3937
E0,N0=5310424.9,3886393.5     # ft, middle of the area
H0=0.0
HALF=520.0                    # m, half the side of the area kept
HERE=os.path.dirname(os.path.abspath(__file__)); WORK=os.environ.get('SHOWCASE_WORK','/home/user')
D=WORK+'/data/ky/'; OV=WORK+'/data/ov/'; O=WORK+'/work/out/'     # photos and laser scan, map, everything worked out
def to_local(x,y): return (np.asarray(x)-E0)*F,(np.asarray(y)-N0)*F
def to_sp(e,n): return np.asarray(e)/F+E0,np.asarray(n)/F+N0
