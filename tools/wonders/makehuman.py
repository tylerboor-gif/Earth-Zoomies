import numpy as np
D = ''  # MakeHuman data folder (CC0 assets), set by the caller
def base(groups=('body',)):
    V=[];F=[];g=''
    for l in open(D+'3dobjs/base.obj'):
        if l.startswith('v '):V.append([float(a) for a in l.split()[1:4]])
        elif l.startswith('g '):g=l[2:].strip()
        elif l.startswith('f ') and g in groups:F.append([int(a.split('/')[0])-1 for a in l.split()[1:]])
    return np.array(V),F
def add(V,name,w=1.0):
    for l in open(D+'targets/'+name+'.target'):
        if l[0]=='#' or not l.strip():continue
        a=l.split();V[int(a[0])]+=w*np.array([float(x) for x in a[1:4]])
