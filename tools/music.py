"""Original score, synthesised. usage: music.py <song>|all → public/audio/m_<song>[_hot].mp3 (loop period in tools output → loops.json)"""
import numpy as np, sys, json, subprocess, os
sys.path.insert(0,'tools')
from audio_fx import bp,env,hit,sat,noise,T,sub,crack,norm,load,SR
from scipy.signal import lfilter, fftconvolve, butter, sosfilt
from functools import lru_cache
RNG=np.random.default_rng(11)
hz=lambda m:440*2**((m-69)/12)
def shelf(x,f,g): l=bp(x,None,f,1); return l+(x-l)*g
@lru_cache(None)
def pluck(m,dur,mute,seed,bright=.5):
    """Karplus-Strong string with fractional tuning"""
    r=np.random.default_rng(seed*1000+m); n=int(dur*SR); N=SR/hz(m)-.5; k=int(N); f=N-k; ex=np.zeros(n); b=r.uniform(-1,1,k+2); b=np.convolve(b,np.ones(3)/3,'same')*(1-bright)+b*bright; pos=max(1,int(k*.13)); b=b-np.roll(b,pos); ex[:k+2]=b
    g=.9965 if not mute else .955; g=g**(hz(m)/110) if not mute else g; a=np.zeros(k+3); a[0]=1; a[k]=-g*(1-f)*.5; a[k+1]=-g*.5; a[k+2]=-g*f*.5
    y=lfilter([1],a,ex); return y*np.exp(-T(dur)[:n]*(9 if mute else .8))/ (np.abs(y).max()+1e-9)
CAB=None
def amp(x,gain=9,mid=1.):
    """preamp clip → tone stack → power amp → 4x12 cabinet"""
    x=bp(x,110,6500); x=np.tanh(x*gain+.15)-np.tanh(.15); x=bp(x,90,7000); x=np.tanh(x*2.2); x=bp(x,85,None,2); x=x-.12*bp(x,350,750,1)*(2-mid); x=x+.12*bp(x,1800,3000,1)+.5*bp(x,90,260,1); return bp(bp(x,None,2900,2),None,4300,3)
class Song:
    def __init__(s,bpm,bars,swing=0): s.bpm=bpm; s.st=60/bpm/4; s.bars=bars; s.swing=swing; s.n=int(round(bars*16*s.st*SR)); s.per=s.n/SR; s.tr={}
    def add(s,tr,x,step,g=1.,pan=0.,hum=.004):
        b=s.tr.setdefault(tr,np.zeros((2,s.n))); t=step*s.st+(s.swing*s.st if int(step)%2 else 0)+RNG.normal(0,hum)*(hum>0); i=int(t*SR)%s.n; idx=(i+np.arange(len(x)))%s.n; l=np.cos((pan+1)*np.pi/4)*1.414; r=np.sin((pan+1)*np.pi/4)*1.414; np.add.at(b[0],idx,x*g*l) if len(x)>s.n else b[0].__setitem__(idx,b[0][idx]+x*g*l); b[1][idx]+=x*g*r
