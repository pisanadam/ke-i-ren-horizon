import sys,random
SLUG,W,H=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); only=sys.argv[4].split(',') if len(sys.argv)>4 and sys.argv[4]!='-' else None; pre=sys.argv[5] if len(sys.argv)>5 else ''
V=H>W; gx=(W//4-195)//2; gy=(H//4-136)//2
def slot(c,r): return f"{gx+17+18*c} {gy+26+18*r}"
F=dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZÇĞÖŞÜİ23",'''01110 10001 10001 11111 10001 10001 10001|11110 10001 10001 11110 10001 10001 11110|01111 10000 10000 10000 10000 10000 01111|11110 10001 10001 10001 10001 10001 11110|11111 10000 10000 11110 10000 10000 11111|11111 10000 10000 11110 10000 10000 10000|01111 10000 10000 10011 10001 10001 01111|10001 10001 10001 11111 10001 10001 10001|111 010 010 010 010 010 111|00111 00010 00010 00010 00010 10010 01100|10001 10010 10100 11000 10100 10010 10001|10000 10000 10000 10000 10000 10000 11111|10001 11011 10101 10101 10001 10001 10001|10001 11001 10101 10101 10011 10001 10001|01110 10001 10001 10001 10001 10001 01110|11110 10001 10001 11110 10000 10000 10000|01110 10001 10001 10001 10101 10010 01101|11110 10001 10001 11110 10100 10010 10001|01111 10000 10000 01110 00001 00001 11110|11111 00100 00100 00100 00100 00100 00100|10001 10001 10001 10001 10001 10001 01110|10001 10001 10001 10001 10001 01010 00100|10001 10001 10001 10101 10101 11011 10001|10001 10001 01010 00100 01010 10001 10001|10001 10001 01010 00100 00100 00100 00100|11111 00001 00010 00100 01000 10000 11111|01111 10000 10000 10000 10000 01111 00100|01110 01111 10000 10011 10001 10001 01111|01010 01110 10001 10001 10001 10001 01110|01111 10000 10000 01110 00001 00001 11110 00100|01010 10001 10001 10001 10001 10001 01110|111 010 010 010 010 010 111|01110 10001 00001 00110 01000 10000 11111|11110 00001 00001 01110 00001 00001 11110'''.split('|')))
def sign(lines): # [(word,block)], up to 3 lines
    o=["fill 530 80 929 573 126 929 air","fill 574 80 929 616 126 929 air"]
    top=98+10*(len(lines)-1)
    for n,(word,blk) in enumerate(lines):
        t=top-10*n; w=sum((len(F[c].split()[0]) if c!=' ' else 2)+1 for c in word)-1; x=573-w//2
        for c in word:
            if c==' ': x+=3; continue
            rows=F[c].split()
            for j,r in enumerate(rows):
                i=0
                while i<len(r):
                    if r[i]=='1':
                        e=i
                        while e+1<len(r) and r[e+1]=='1': e+=1
                        o.append(f"fill {x+i} {t-j} 929 {x+e} {t-j} 929 {blk}"); i=e
                    i+=1
            if c=='İ': o.append(f"setblock {x+1} {t+2} 929 {blk}")
            x+=len(rows[0])+1
    return o
SV,CR="gamemode survival @s","gamemode creative @s"
BASE=["gamerule fall_damage false","tp @e[type=!player] 573 -100 950","kill @e[type=!player]","effect clear @s","fill 547 71 932 599 82 976 air","fill 547 83 932 599 94 976 air","fill 547 70 931 599 70 976 grass_block","time set 2500","weather clear","difficulty normal"]
CL=[f"item replace entity @s armor.{s} with air" for s in ("head","chest","legs","feet")]+["item replace entity @s weapon.offhand with air"]
def armor(m): return [f"item replace entity @s armor.{s} with {m}_{n}" for s,n in (("head","helmet"),("chest","chestplate"),("legs","leggings"),("feet","boots"))]
def hold(n,extra=()): return ["clear @s",f"item replace entity @s hotbar.0 with {n}"]+[f"item replace entity @s hotbar.{i+1} with {e}" for i,e in enumerate(extra)]
def mob(x,z,y=71,t="husk",ai=1,yaw=-90,nbt=''): return f'summon {t} {x} {y} {z} {{PersistenceRequired:1b,NoAI:{0 if ai else 1}b,Rotation:[{yaw}f,0f]{","+nbt if nbt else ""}}}'
random.seed(7)
def crowd(n,x0,x1,z0,z1,**k): return [mob(round(random.uniform(x0,x1),1),round(random.uniform(z0,z1),1),**k) for _ in range(n)]
def tp(x,y,z,yaw,p=0): return f"tp @s {x} {y} {z} {yaw} {p}"
def every(a,b,n,s): return ';'.join(f"{t} {s}" for t in range(a,b,n))
def taps(a,b,n,k='attack',d=2): return ';'.join(f"{t} key {k} 1;{t+d} key {k} 0" for t in range(a,b,n))
S=[]
def sc(n,l,setup,ev,wait=14): S.append((n,l,setup,ev,wait))
INTRO="0 hud 0;0 look 180 0;0 cam 573 93 960 573 100 930 0;2 cam 573 98 982 573 100 930 55"
ORBIT="0 hud 0;0 look 0 0;0 camrel 1.4 1.7 2.8 0 1.2 0 0;1 camrel -1.4 1.6 2.6 0 1.2 0 60"
def out(lines,first=True):
    print(f"P sz 12\n0 size {W} {H}")
    print("P sign 60"); [print("2 cmd "+c) for c in [tp(573.5,71,950.5,180),"forceload add 540 925 605 985","advancement grant @s everything"]]; [print("50 cmd "+c) for c in sign(lines)]
    for g in ("show_advancement_messages false","advance_time false","advance_weather false","spawn_mobs false","send_command_feedback false","log_admin_commands false"): print("0 cmd gamerule "+g)
    for n,l,setup,ev,w in S:
        if only and n not in only: continue
        d=30 if first else 4; first=0
        print(f"P p_{n} {w+d}\n0 respawn\n1 release\n1 hud 1\n0 camoff\n0 inv 0\n0 slot 0\n0 fov 70\n0 aimh .6\n2 cmd gamemode creative @s")
        setup=[c for c in setup if c=='clear @s']+[c for c in setup if c!='clear @s']
        for c in setup:
            if c.startswith('tp @s'): print("2 cmd "+c)
        for c in setup: print(f"{d} "+(c[1:] if c[0]=='!' else "cmd "+c))
        print(f"S {pre}{n} {l}\n0 clearui"); [print(e) for e in ev.split(';') if e]
    print("P end 2\n0 release\n0 camoff")
