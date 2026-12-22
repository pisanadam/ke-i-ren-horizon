package rec.mixin; import org.spongepowered.asm.mixin.*; import org.spongepowered.asm.mixin.injection.*; import org.spongepowered.asm.mixin.injection.callback.*; import rec.Rec;
@Mixin(com.mojang.blaze3d.pipeline.RenderTarget.class) public class Blit { @Inject(method="blitToScreen",at=@At("HEAD"),cancellable=true) private void r$b(CallbackInfo ci){ if(Rec.active)ci.cancel(); } }
