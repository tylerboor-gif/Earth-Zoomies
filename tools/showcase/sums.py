# Notes for the setup script which models are made already: <name>.sum beside each .uasset. usage: sums.py <folder with *.zsm> <Models folder>; only for models that were really made from these files
import sys, struct, os, numpy as np, xxhash
for f in ('Small','Trees','Ground','Homes'):
    b=np.memmap(f'{sys.argv[1]}/{f}.zsm',np.uint8,'r'); n=struct.unpack('<II',b[:8].tobytes())[1]; o=[*np.frombuffer(b[8:8+8*n].tobytes(),'<u8').tolist(),len(b)]; k=0
    for i in range(n):
        m=b[o[i]:o[i+1]].tobytes(); l,=struct.unpack_from('<i',m,0); name=m[4:3+l].decode()
        if os.path.exists(f'{sys.argv[2]}/{name}.uasset'): open(f'{sys.argv[2]}/{name}.sum','w').write('2-%016x'%xxhash.xxh3_64_intdigest(m)); k+=1
    print(f,n,'noted',k)
