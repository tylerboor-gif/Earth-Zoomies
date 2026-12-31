using UnrealBuildTool;

public class ZoomiesMusic : ModuleRules
{
	public ZoomiesMusic(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		// The files in Core are plain C++ and also compile without Unreal. Keep them apart.
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.Add("ZoomiesCore");
	}
}
