import json,re,subprocess,wave,numpy as np,sys,os,glob
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageDraw,ImageFont
import zipfile,io
SLUG,MODE=sys.argv[1:3]; LONG=MODE=='long'; MB=False; VD=f'../vid/{SLUG}/'; NAME=SLUG; W,H=(1920,1080) if LONG else (1080,1440)
REC=f'../mc/runs/{SLUG}/rec/'; PRE='' if LONG else 'm_' if MB else 's_'; O=VD+MODE; os.makedirs(O,exist_ok=True); TEMPO=1.12; sr=48000
C1,C2=(150,60,210),(75,230,90); TX=VD+'tx/'; exec(open(VD+'plan.py').read()); PLAN=PLAN_LONG if LONG else PLAN_SHORT; HC='&H%02X%02X%02X&'%C2[::-1]
WJ=json.load(open(VD+'w.json')); SRC={}
for k in ([q for q in WJ if q[0]=='L'] if LONG else ['S']):
    raw=subprocess.run(['ffmpeg','-v','error','-i',VD+k+'.wav','-ac','1','-ar',str(sr),'-af',f'atempo={TEMPO}','-f','f32le','-'],capture_output=True).stdout
    x=np.frombuffer(raw,'<f4').copy(); env=np.sqrt(np.convolve(x*x,np.ones(960)/960,'same')); th=env.max()*.03
    ws=[[a,b/TEMPO,c/TEMPO] for a,b,c in WJ[k]]
    S=[];cur=[]
    for w in ws:
        cur.append(w)
        if re.search(r'[.!?]$',w[0]): S.append(cur);cur=[]
    sent=[]
    for i,s in enumerate(S):
        a=(S[i-1][-1][2]+s[0][1])/2 if i else 0; b=(s[-1][2]+S[i+1][0][1])/2 if i+1<len(S) else len(x)/sr
        ia,ib=int(a*sr),int(b*sr); act=np.where(env[ia:ib]>th)[0]; a2=max(a,a+act[0]/sr-.05); b2=min(b,a+act[-1]/sr+.08)
        # compress internal pauses
        q=env[int(a2*sr):int(b2*sr)]<th; parts=[];st=None;cuts=[]
        for n in range(0,len(q),240):
            if q[n] and st is None: st=n
            if not q[n] and st is not None:
                if n-st>.22*sr: cuts.append((a2+st/sr+.07,a2+n/sr-.07))
                st=None
        p=a2;chunks=[]
        for c,d in cuts: chunks.append(x[int(p*sr):int(c*sr)]);p=d
        chunks.append(x[int(p*sr):int(b2*sr)])
        f=200
        for c in chunks: c[:f]*=np.linspace(0,1,f);c[-f:]*=np.linspace(1,0,f)
        mp=lambda t:max(0,t-a2-sum(max(0,min(t,d)-c) for c,d in cuts if t>c))
        sent.append((np.concatenate(chunks),[[w[0],mp(w[1]),mp(w[2])] for w in s]))
    SRC[k]=sent
# timeline
t=0.0; caps=[]; vo=[]; shots=[]; cards=[]
for u in PLAN:
    t0=t+u.get('pre',0); t=t0
    for k,i in u.get('say',[]):
        a,ws=SRC[k][i]; vo.append((t,a)); caps.append([[w[0],w[1]+t,w[2]+t] for w in ws]); t+=len(a)/sr+.10
    t=t-.10+u.get('gap',.22) if u.get('say') else t+u['dur']
    U0=t0-u.get('pre',0); D=t-U0; tot=sum(s[2] for s in u['shots']); p=U0
    for s in u['shots']: d=D*s[2]/tot; shots.append([s[0],s[1],p,p+d,s[3] if len(s)>3 else 1]); p+=d
    for c in u.get('cards',[]): cards.append((c[0],c[1],U0+D*c[2]+.1,U0+D*c[3]-.05))
T=t; fr=lambda q:round(q*30)
print('T',round(T,2),'shots',len(shots))
CF=lambda c:30
# ---------- video shots
def EXTRA(T):
    h='{\\c'+HC+'}'
    if LONG: return [(T-OUTRO,T-.1,960,90,"modrinth.com/mod/"+SLUG,"\\fs"+str(min(84,int(2900/(17+len(SLUG))*1)))),(T-OUTRO+.3,T-2.7,960,195,REQ,"\\fs64\\c"+HC),(T-2.6,T-.1,960,205,"ABONE OL!","\\fs100\\c"+HC)]
    return [(T-4.25,T-.05,540,190,"Modrinth'te ara:\\N"+h+SEARCH,"\\fs76"),(T-1.9,T-.05,540,325,"ABONE OL!","\\fs110\\c"+HC)]
