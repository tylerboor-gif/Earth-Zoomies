using UnrealBuildTool;

public class ZoomiesLaser : ModuleRules
{
	public ZoomiesLaser(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		// The files in Private/Core are plain C++ and also compile without Unreal. Keep them apart.
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "ZoomiesBreak" });
		PrivateDependencyModuleNames.AddRange(new[] { "Chaos", "ChaosCore", "PhysicsCore", "RenderCore", "RHI", "ZoomiesCore" });
	}
}
