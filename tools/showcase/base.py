# Shared: the local frame. Metres east, north, up from a point in the middle of the area. State plane feet (EPSG 3089) in, metres out.
import numpy as np, os
F=1200/3937
PIECE=os.environ.get('PIECE','0_0'); PI,PJ=map(int,PIECE.split('_'))      # which square kilometre: steps east and north of Chilesburg
CUT=512.0                     # m, half the side of a piece
E0,N0=5310424.9+PI*2*CUT/F,3886393.5+PJ*2*CUT/F     # ft, its middle
EXT=544.0                     # m, half of what is worked out, so that neighbours agree along their common edge
N25,N125=int(EXT*8),int(EXT*16)     # cells of 25 cm and of 12.5 cm along it
HALF=EXT+8                    # m, buildings are looked for this far out
HERE=os.path.dirname(os.path.abspath(__file__)); WORK=os.environ.get('SHOWCASE_WORK','/home/user')
D=WORK+'/data/ky/'; OV=WORK+'/data/ov/'; O=WORK+f'/work/out/{PIECE}/'; SH=WORK+'/work/out/shared/'     # photos and laser scan, map, everything worked out
os.makedirs(O,exist_ok=True); os.makedirs(SH,exist_ok=True)
def inside(x,y): return (x>=-CUT)&(x<CUT)&(y>=-CUT)&(y<CUT)      # each thing belongs to one piece
def to_local(x,y): return (np.asarray(x)-E0)*F,(np.asarray(y)-N0)*F
def to_sp(e,n): return np.asarray(e)/F+E0,np.asarray(n)/F+N0
