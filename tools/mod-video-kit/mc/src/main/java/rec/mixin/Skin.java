package rec.mixin; import org.spongepowered.asm.mixin.*; import org.spongepowered.asm.mixin.injection.*; import org.spongepowered.asm.mixin.injection.callback.*; import net.minecraft.world.entity.player.*; import net.minecraft.core.ClientAsset; import net.minecraft.resources.Identifier;
@Mixin(net.minecraft.client.player.AbstractClientPlayer.class) public class Skin {
 private static PlayerSkin r$s;
 @Inject(method="getSkin",at=@At("HEAD"),cancellable=true) private void a(CallbackInfoReturnable<PlayerSkin> c){ if(r$s==null){Identifier i=Identifier.fromNamespaceAndPath("rec","textures/skin.png"); r$s=PlayerSkin.insecure(new ClientAsset.ResourceTexture(i,i),null,null,PlayerModelType.WIDE);} c.setReturnValue(r$s); }
}