REQ=globals().get('REQ','Fabric + Fabric API'); OUTRO=globals().get('OUTRO',12)
def dur(c): return float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',c],capture_output=True,text=True).stdout)
def mk(a):
    n,(c,i,s,e,sp)=a; nf=fr(e)-fr(s)
    if c=='off':
        subprocess.run(['ffmpeg','-y','-v','error','-f','lavfi','-i',f'color=black:s={W}x{H}:r=30','-vf',f"drawbox=x=0:y={H//2-60}:w={W}:h=120:color=white:t=fill:enable='lt(n,1)',drawbox=x=0:y={H//2-5}:w={W}:h=10:color=white:t=fill:enable='between(n,1,2)',drawbox=x={W//2-90}:y={H//2-4}:w=180:h=8:color=white:t=fill:enable='between(n,3,4)',format=yuv420p",'-frames:v',str(nf),'-c:v','libx264','-preset','veryfast','-crf','14',f'{O}/v{n:03d}.mp4'],check=True); return
    f=REC+PRE+c.split(':')[0]+'.mp4'; L=dur(f)
    need=nf/30*sp
    if i+need>L-.03: print('SHORT',c,'need',round(i+need,2),'has',round(L,2)); i=max(0,L-need-.04)
    vf=f"setpts=(PTS-STARTPTS)/{sp},fps=30"
    if CF(c)>30:
        B='tmix=frames=16,framestep=8'; Q='framestep=8'; bs='setpts=PTS-STARTPTS,'
        lab=lambda t:f"drawtext=fontfile=/usr/share/fonts/opentype/inter/InterDisplay-Black.otf:text='{t}':fontsize=60:fontcolor=white:borderw=7:bordercolor=black:x=(w-tw)/2:y=26"
        if 0: vf=bs+f"split[a][b];[a]{Q},crop=iw:ih/2:0:ih*0.22,{lab('KAPALI')}[x];[b]{B},crop=iw:ih/2:0:ih*0.22,{lab('AÇIK')}[y];[x][y]vstack,drawbox=x=0:y=ih/2-5:w=iw:h=10:color=white:t=fill"
        else: vf=bs+(B if ':b' in c else Q)
    if ':blur' in c: vf+=f",scale={W//8}:{H//8},boxblur=3,scale={W}:{H},eq=brightness=-0.12"
    vf+=f",scale={W}:{H},format=yuv420p,tpad=stop_mode=clone:stop=40"
    subprocess.run(['ffmpeg','-y','-v','error','-ss',str(i),'-i',f,'-vf',vf,'-frames:v',str(nf),'-an','-c:v','libx264','-preset','veryfast','-crf','14','-threads','1',f'{O}/v{n:03d}.mp4'],check=True)
    shots[n][1]=i
