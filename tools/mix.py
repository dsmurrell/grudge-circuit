import sys,numpy as np
for o in sys.argv[1:]:
    sr=int(open(o+'.sr').read()); R={}
    for k in('mix','engine','sfx','music'): x=np.fromfile(f'{o}-{k}.raw',np.int16).reshape(-1,2).mean(1)/32767; R[k]=x
    print(o)
    for k,x in R.items():
        h=sr//10;n=len(x)//h;e=20*np.log10(np.sqrt((x[:n*h].reshape(n,h)**2).mean(1))+1e-6);S=np.abs(np.fft.rfft(x[:len(x)//8192*8192].reshape(-1,8192)*np.hanning(8192),axis=1))**2;P=S.mean(0);f=np.fft.rfftfreq(8192,1/sr);b=[P[(f>=a)&(f<c)].sum() for a,c in[(20,120),(120,500),(500,2000),(2000,6000),(6000,20000)]];b=10*np.log10(np.array(b)/sum(b)+1e-9);q=max(1,n//90);env=''.join(' .:-=+*#%@'[int(np.clip((v+55)/5.5,0,9))] for v in[e[i:i+q].max() for i in range(0,n,q)])
        print(f"{k:7} med {np.median(e):6.1f} p95 {np.percentile(e,95):6.1f} peak {np.abs(x).max():.2f} clip {(np.abs(x)>.995).mean()*100:.3f}% bands",' '.join(f'{v:6.1f}' for v in b),'|'+env+'|')