def kick(f=52,click=.7): return norm(sat(np.concatenate([np.sin(2*np.pi*np.cumsum(f+190*np.exp(-T(.34)*38))/SR)*env(int(.34*SR),.001,.13)]),1.8)+np.pad(crack(.02,2500,.002),(0,int(.34*SR)-int(.02*SR)))*click*.5)
def snare(tone=185,d=.16): n=int(.36*SR); x=bp(noise(.36)[:n],900,9000)*env(n,.001,d*.55)*.8+np.sin(2*np.pi*np.cumsum(tone+80*np.exp(-T(.36)*60))/SR)*env(n,.001,.07)*.8+np.pad(crack(.03,3000,.004),(0,n-int(.03*SR)))*.5; return norm(np.tanh(x*2))
def hat(o=False): d=.35 if o else .06; n=int(d*SR); m=sum(np.sign(np.sin(2*np.pi*f*T(d)[:n])) for f in (3187,4021,5367,6343,7789,8821)); return norm(bp(m*.12+noise(d)[:n]*.6,7000)*env(n,.0008,.11 if o else .016))
def crash(): n=int(2.2*SR); return norm(bp(noise(2.2)[:n]*.8+sum(np.sin(2*np.pi*f*T(2.2)[:n]+f) for f in (2911,3733,4447,5531,6661,7919))*.14,2600)*env(n,.002,.55))
def tom(f): n=int(.5*SR); return norm(np.sin(2*np.pi*np.cumsum(f*(1+.6*np.exp(-T(.5)*26)))/SR)*env(n,.001,.16)+bp(noise(.5),300,2500)*env(n,.001,.02)*.3)
def saw(m,d,det=.0): t=T(d); f=hz(m)*(1+det); p=(f*t)%1; dt=f/SR; y=2*p-1; a=p<dt; b=p>1-dt; y[a]-=(lambda q:q+q-q*q-1)(p[a]/dt); y[b]-=(lambda q:q*q+q+q+1)((p[b]-1)/dt); return y
def bass(m,d,g=2.4,cut=900): x=saw(m,d)*.6+np.sign(np.sin(2*np.pi*hz(m)*T(d)))*.18+np.sin(2*np.pi*hz(m)*T(d))*.6; n=len(x); x=bp(x,None,cut)*np.minimum(1,T(d)/.004)*np.minimum(1,(d-T(d))/.02).clip(0,1)*np.exp(-T(d)*1.6); return norm(np.tanh(x*g))
def metal(i): return hit('Shooting gallery; hitting metal',[1.0,9.1,13.2,24.0][i%4],1.5,.35,thr=.4)
def drums(s,tr,kit,pat,b0,b1,fills=4):
    for b in range(b0,b1):
        last=(b+1)%fills==0
        for name,p in pat.items():
            for i,c in enumerate(p*(16//len(p)) if len(p)<16 else p):
                if c==' ' or c=='.': continue
                if last and i>=12 and name in('k','s'): continue
                g,pan,snd=kit[name]; v={'x':1.,'X':1.15,'o':.45}[c]; s.add(tr,snd[RNG.integers(len(snd))],b*16+i,g*v*RNG.uniform(.92,1.05),pan)
        if last:
            for i,q in enumerate([0,0,1,2] if b%8==3 else [0,1,2,2]): s.add(tr,kit['t'][2][q],b*16+12+i,.6,[-.4,0,.4][q])
            s.add(tr,kit['k'][2][0],b*16+12,.8)
def riff(s,tr,notes,b0,b1,gain=9,power=True,oct=0,dbl=True,mid=1.,g=.5,step=16,bright=.55):
    """notes: list of (step, midi, len, mute). Each side gets its own take, and the amp hears the whole performance."""
    L=len(range(b0,b1)); rep=step
    for side in ((-1,1) if dbl else (0,)):
        d=np.zeros(s.n+SR*3); seed=1 if side<0 else 2 if side>0 else 3
        for b in range(b0*16,b1*16,rep):
            for (st,m,ln,mu) in notes:
                if b+st>=b1*16: continue
                t=(b+st)*s.st+(s.swing*s.st if st%2 else 0)+np.random.default_rng(b*31+st*7+seed).normal(0,.004); i=max(0,int(t*SR)); du=ln*s.st*.98+.03; v=np.random.default_rng(b+st+seed).uniform(.85,1.05)
                for q,(iv,vv) in enumerate([(0,1),(7,.8),(12,.6)] if power else [(0,1)]):
                    x=pluck(m+oct+iv,round(du,3),mu,seed*10+q+(b//16)%2*3,bright)*vv*v; n=len(x); w=np.ones(n); k=int(.012*SR); w[-k:]=np.linspace(1,0,k); d[i:i+n]+=x*w
        y=amp(d*.5,gain,mid); y[:len(y)-s.n]+=0; w=y[:s.n].copy(); tail=y[s.n:]; w[:len(tail)]+=tail; s.add(tr,w,0,g,side*.8,0)
def seq(s,tr,fn,notes,b0,b1,g,pan=0,step=16,**k):
    for b in range(b0*16,b1*16,step):
        for (st,m,ln) in notes:
            if b+st<b1*16: s.add(tr,fn(m,round(ln*s.st*.95,4),**k),b+st,g,pan)
def pad(m,d): x=sum(saw(m+i,d,dt)*.25 for i in (0,) for dt in (-.006,-.002,.003,.007)); return bp(x,180,1500)*np.minimum(1,T(d)/.25)*np.minimum(1,(d-T(d))/.3).clip(0,1)
def arp(m,d): x=saw(m,d,.002)*.5+saw(m,d,-.003)*.5; n=len(x); c=bp(x,None,2600)*env(n,.002,.09); return norm(np.tanh(c*1.6))
def lead(m,d): t=T(d); vib=1+.006*np.sin(2*np.pi*5.6*t)*np.clip((t-.12)/.2,0,1); p=np.cumsum(hz(m)*vib)/SR; x=np.sign(np.sin(2*np.pi*p))*.4+(2*(p%1)-1)*.5; return bp(np.tanh(x*2),250,3600)*np.minimum(1,t/.006)*np.minimum(1,(d-t)/.03).clip(0,1)*np.exp(-t*.5)
def delay(x,t,fb=.35,wet=.25):
    y=x.copy(); n=int(t*SR); d=x
    for i in range(4): d=np.roll(d[::-1] if False else d,n,axis=1)*fb if i else np.roll(x,n,axis=1)*wet; y=y+d[:, :] if i%2 else y+d[::-1]
    return y
def room(x,d=.7,wet=.1):
    out=x.copy()
    for c in range(2): ir=bp(noise(d),250,5000)*env(int(d*SR),.003,d/5); ir/=np.sqrt((ir**2).sum()); w=fftconvolve(np.concatenate([x[c],np.zeros(len(ir))]),ir)[:x.shape[1]+len(ir)]; k=w[:x.shape[1]].copy(); tail=w[x.shape[1]:]; k[:len(tail)]+=tail; out[c]=out[c]+k*wet
    return out
def pump(x,s,steps=(0,4,8,12),depth=.45,rel=.16):
    e=np.ones(s.n); 
    for b in range(s.bars):
        for q in steps: i=int((b*16+q)*s.st*SR); n=min(int(rel*SR),s.n-i); e[i:i+n]=np.minimum(e[i:i+n],1-depth*np.exp(-np.arange(n)/SR/(rel*.4)))
    return x*e
KIT=lambda k,sn,tk:{'k':(1.,0,[k]),'s':(.85,.05,[sn]),'h':(.2,.35,[hat() for _ in range(3)]),'o':(.2,.35,[hat(True)]),'c':(.4,-.3,[crash()]),'m':(.24,-.5,[bp(metal(i),500) for i in range(4)]),'t':(1,0,tk)}
def dust():
    s=Song(148,32); E=28; k=KIT(kick(50),snare(),[tom(150),tom(110),tom(82)])
    A=[(0,E+12,2,0),(2,E+12,1,1),(3,E+12,1,1),(4,E+15,2,0),(6,E+12,1,1),(7,E+17,2,0),(9,E+12,1,1),(10,E+18,1,0),(11,E+17,1,0),(12,E+15,2,0),(14,E+12,2,1)]
    A2=A[:-3]+[(11,E+19,2,0),(13,E+17,1,0),(14,E+15,2,0)]
    B=[(0,E+12,6,0),(6,E+19,2,0),(8,E+20,6,0),(14,E+19,2,0),(16,E+17,6,0),(22,E+15,2,0),(24,E+17,4,0),(28,E+19,4,0)]
    b1={'k':'x..x..x.x..x..x.','s':'....x.......x..o','h':'x.x.x.x.x.x.x.x.','m':'..............x.'}; b2={'k':'x.....x.x.x.....','s':'....x.......x...','o':'x...x...x...x...','m':'......x.........'}
    for a,b in((0,8),(8,16)): drums(s,'d',k,b1,a,b)
    drums(s,'d',k,b2,16,24); drums(s,'d',k,b1,24,32)
    for b in(0,8,16,24): s.add('d',k['c'][2][0],b*16,.45,-.3)
    lo=lambda N:[(a,m-0,l) for a,m,l,_ in N]
    for a in range(0,16,2): seq(s,'b',bass,lo(A),a,a+1,.5); seq(s,'b',bass,lo(A2),a+1,a+2,.5)
    seq(s,'b',bass,lo(B),16,24,.52,step=32)
    for a in range(24,32,2): seq(s,'b',bass,lo(A),a,a+1,.5); seq(s,'b',bass,lo(A2),a+1,a+2,.5)
    for a in list(range(0,16,2))+list(range(24,32,2)): pass
    AA=A+[(q+16,m,l,u) for q,m,l,u in A2]; riff(s,'g',AA,0,16,step=32); riff(s,'g',B,16,24,step=32,gain=7); riff(s,'g',AA,24,32,step=32)
    mel=[(0,76,3),(3,74,1),(4,71,4),(8,74,2),(10,76,2),(12,79,4),(16,78,3),(19,76,1),(20,74,4),(24,71,6)]; seq(s,'l',lead,mel,16,24,.16,.2,step=32); seq(s,'l',lead,[(q,m-12,l) for q,m,l in mel],8,16,.13,-.2,step=32)
    return s
def neon():
    s=Song(130,32); R=30; k=KIT(kick(48,.5),snare(170,.22),[tom(180),tom(130),tom(92)])
    prog=[0,0,-4,-2,0,0,3,-2]; b1={'k':'x...x...x...x...','s':'....x.......x...','o':'..x...x...x...x.','h':'xxxxxxxxxxxxxxxx'}; b2={'k':'x.....x...x.....','s':'....x.......x...','h':'x.xxx.xxx.xxx.xx'}
    drums(s,'d',k,b1,0,16,8); drums(s,'d',k,b2,16,24,8); drums(s,'d',k,b1,24,32,8)
    for b in(0,8,16,24): s.add('d',k['c'][2][0],b*16,.4,-.3)
    for b in range(32):
        r=R+prog[b%8]; mn=[0,7,12,15,19,15,12,7] if prog[b%8] in(0,) else [0,7,12,16,19,16,12,7]
        for i in range(16):
            if i%4: s.add('b',bass(r+(12 if i%4==2 else 0),round(s.st*.8,4),2.2,700+500*np.sin(b/8*np.pi)),b*16+i,.46)
            else: s.add('b',bass(r,round(s.st*.8,4),2.2,1000),b*16+i,.4)
            if b%16>=4 or i%2==0: s.add('l',arp(r+24+mn[(i*3)%8],round(s.st*1.6,4)),b*16+i,.13,.5*np.sin(i*1.3+b))
        for iv in (12,19,24 if prog[b%8] else 27): s.add('p',pad(r+iv,round(s.st*16.5,4)),b*16,.15,(iv-19)/12)
    mel=[(0,66,6),(6,69,2),(8,73,6),(14,71,2),(16,69,4),(20,66,4),(24,64,6),(30,66,2),(32,66,6),(38,69,2),(40,73,4),(44,76,4),(48,78,8),(56,76,4),(60,73,4)]; seq(s,'l',lead,mel,8,16,.15,0,step=64); seq(s,'l',lead,mel,24,32,.15,0,step=64)
    riff(s,'g',[(0,R+12,12,0),(12,R+12,1,1),(14,R+12,1,1)],0,2,gain=6)
    for b in range(32): riff_n=R+12+prog[b%8]; NEON.append((b*16,riff_n,3,0)); NEON.extend([(b*16+q,riff_n,1,1) for q in (3,6,7,10,11,14)]); NEON.append((b*16+8,riff_n,2,0))
    s.tr.pop('g'); riff(s,'g',NEON,0,32,gain=7,step=512,g=.4); s.tr['b']=pump(s.tr['b'],s); s.tr['p']=pump(s.tr['p'],s,depth=.7,rel=.3); s.tr['l']=delay(s.tr['l'],s.st*3); return s
NEON=[]
def furnace():
    s=Song(156,32); D=26; k=KIT(kick(46,1.),snare(200,.2),[tom(140),tom(98),tom(70)])
    b1={'k':'x.xx..x.x.xx..x.','s':'........X.......','o':'x...x...x...x...','m':'...x.......x..x.'}; b2={'k':'xxxxxxxxxxxxxxxx','s':'....x.......x...','h':'x.x.x.x.x.x.x.x.'}; k['k']=(.9,0,k['k'][2])
    drums(s,'d',k,b1,0,16); drums(s,'d',k,b2,16,24); drums(s,'d',k,b1,24,32)
    for b in range(0,32,4): s.add('d',k['c'][2][0],b*16,.42,.3)
    m=lambda q,n,l=1,u=1:(q,D+12+n,l,u)
    A=[m(0,0),m(2,0),m(3,0),m(4,1,2,0),m(6,0),m(8,0),m(10,0),m(11,0),m(12,6,2,0),m(14,5,2,0),m(16,0),m(18,0),m(19,0),m(20,1,2,0),m(22,0),m(24,3,3,0),m(27,1,3,0),m(30,0,2,0)]
    B=[m(0,0,8,0),m(8,5,4,0),m(12,6,4,0),m(16,3,8,0),m(24,1,6,0),m(30,-2,2,0)]
    riff(s,'g',A,0,16,step=32,gain=13); riff(s,'g',B,16,24,step=32,gain=10); riff(s,'g',A,24,32,step=32,gain=13)
    lo=lambda N:[(a,q,l) for a,q,l,_ in N]; seq(s,'b',bass,lo(A),0,16,.55,step=32); seq(s,'b',bass,lo(B),16,24,.55,step=32); seq(s,'b',bass,lo(A),24,32,.55,step=32)
    seq(s,'l',lead,[(0,62,8),(8,67,4),(12,68,4),(16,65,8),(24,63,6),(30,60,2)],16,24,.15,step=32); 
    for b in range(0,32,2): s.add('l',bp(np.tanh(3*np.sin(2*np.pi*np.cumsum(np.interp(T(s.st*28),[0,s.st*14,s.st*28],[420,620,420]))/SR)),300,1800)*np.sin(np.pi*T(s.st*28)/(s.st*28)),b*16,.035 if 8<=b<16 else 0,.6)
    return s
def garage():
    s=Song(86,16,.28); A=33; k=KIT(kick(54,.25),snare(210,.1),[tom(150),tom(115),tom(85)]); k['s']=(.3,.1,k['s'][2]); k['k']=(.7,0,k['k'][2]); k['h']=(.12,.35,k['h'][2]); k['m']=(.16,-.5,k['m'][2])
    drums(s,'d',k,{'k':'x.....x...x.....','s':'....x.......x...','h':'x.xxx.xxx.xxx.xx','m':'..........o....x'},0,16,99)
    prog=[0,0,5,0,0,0,7,5]*2
    for b in range(16):
        r=A+prog[b]; walk=[(0,0,3),(3,0,1),(6,7,2),(8,10,2),(11,12,1),(12,10,2),(14,7,2)] if b%2==0 else [(0,0,4),(6,3,2),(8,4 if prog[b] else 3,2),(10,7,3),(14,-2,2)]
        for q,n,l in walk: x=pluck(r+n,round(l*s.st+.1,3),False,4,.12); s.add('b',bp(np.tanh(x*1.5),50,900)*np.minimum(1,(T(9)[:len(x)][::-1])/.05),b*16+q,.62)
        ch=[12,15,19,22] if not prog[b] else [12,16,19,22]
        for q in ((4,12) if b%2 else (4,7,12)):
            for i,c in enumerate(ch): s.add('g',bp(np.tanh(pluck(r+12+c-(12 if prog[b] else 0),1.1,False,5+i,.35)*1.8),160,3400),b*16+q+i*.09,.12,-.35)
        lick=[(0,69,2),(2,72,1),(3,74,3),(6,75,1),(7,74,1),(8,72,2),(10,69,4)] if b%4==1 else [(4,67,2),(6,69,2),(10,64,4)] if b%4==3 else []
        for q,n,l in lick: x=pluck(n,round(l*s.st+.5,3),False,9,.4); s.add('l',bp(np.tanh(x*3),200,3800),b*16+q,.2,.35)
    t=T(s.per)[:s.n]; s.tr['g']*=(.72+.28*np.sin(2*np.pi*4.3*t)); s.tr['l']=delay(s.tr['l'],s.st*3,.4,.3); return s
def glue(x,drive=1.3): p=np.abs(x).max(); return np.tanh(x/p*drive*1.4)/np.tanh(drive*1.4)
def out(name,x,s,lvl):
    r=np.sqrt((x**2).mean()); x=x/r*10**(lvl/20); x=np.where(np.abs(x)>.7,np.sign(x)*(.7+.27*np.tanh((np.abs(x)-.7)/.27)),x); p=int(.06*SR); y=np.concatenate([x[:,-p:],x,x[:,:p]],1).T.astype(np.float32)
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','libmp3lame','-b:a','112k',f'public/audio/m_{name}.mp3'],input=y.tobytes(),check=True)
    f=np.fft.rfftfreq(1<<15,1/SR); P=sum(np.abs(np.fft.rfft(x[0,i:i+(1<<15)]*np.hanning(1<<15)))**2 for i in range(0,s.n-(1<<15),1<<15)); b=[P[(f>=a)&(f<c)].sum() for a,c in [(20,120),(120,500),(500,2000),(2000,6000),(6000,16000)]]; b=10*np.log10(np.array(b)/sum(b)); print(f"m_{name:12} {s.per:6.2f}s pk {np.abs(x).max():.2f} rms {20*np.log10(np.sqrt((x**2).mean())):.1f} bands",' '.join(f'{v:6.1f}' for v in b),flush=True); return s.per
def go(n):
    s=globals()[n](); t=s.tr; z=np.zeros((2,s.n)); g=lambda k:t.get(k,z)
    if n=='garage': return {f'm_{n}':out(n,glue(room(g('d')+g('g')+g('l'),1.2,.12)+g('b'),1.0),s,-17)}
    base=glue(room(g('d'),.5,.07)+g('b')*.9+g('p')*.8,1.3); hot=glue(room(g('g')*(.8 if n=='neon' else 1)+g('l')*1.0,.8,.08),1.0)
    return {f'm_{n}':out(n,base,s,-15),f'm_{n}_hot':out(n+'_hot',hot,s,-17.5)}
if __name__=='__main__':
    if sys.argv[1]=='all':
        P=[subprocess.Popen([sys.executable,'tools/music.py',n]) for n in('dust','neon','furnace','garage')]; sys.exit(max(p.wait() for p in P))
    d=go(sys.argv[1]); json.dump(d,open(f'shots/loop_{sys.argv[1]}.json','w'))
