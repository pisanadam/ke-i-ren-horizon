from common import *
T='basic-gun-mod:'
RES="effect give @s resistance 90 4 true"
FL=["fill 547 60 932 599 66 976 stone","fill 547 67 932 599 69 976 dirt"]
def g(n,l,item,mobs,ev,x=582.5,m=SV,extra=(),w=22): sc(n,l,BASE+[m,RES]+CL+hold(T+item)+[tp(x,71,950.5,90)]+list(extra)+mobs,"0 look 90 0;"+ev,w)
R=lambda n:crowd(n,566,574,945,956)
sc("intro",120,BASE+[CR]+CL+hold(T+"ak_47")+[tp(573.5,71,948.5,180)],INTRO)
sc("poz",70,BASE+[CR]+CL+hold(T+"ak_47")+[tp(573.5,71,950.5,0)],ORBIT)
sc("menu",150,BASE+[CR]+hold(T+"ak_47")+[tp(573,71,950,90)],f"0 inv 1 basic-gun-mod;0 mouse {slot(0,0)} 0;12 mouse {slot(5,0)} 12;34 mouse {slot(8,1)} 14;58 mouse {slot(1,2)} 16;84 mouse {slot(7,2)} 14;106 mouse {slot(2,3)} 16;128 mouse {slot(6,4)} 14;149 inv 0")
q="/gun_recipe"
sc("tarif",130,BASE+[CR]+hold(T+"ak_47")+[tp(573,71,950,90)],"0 look 90 0;"+';'.join(f"{4+i*2} chat {q[:i+1]}" for i in range(len(q)))+";34 ccmd gun_recipe;"+every(52,128,8,"scroll -1")+";129 closeui")
g("tabanca",90,"glock_18",R(4),"4 track any;"+taps(14,88,7))
g("deagle",80,"desert_eagle",R(4),"4 track any;"+taps(14,78,10))
g("ak",100,"ak_47",R(9),"4 track any;12 key attack 1;92 key attack 0")
g("ak3",80,"ak_47",R(10),"0 camrel 2.6 1.7 1.8 -6 1 -1 0;4 track any;1 camrel 2.4 1.8 -2 -6 1 1 76;8 key attack 1;74 key attack 0")
g("negev",90,"negev",crowd(16,562,574,943,958),"3 track any;8 key attack 1;84 key attack 0",x=584.5)
g("head",110,"desert_eagle",[mob(573,z,ai=0,nbt="attributes:[{id:'minecraft:max_health',base:60}],Health:60f") for z in (947,950.5,954)],"0 aimh .92;2 track any;"+taps(18,106,22),x=580.5)
g("pompa",90,"shotgun",crowd(7,571,576,947,954),"3 track any;"+taps(14,88,31),x=580.5)
g("keskin",120,"awp",[mob(556,z,ai=0) for z in (946,950.5,955)],"2 track any;14 key use 1;40 click key.basic_gun_mod.zoom_in;44 click key.basic_gun_mod.zoom_in;48 click key.basic_gun_mod.zoom_in;52 click key.basic_gun_mod.zoom_in;62 key attack 1;65 key attack 0;108 key attack 1;111 key attack 0",x=588.5)
g("bomba",110,"grenade 4",crowd(7,570,574,948,953,ai=0),"0 look 90 -6;10 use;12 key s 1;40 key s 0",x=583.5,extra=FL)
g("sis",110,"smoke_grenade 4",crowd(4,562,566,946,955,ai=0),"0 look 90 60;0 cam 579 74 960 577 72 950 0;4 use;30 cam 580 74 959 577 72 950 70;48 cmd execute as @e[type=basic-gun-mod:smoke_grenade] run tp @s 577 71 950.5",x=577.5)
g("mayin",150,"landmine 8",[],"0 look 90 45;8 use;20 look 90 45;26 key s 1;56 key s 0;58 look 90 6 8;60 cmd summon husk 573 71 950.5 {PersistenceRequired:1b,Rotation:[-90f,0f]};62 key s 1;84 key s 0",x=580.5,extra=FL)
g("tnt",100,"rocket_launcher",[],"0 hud 0;0 cam 585 80 968 566 71 950 0;4 cmd summon tnt 566 71 950.5 {fuse:30}",x=592.5,extra=FL,m="gamemode spectator @s")
g("roket",120,"rocket_launcher",crowd(12,557,564,944,957,ai=0),"0 look 90 5;24 key attack 1;27 key attack 0;60 look 90 14 20",x=589.5,extra=FL)
g("roket3",120,"rocket_launcher",crowd(12,557,564,944,957,ai=0),"0 look 90 5;0 hud 0;0 cam 587 78 972 566 72 950 0;14 key attack 1;17 key attack 0;18 cam 590 84 974 562 70 950 90",x=589.5,extra=FL)
HOUSE=["fill 554 71 946 560 74 954 oak_planks hollow","fill 554 75 946 560 75 954 oak_slab","fill 560 71 950 560 72 950 air","fill 560 72 947 560 73 948 glass","fill 560 72 952 560 73 953 glass"]
g("dron",120,"drone 4",crowd(5,562,565,945,956,ai=0),"0 look 90 -4;12 use;14 key s 1;28 key s 0;24 look 90 -8 10;44 look 84 0 14;62 look 92 8 14;80 look 90 5 8",x=598.5,extra=FL+HOUSE)
g("dron3",100,"drone 4",crowd(5,562,565,945,956,ai=0),"0 look 90 -6;0 hud 0;4 use;5 key s 1;12 key s 0;6 cam 584 74 962 588 73 951 0;7 cam 572 75 966 560 72 950 60;34 look 90 6 14",x=594.5,extra=FL+HOUSE)
g("agirdron",120,"heavy_drone 4",crowd(5,562,565,945,956,ai=0),"0 look 90 -6;0 hud 0;0 cam 587 80 973 568 72 950 0;4 use;34 look 90 6 14;40 cam 590 85 975 562 70 950 60",x=594.5,extra=FL+HOUSE)
sc("outro",130,BASE+FL+["time set 11900",CR]+CL+hold(T+"ak_47")+[tp(573.5,71,946.5,0)],"0 hud 0;0 look 0 0;0 cam 573.5 76 964 573.5 92 930 0;1 cam 573.5 90 982 573.5 97 930 115")
out([("GUN MOD","light_gray_concrete"),("PISANKUS","red_concrete")])