with ThreadPoolExecutor(3) as ex: list(ex.map(mk,enumerate(shots)))
open(f'{O}/l.txt','w').write(''.join(f"file 'v{n:03d}.mp4'\n" for n in range(len(shots))))
# ---------- cards
FB='/usr/share/fonts/opentype/inter/InterDisplay-Black.otf'
k=1 if LONG else 1.05
def card(icon,text,fn):
    f=ImageFont.truetype(FB,int(54*k)); w=int(f.getlength(text)); ic=int(112*k) if icon else -int(10*k); hh=int(148*k); ww=ic+w+int(84*k)
    im=Image.new('RGBA',(ww,hh),(0,0,0,0)); d=ImageDraw.Draw(im); d.rectangle((0,0,ww-1,hh-1),fill=(20,8,34,232)); d.rectangle((0,0,ww-1,hh-1),outline=C1+(255,),width=6); d.rectangle((0,0,13,hh),fill=C2+(255,))
    
    if icon: i=Image.open(f'{TX}{icon}.png').convert('RGBA'); i=i.crop((0,0,i.width,i.width)).resize((ic,ic),0); im.alpha_composite(i,(30,(hh-ic)//2))
    d.text((ic+int(50*k),hh//2),text,font=f,fill='white',anchor='lm'); im.save(fn)
def recipe(title,rows,res,fn):
    s=132; im=Image.new('RGBA',(s*3+90+s+130,s*3+150),(0,0,0,0)); d=ImageDraw.Draw(im); d.rectangle((0,0,im.width-1,im.height-1),fill=(198,198,198,255),outline=(30,14,46,255),width=10)
    d.text((40,28),title,font=ImageFont.truetype(FB,58),fill=(50,24,74))
    def cell(x,y,n):
        d.rectangle((x,y,x+s-8,y+s-8),fill=(139,139,139),outline=(70,70,70),width=5)
        if n: i=Image.open(f'{TX}{n}.png').convert('RGBA'); i=i.crop((0,0,i.width,i.width)).resize((s-32,)*2,0); im.alpha_composite(i,(x+12,y+12))
    for j,r in enumerate(rows):
        for i,n in enumerate(r): cell(35+i*s,118+j*s,n)
    x=35+3*s+22; y=118+s+s//2-6; d.rectangle((x,y-9,x+38,y+9),fill=(90,90,90)); d.polygon([(x+38,y-30),(x+72,y),(x+38,y+30)],fill=(90,90,90)); cell(x+90,118+s,res); im.save(fn)
for q,r in enumerate(globals().get('RECIPES',[])): recipe(*r,f'{O}/r{q}.png')
def tag(fn):
    a,b,c=('Modum:  ' if MB else 'Modu indir:  '),'Modrinth',' > '+SEARCH; z=34 if LONG else 38; M=490 if LONG else 940; z=min(z,int(z*M/ImageFont.truetype(FB,z).getlength(a+b+c))); f=ImageFont.truetype(FB,z); w=[int(f.getlength(q)) for q in (a,b,c)]; hh=int(z*1.75); im=Image.new('RGBA',(sum(w)+52,hh),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((0,0,im.width-1,hh-1),16,fill=(20,8,34,225),outline=C2+(255,),width=4); x=26
    for q,l,col in zip((a,b,c),w,('white',C2,'white')): d.text((x,hh//2),q,font=f,fill=col,anchor='lm'); x+=l
    im.save(fn)
tag(O+'/tag.png'); cards.append(('tag','',0,T-(14 if LONG else .6 if MB else 4.4)))
inp=[];fc=[];last='0:v'
for n,(ic,tx,s,e) in enumerate(cards):
    if re.fullmatch(r'r\d',ic):
        fn=f'{O}/{ic}.png'; X=f"{'W*0.5' if len(RECIPES)==1 or not LONG else 'W*0.27' if ic=='r0' else 'W*0.73'}-w/2"; Y=f"H*0.35-h/2+max(0,(0.18-(t-{s:.2f}))*900)"
    elif ic=='tag': fn=O+'/tag.png'; X='40' if LONG else '(W-w)/2'; Y='H-h-30' if LONG else '1178'
    else:
        fn=f'{O}/c{n}.png'; card(ic,tx,fn); X=(f"60-max(0,(0.2-(t-{s:.2f}))*4000)" if LONG else f"(W-w)/2-max(0,(0.2-(t-{s:.2f}))*5000)"); Y=str(globals().get('CARDY',64)) if LONG else '120'
    inp+=['-i',fn]; fc.append(f"[{last}][{n+1}:v]overlay=x='{X}':y='{Y}':enable='between(t,{s:.2f},{e:.2f})'[o{n}]"); last=f'o{n}'
# ---------- captions
ts=lambda q:f"{int(q//3600)}:{int(q%3600//60):02d}:{q%60:05.2f}"
FS=78 if LONG else 84; MV=300 if LONG else 300
ass=f"[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\nWrapStyle: 0\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: C,Inter Display Black,{FS},&H00FFFFFF,&H0,&H00200814,&H0,0,0,0,0,100,100,0,0,1,7,3,2,60,60,{MV},1\nStyle: B,Inter Display Black,{110 if LONG else 92},&H00FFFFFF,&H0,&H00200814,&H0,0,0,0,0,100,100,0,0,1,9,4,5,40,40,40,1\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n"
G=[]
for c in caps:
    g=[];mx=5 if LONG else 4
    for w in c:
        if g and (len(g)>=mx or len(' '.join(z[0] for z in g)+w[0])>(32 if LONG else 21) or g[-1][0][-1] in ',.!?'): G.append(g);g=[]
        g.append(w)
    G.append(g)
for i,g in enumerate(G):
    end=min(G[i+1][0][1],g[-1][2]+.35) if i+1<len(G) else g[-1][2]+.35
    for j,w in enumerate(g):
        s=w[1] if j else g[0][1]; e=g[j+1][1] if j+1<len(g) else end
        if e<=s: continue
        tx=' '.join(('{\\c'+HC+'}'+z[0]+'{\\c&HFFFFFF&}') if m==j else z[0] for m,z in enumerate(g))
        ass+=f"Dialogue: 0,{ts(s)},{ts(e)},C,,0,0,0,,{tx}\n"
for u in EXTRA(T): ass+=f"Dialogue: 1,{ts(u[0])},{ts(u[1])},B,,0,0,0,,{{\\pos({u[2]},{u[3]})\\fad(120,80){u[5]}}}{u[4]}\n"
open(O+'/s.ass','w').write(ass)
# ---------- audio
N=int(T*sr); v=np.zeros(N+sr); m=np.zeros(N+sr); fx=np.zeros(N+sr)
def add(b,at,x,g):
    o=int(at*sr)
    if 0<=o<len(b): x=x[:len(b)-o]; b[o:o+len(x)]+=x*g
for at,a in vo: add(v,at,a,1)
AS='/root/.gradle/caches/fabric-loom/assets/'; IX=json.load(open(AS+'indexes/1.21.11-29.json'))['objects']; cache={}
JZ=zipfile.ZipFile(f'../prof/jars/{SLUG}/mod.jar'); JN=set(JZ.namelist())
def ogg(p):
    j='assets/'+p.replace(':','/',1)
    if p not in cache and j in JN: cache[p]=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i','-','-ac','1','-ar',str(sr),'-f','f32le','-'],input=JZ.read(j),capture_output=True).stdout,'<f4')
    if p not in cache:
        h=IX.get(p.replace(':','/',1),{}).get('hash')
        cache[p]=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f'{AS}objects/{h[:2]}/{h}','-ac','1','-ar',str(sr),'-f','f32le','-'],capture_output=True).stdout,'<f4') if h else np.zeros(1)
    return cache[p]
for c,i,s,e,sp in shots:
    if ':blur' in c or c=='off': continue
    for l in open(REC+PRE+c.split(':')[0]+'.snd'):
        f,p,g,pi,src,lo=l.split(); at=s+(int(f)/CF(c)-i)/sp
        if at<s-.02 or at>=e or src=='MUSIC' or lo=='true' or float(g)<=0: continue
        x=ogg(p); y=np.interp(np.arange(0,len(x),float(pi)),np.arange(len(x)),x); lim=int((e-at+.25)*sr)
        if len(y)>lim: y=y[:lim]*np.minimum(1,np.arange(lim,0,-1)/(.25*sr))
        add(fx,at,y,(max(float(g),.6) if 'explode' in p else float(g))*(.35 if 'crossbow' in p else 1))
fx=np.tanh(fx*1.1)*.9
rng=np.random.default_rng(1)
def tone(f,d,kind='sq',dec=6):
    q=np.arange(int(d*sr))/sr;ph=f*q; y=np.where(ph%1<.25,1,-1)*.5 if kind=='sq' else 2*np.abs(2*(ph%1)-1)-1
    return y*np.exp(-dec*q)*np.minimum(1,q*300)
bt=60/124; ch=[[57,60,64],[53,57,60],[48,52,55],[55,59,62]]; mf=lambda n:440*2**((n-69)/12)
mel=[76,0,79,0,81,79,76,0,74,0,76,72,0,71,72,0]
q=np.arange(int(.18*sr))/sr;kick=np.sin(2*np.pi*(45*q+18*(1-np.exp(-30*q))))*np.exp(-18*q)
hat=np.diff(rng.normal(size=int(.04*sr)),prepend=0)*np.exp(-np.arange(int(.04*sr))/sr*120); sn=rng.normal(size=int(.12*sr))*np.exp(-np.arange(int(.12*sr))/sr*35)
n=0
while n*bt/2<T:
    at=n*bt/2;c=ch[(n//8)%4]; add(m,at,tone(mf(c[n%3]+12),.2,dec=14),.16)
    if n%2==0:add(m,at,tone(mf(c[0]-12),.35,'tri',5),.5)
    if (n//32)%3==1 and mel[n%16]:add(m,at,tone(mf(mel[n%16]),.3,dec=8),.13)
    if (n//64)%3!=2:
        if n%4==0:add(m,at,kick,.8)
        if n%4==2:add(m,at,sn,.16)
    add(m,at,hat,.05);n+=1
env=np.convolve(np.abs(v),np.ones(4800)/4800,'same');duck=1/(1+9*np.minimum(env*4,1))
v*=.75/np.abs(v).max(); 
mix=v+m*.11*(.45+.55*duck)+fx*.42*(.38+.62*duck)
mix=mix[:N]*np.maximum(np.minimum(1,(T-np.arange(N)/sr)/.6),0); mix/=max(1,np.abs(mix).max())
w=wave.open(O+'/mix.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(sr);w.writeframes((mix*32000).astype('<i2').tobytes());w.close()
fc.append(f"[{last}]ass={O}/s.ass[v]")
open(O+'/fc.txt','w').write(';'.join(fc))
OUT=VD+SLUG+('-uzun' if LONG else '-shorts')+'.mp4'
subprocess.run(['ffmpeg','-y','-v','error','-f','concat','-i',O+'/l.txt',*inp,'-i',O+'/mix.wav','-filter_complex_script',O+'/fc.txt','-map','[v]','-map',f'{len(cards)+1}:a','-af','loudnorm=I=-14:TP=-1.5','-ar','48000','-ac','2','-c:v','libx264','-preset','veryfast','-crf',('21' if LONG else '18'),'-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart','-shortest',OUT],check=True)
print('OK',OUT,os.path.getsize(OUT)//1000000,'MB')
