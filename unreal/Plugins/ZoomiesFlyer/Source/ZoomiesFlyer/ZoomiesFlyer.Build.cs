using UnrealBuildTool;

public class ZoomiesFlyer : ModuleRules
{
	public ZoomiesFlyer(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new[] { "ProceduralMeshComponent", "ZoomiesFlight" });
	}
}
