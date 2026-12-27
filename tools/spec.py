# spec.py file[:t0:dur] …  → harmonic/tonal summary used to compare synth engines with recordings
import sys,subprocess,glob,numpy as np
def load(f,t0=0,d=None,sr=22050):
    c=['ffmpeg','-v','error','-ss',str(t0)]+(['-t',str(d)] if d else [])+['-i',f,'-ac','1','-ar',str(sr),'-f','f32le','-']
    return np.frombuffer(subprocess.run(c,capture_output=True).stdout,np.float32)
B=[(30,60),(60,120),(120,250),(250,500),(500,1000),(1000,2000),(2000,4000),(4000,10000)]
def info(x,sr=22050):
    n=8192;w=np.hanning(n);H=n//4
    S=np.array([np.abs(np.fft.rfft(x[i:i+n]*w))**2 for i in range(0,max(1,len(x)-n),H)]);f=np.fft.rfftfreq(n,1/sr);P=S.mean(0)
    b=np.array([P[(f>=a)&(f<c)].sum() for a,c in B]);b=10*np.log10(b/b.sum()+1e-9)
    # periodicity from the autocorrelation of the first second
    y=x[:sr]-x[:sr].mean();a=np.fft.irfft(np.abs(np.fft.rfft(y,2*len(y)))**2)[:len(y)];a/=a[0];lo,hi=int(sr/400),int(sr/20);k=lo+np.argmax(a[lo:hi]);
    flat=np.exp(np.log(P[(f>100)&(f<4000)]+1e-12).mean())/P[(f>100)&(f<4000)].mean()
    crest=np.abs(x).max()/np.sqrt((x**2).mean())
    return f"f0 {sr/k:5.1f}Hz per {a[k]:.2f} flat {flat:.3f} crest {crest:4.1f} | "+' '.join(f'{v:6.1f}' for v in b)
if __name__=='__main__':
    print(' '*52+'oct bands 30 60 120 250 500 1k 2k 4k-10k')
    for a in sys.argv[1:]:
        p=a.split('@');f=sorted(glob.glob(p[0]))[0];t=[float(v) for v in p[1].split('+')] if len(p)>1 else [0,None];x=load(f,*t);print(f.split('/')[-1][:44].ljust(45),f'{len(x)/22050:5.1f}s',info(x))
