package rec.mixin; import org.spongepowered.asm.mixin.*; import org.spongepowered.asm.mixin.injection.*; import org.spongepowered.asm.mixin.injection.callback.*; import rec.Rec;
@Mixin(net.minecraft.client.Minecraft.class) public class Mc {
 @Inject(method="runTick",at=@At("HEAD")) private void a(boolean b,CallbackInfo c){Rec.frameStart();}
 @Inject(method="runTick",at=@At("TAIL")) private void z(boolean b,CallbackInfo c){Rec.frameEnd();}
 @Inject(method="tick",at=@At("HEAD")) private void t(CallbackInfo c){Rec.clientTick();}
 @Inject(method="isWindowActive",at=@At("HEAD"),cancellable=true) private void w(CallbackInfoReturnable<Boolean> c){c.setReturnValue(true);}
}
