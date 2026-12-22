package rec;
import java.io.*; import java.nio.*; import java.nio.file.*; import java.util.*; import java.util.concurrent.*; import java.util.concurrent.atomic.*;
import net.minecraft.client.*; import net.minecraft.client.player.*; import net.minecraft.client.resources.sounds.*; import net.minecraft.world.entity.*; import net.minecraft.world.phys.*; import net.minecraft.util.Mth;
import net.minecraft.client.gui.screens.inventory.*; import net.minecraft.core.registries.*;
public class Rec implements net.fabricmc.api.ClientModInitializer {
 static final Path D=Path.of("rec"); static final int FPS=Integer.getInteger("recfps",30); static final double FD=1000.0/FPS,TF=FPS/20.0;
 public static volatile boolean active; static long base; static long frame; static volatile int cli,srv; static boolean creating;
 record Ev(int t,String[] a){} static class Sc{String n;int len;boolean cap;List<Ev> ev=new ArrayList<>();}
 static final Deque<Sc> q=new ArrayDeque<>(); static Sc cur; static int f0; static int sf; static int evi; static Path file; static int loadWait=0,scr=0;
 static double ah=.6; static double[] lk; static String track; static double[] cam,cam0; static int camF,camD; static boolean rel; static double[] ms={-1,-1},ms0={-1,-1}; static int msF,msD=1;
 static PrintWriter snd; static final AtomicInteger pend=new AtomicInteger(); static ExecutorService wr; static OutputStream out; static Process ff;
 static Minecraft mc(){return Minecraft.getInstance();}
 public void onInitializeClient(){ try{Files.createDirectories(D);}catch(IOException e){} System.out.println("REC OK"); }
 public static long nb; public static long fr(){return frame;}
 public static long time(long m){ return active? base+(long)(frame*FD):m; }
 static void sleep(long m){try{Thread.sleep(m);}catch(InterruptedException e){}}
 public static void serverTick(){ if(!active)return; long e=System.currentTimeMillis()+3000; while(active&&srv>=cli+1&&System.currentTimeMillis()<e)sleep(1); srv++; }
 public static void clientTick(){ if(!active)return; long e=System.currentTimeMillis()+3000; while(srv<cli-1&&System.currentTimeMillis()<e)sleep(1); cli++; }
 static void log(String s){System.out.println("[REC] "+s);}
 public static void frameStart(){ Minecraft m=mc();
  if(!active){ if(m.player==null&&!creating&&m.getOverlay()==null&&m.screen instanceof net.minecraft.client.gui.screens.TitleScreen){ creating=true; opts(m);
     if(m.getLevelSource().levelExists("film")) m.createWorldOpenFlows().openWorld("film",()->{});
     else m.createWorldOpenFlows().createFreshLevel("film",new net.minecraft.world.level.LevelSettings("film",net.minecraft.world.level.GameType.CREATIVE,false,net.minecraft.world.Difficulty.NORMAL,true,new net.minecraft.world.level.gamerules.GameRules(net.minecraft.world.level.WorldDataConfiguration.DEFAULT.enabledFeatures()),net.minecraft.world.level.WorldDataConfiguration.DEFAULT),new net.minecraft.world.level.levelgen.WorldOptions(Long.getLong("seed",20266L),true,false),net.minecraft.world.level.levelgen.presets.WorldPresets::createNormalWorldDimensions,m.screen); }
   else if(m.player==null&&!creating&&m.screen!=null&&m.getOverlay()==null&&!(m.screen instanceof net.minecraft.client.gui.screens.TitleScreen)){ opts(m); m.setScreen(new net.minecraft.client.gui.screens.TitleScreen()); }
   if(m.player!=null&&m.screen!=null&&!m.player.isDeadOrDying()&&++scr%40==0){ log("CLOSE "+m.screen.getClass().getName()); m.setScreen(null); }
   if(m.player!=null&&m.player.isDeadOrDying()&&++loadWait%20==0){ m.player.respawn(); m.setScreen(null); }
   if(m.player!=null&&!m.player.isDeadOrDying()&&m.getSingleplayerServer()!=null&&m.screen==null&&++loadWait>40){ base=System.currentTimeMillis(); nb=System.nanoTime(); frame=0; cli=0; srv=0; active=true; log("READY"); }
   return; }
  frame++;
  if(cur==null){ if(q.isEmpty()&&frame%10==0)poll(); if(cur==null&&!q.isEmpty())begin(q.poll()); else if(q.isEmpty())sleep(60); }
  if(cur!=null){ int tk=sf*20/FPS; while(evi<cur.ev.size()&&cur.ev.get(evi).t<=tk){ Ev e=cur.ev.get(evi++); try{act(e.a);}catch(Throwable x){log("ERR "+String.join(" ",e.a)+" "+x);} } }
 }
 static void opts(Minecraft m){ Options o=m.options; o.pauseOnLostFocus=false; o.renderDistance().set(Integer.getInteger("rd",8)); o.simulationDistance().set(6); o.enableVsync().set(false); o.framerateLimit().set(260); o.guiScale().set(Integer.getInteger("gs",4)); o.onboardAccessibility=false; o.tutorialStep=net.minecraft.client.tutorial.TutorialSteps.NONE; o.narrator().set(NarratorStatus.OFF); }
 static void poll(){ try(var s=Files.newDirectoryStream(D,"*.txt")){ List<Path> l=new ArrayList<>(); s.forEach(l::add); if(l.isEmpty())return; Collections.sort(l); file=l.get(0); Sc c=null;
   for(String x:Files.readAllLines(file)){ x=x.strip(); if(x.isEmpty()||x.startsWith("#"))continue; String[] a=x.split("\\s+"); if(a[0].equals("S")||a[0].equals("P")){c=new Sc();c.n=a[1];c.len=Integer.parseInt(a[2]);c.cap=a[0].equals("S");q.add(c);} else c.ev.add(new Ev(Integer.parseInt(a[0]),Arrays.copyOfRange(a,1,a.length))); }
   for(Sc z:q)z.ev.sort(Comparator.comparingInt(Ev::t)); Files.move(file,Path.of(file+".run"),StandardCopyOption.REPLACE_EXISTING); }catch(Exception e){log("poll "+e);} }
 static void begin(Sc s){ cur=s; sf=0; evi=0; log("BEGIN "+s.n+" "+System.currentTimeMillis()/1000); if(s.cap)try{ var t=mc().getMainRenderTarget(); snd=new PrintWriter(new FileWriter(D.resolve(s.n+".snd").toFile()));
    ff=new ProcessBuilder("ffmpeg","-y","-v","error","-f","rawvideo","-pix_fmt","rgba","-s",t.width+"x"+t.height,"-r",""+FPS,"-i","-","-c:v","libx264","-preset","ultrafast","-crf","15","-pix_fmt","yuv420p","-threads","2",D.resolve(s.n+".mp4").toString()).redirectErrorStream(true).redirectOutput(D.resolve("ff.log").toFile()).start(); out=new BufferedOutputStream(ff.getOutputStream(),1<<20); wr=Executors.newSingleThreadExecutor(); }catch(IOException e){log("ff "+e);} }
 public static void frameEnd(){ if(!active||cur==null)return; Minecraft m=mc();
  if(cur.cap&&sf<cur.len*FPS/20){ pend.incrementAndGet(); net.minecraft.client.Screenshot.takeScreenshot(m.getMainRenderTarget(),im->{ int[] p=im.getPixelsABGR(); im.close(); wr.execute(()->{ try{ ByteBuffer b=ByteBuffer.allocate(p.length*4).order(ByteOrder.LITTLE_ENDIAN); b.asIntBuffer().put(p); out.write(b.array()); }catch(IOException e){log("w "+e);} pend.decrementAndGet(); }); }); }
  sf++; if(sf>=cur.len*FPS/20&&(pend.get()==0||sf>cur.len*FPS/20+400)){ if(cur.cap){ wr.shutdown(); try{wr.awaitTermination(20,TimeUnit.SECONDS);out.close();ff.waitFor();}catch(Exception e){} snd.close(); snd=null; } log("END "+cur.n+" "+System.currentTimeMillis()/1000+" pos "+m.player.position()); cur=null; if(q.isEmpty()){ try{Files.move(Path.of(file+".run"),Path.of(file+".done"),StandardCopyOption.REPLACE_EXISTING);}catch(IOException e){} log("DONE "+file); } } }
 static double[] nums(String[] a,int from){ double[] r=new double[a.length-from]; for(int i=0;i<r.length;i++)r[i]=Double.parseDouble(a[i+from]); return r; }
 static KeyMapping key(String s){ Options o=mc().options; return switch(s){case "use"->o.keyUse;case "attack"->o.keyAttack;case "w"->o.keyUp;case "s"->o.keyDown;case "a"->o.keyLeft;case "d"->o.keyRight;case "jump"->o.keyJump;case "sprint"->o.keySprint;default->o.keyShift;}; }
 static void act(String[] a){ Minecraft m=mc(); LocalPlayer p=m.player; String r=String.join(" ",Arrays.copyOfRange(a,1,a.length));
  switch(a[0]){
   case "cmd"->{ var s=m.getSingleplayerServer(); s.execute(()->{ var sp=s.getPlayerList().getPlayers().get(0); s.getCommands().performPrefixedCommand(s.createCommandSourceStack().withEntity(sp).withPosition(sp.position()).withRotation(sp.getRotationVector()).withLevel(sp.level()),r); }); }
   case "look"->{ double[] n=nums(a,1); track=null; double y0=p.getYRot(),x0=p.getXRot(); lk=new double[]{y0,x0,y0+Mth.wrapDegrees(n[0]-y0),n[1],sf,Math.max(1,(n.length>2?n[2]:0)*TF)}; }
   case "lookat"->{ double[] n=nums(a,1); Vec3 e=p.getEyePosition(); double dx=n[0]-e.x,dy=n[1]-e.y,dz=n[2]-e.z; act(new String[]{"look",""+(Math.toDegrees(Math.atan2(dz,dx))-90),""+(-Math.toDegrees(Math.atan2(dy,Math.hypot(dx,dz)))),n.length>3?""+n[3]:"0"}); }
   case "track"->{track=a[1];lk=null;} case "untrack"->track=null;
   case "key"->key(a[1]).setDown(a[2].equals("1"));
   case "use"->m.startUseItem(); case "attack"->m.startAttack();
   case "size"->m.getWindow().setWindowed(Integer.parseInt(a[1]),Integer.parseInt(a[2])); case "opt"->{ int v=Integer.parseInt(a[2]); switch(a[1]){ case "rd"->m.options.renderDistance().set(v); case "clouds"->m.options.cloudStatus().set(v==0?CloudStatus.OFF:v==1?CloudStatus.FAST:CloudStatus.FANCY); case "leaves"->m.options.cutoutLeaves().set(v==1); case "shadow"->m.options.entityShadows().set(v==1); } } case "aimh"->ah=Double.parseDouble(a[1]); case "slot"->p.getInventory().setSelectedSlot(Integer.parseInt(a[1]));
   case "cam","camrel"->{ double[] n=nums(a,1); boolean rl=a[0].equals("camrel"); cam0=(cam!=null&&rel==rl&&n[6]>0)?camNow():null; if(cam0==null)cam0=n; rel=rl; cam=n; camF=sf; camD=(int)Math.max(1,n[6]*TF); m.options.setCameraType(CameraType.THIRD_PERSON_BACK); }
   case "camoff"->{cam=null;m.options.setCameraType(CameraType.FIRST_PERSON);} case "front"->{cam=null;m.options.setCameraType(CameraType.THIRD_PERSON_FRONT);} case "back"->{cam=null;m.options.setCameraType(CameraType.THIRD_PERSON_BACK);}
   case "hud"->m.options.hideGui=a[1].equals("0"); case "fov"->m.options.fov().set(Integer.parseInt(a[1]));
   case "inv"->{ if(a[1].equals("0"))m.setScreen(null); else { var s=new CreativeModeInventoryScreen(p,p.connection.enabledFeatures(),false); m.setScreen(s); if(a.length>2)for(var t:BuiltInRegistries.CREATIVE_MODE_TAB)if(BuiltInRegistries.CREATIVE_MODE_TAB.getKey(t).toString().contains(a[2])){ s.switchToPage(s.getPage(t)); s.selectTab(t);} } }
   case "mouse"->{ double[] n=nums(a,1); ms0=new double[]{mx(),my()}; ms=n; msF=sf; msD=(int)Math.max(1,n[2]*TF); if(ms0[0]<0)ms0=n; }
   case "clearui"->{ m.getToastManager().clear(); m.gui.getChat().clearMessages(false); }
   case "click"->{ for(KeyMapping k:m.options.keyMappings)if(k.getName().equals(a[1]))KeyMapping.click(k.getDefaultKey()); }
   case "chat"->m.setScreen(new net.minecraft.client.gui.screens.ChatScreen(r,false)); case "ccmd"->{ m.setScreen(null); p.connection.sendCommand(r); } case "closeui"->m.setScreen(null);
   case "scroll"->{ if(m.screen!=null)m.screen.mouseScrolled(mx(),my(),0,Double.parseDouble(a[1])); }
   case "respawn"->{ if(p.isDeadOrDying()){p.respawn();m.setScreen(null);} }
   case "release"->{ for(String k:"use attack w s a d jump sprint shift".split(" "))key(k).setDown(false); lk=null; track=null; }
   case "find"->{ int R=Integer.parseInt(a[1]); var bp=p.blockPosition(); for(int x=-R;x<=R;x++)for(int z=-R;z<=R;z++){ int y=m.level.getHeight(net.minecraft.world.level.levelgen.Heightmap.Types.WORLD_SURFACE,bp.getX()+x,bp.getZ()+z)-1; var st=m.level.getBlockState(new net.minecraft.core.BlockPos(bp.getX()+x,y,bp.getZ()+z)); if(st.toString().contains(a[2]))log("FOUND "+(bp.getX()+x)+" "+y+" "+(bp.getZ()+z)); } }
   default->log("? "+a[0]); } }
 static double E(double x){x=Mth.clamp(x,0,1);return x*x*(3-2*x);}
 public static double mx(){ return ms0[0]+(ms[0]-ms0[0])*E((sf-msF)/(double)msD); } public static double my(){ return ms0[1]+(ms[1]-ms0[1])*E((sf-msF)/(double)msD); }
 static double[] camNow(){ double k=E((sf-camF)/(double)camD); double[] r=new double[7]; for(int i=0;i<6;i++)r[i]=cam0[i]+(cam[i]-cam0[i])*k; return r; }
 public static void camera(Camera c,float pt){ if(!active||cam==null)return; double[] n=camNow(); Vec3 o=rel?mc().player.getPosition(pt):Vec3.ZERO; double x=n[0]+o.x,y=n[1]+o.y,z=n[2]+o.z,dx=n[3]+o.x-x,dy=n[4]+o.y-y,dz=n[5]+o.z-z; c.setPosition(x,y,z); c.setRotation((float)(Math.toDegrees(Math.atan2(dz,dx))-90),(float)-Math.toDegrees(Math.atan2(dy,Math.hypot(dx,dz)))); }
 public static void look(float pt){ if(!active||mc().player==null)return; LocalPlayer p=mc().player;
  if(track!=null){ Entity b=null; double bd=1e9; for(Entity e:mc().level.entitiesForRendering())if(e instanceof LivingEntity l&&l.isAlive()&&e!=p&&(track.equals("any")||BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).getPath().equals(track))){ double d=e.distanceToSqr(p); if(d<bd){bd=d;b=e;} }
   if(b!=null){ Vec3 e=p.getEyePosition(pt),g=b.getPosition(pt).add(0,b.getBbHeight()*ah,0); double dx=g.x-e.x,dy=g.y-e.y,dz=g.z-e.z; float ty=(float)Math.toDegrees(Math.atan2(dz,dx))-90,tx=(float)-Math.toDegrees(Math.atan2(dy,Math.hypot(dx,dz))); set(p,p.getYRot()+Mth.wrapDegrees(ty-p.getYRot())*.3f,p.getXRot()+(tx-p.getXRot())*.3f); } }
  else if(lk!=null){ double k=E((sf-lk[4])/lk[5]); set(p,(float)(lk[0]+(lk[2]-lk[0])*k),(float)(lk[1]+(lk[3]-lk[1])*k)); if(k>=1)lk=null; } }
 static void set(LocalPlayer p,float y,float x){ p.setYRot(y); p.setXRot(Mth.clamp(x,-90,90)); if(mc().options.getCameraType()!=CameraType.FIRST_PERSON){p.setYHeadRot(y);} }
 public static void sound(SoundInstance s){ if(!active||snd==null)return; try{ if(s.resolve(mc().getSoundManager())==null)return; Sound n=s.getSound(); double v=s.getVolume(),g=Math.min(v,1); if(!s.isRelative()&&s.getAttenuation()!=SoundInstance.Attenuation.NONE){ double d=mc().gameRenderer.getMainCamera().position().distanceTo(new Vec3(s.getX(),s.getY(),s.getZ())),R=Math.max(v,1)*n.getAttenuationDistance(); g*=Mth.clamp(1-d/R,0,1); } snd.println(sf+" "+n.getPath()+" "+g+" "+Mth.clamp(s.getPitch(),.5f,2f)+" "+s.getSource()+" "+s.isLooping()); }catch(Throwable e){} }
}
