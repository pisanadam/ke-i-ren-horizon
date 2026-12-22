# align.py viddir : text.txt ("## KEY" blocks, [spoken=display]) + KEY.wav -> w.json
import sys,json,re,wave,subprocess,difflib,os
sys.path.insert(0,os.path.dirname(__file__)); import vosk; vosk.SetLogLevel(-1)
V=sys.argv[1]; M=vosk.Model('/tmp/kit/vosk/vosk-model-small-tr-0.3')
low=lambda s:re.sub(r"[^a-zçğıöşü0-9]","",s.replace('I','ı').replace('İ','i').lower().replace('â','a').replace('î','i'))
T={};k=None
for l in open(V+'/text.txt'):
    if l.startswith('## '): k=l[3:].strip();T[k]=''
    else: T[k]+=' '+l.strip()
out={}
for k,t in T.items():
    toks=[] # (spoken, display or None)
    for m in re.finditer(r"\[([^=\]]+)=([^\]]+)\](\S*)|(\S+)",t):
        if m[1]:
            sp=m[1].split(); ds=(m[2]+m[3]).split()
            toks.append((sp,ds))
        else: toks.append(([m[4]],[m[4]]))
    flat=[(low(s),i) for i,(sp,_) in enumerate(toks) for s in sp]
    pcm=subprocess.run(['ffmpeg','-v','error','-i',f'{V}/{k}.wav','-ac','1','-ar','16000','-f','s16le','-'],capture_output=True).stdout; dur=len(pcm)/32000
    r=vosk.KaldiRecognizer(M,16000); r.SetWords(True); W=[]
    for i in range(0,len(pcm),8000):
        if r.AcceptWaveform(pcm[i:i+8000]): W+=json.loads(r.Result()).get('result',[])
    W+=json.loads(r.FinalResult()).get('result',[]); W=[(low(w['word']),w['start'],w['end']) for w in W]
    A=[a for a,_ in flat];B=[w[0] for w in W]; tm=[None]*len(A)
    for op,a0,a1,b0,b1 in difflib.SequenceMatcher(None,A,B,False).get_opcodes():
        if op=='equal':
            for j in range(a1-a0): tm[a0+j]=W[b0+j][1:]
        elif a1>a0:
            s=W[b0][1] if b1>b0 else (W[b0-1][2] if b0 else 0); e=W[b1-1][2] if b1>b0 else (W[b0][1] if b0<len(W) else dur); L=[len(x)+1 for x in A[a0:a1]];p=0
            for j,x in enumerate(L): tm[a0+j]=(s+(e-s)*p/sum(L),s+(e-s)*(p+x)/sum(L)); p+=x
            if '-v' in sys.argv: print(k,' '.join(A[a0:a1]),'<>',' '.join(B[b0:b1]))
    res=[]
    for i,(sp,ds) in enumerate(toks):
        t_=[tm[j] for j,(x,q) in enumerate(flat) if q==i]; s,e=t_[0][0],t_[-1][1]
        for n,d in enumerate(ds): res.append([d,s+(e-s)*n/len(ds),s+(e-s)*(n+1)/len(ds)])
    out[k]=res; print(k,round(dur,1),'s words',len(res),'sent',sum(bool(re.search(r'[.!?]$',w[0])) for w in res), 'match',round(sum(o[2]-o[1] for o in difflib.SequenceMatcher(None,A,B,False).get_opcodes() if o[0]=='equal')/len(A),2))
json.dump(out,open(V+'/w.json','w'),ensure_ascii=False)
