# Packs what the last step needs of a finished piece: 1.5 GB become about a tenth
from base import *
for n,k in (('layers',('veg','near')),('fields',None)):
    f=O+n+'.npz'; Z=np.load(f); d={q:Z[q] for q in (k or Z.files)}; np.savez_compressed(f+'.new.npz',**d); os.replace(f+'.new.npz',f); print(n,os.path.getsize(f)>>20,'MB')
