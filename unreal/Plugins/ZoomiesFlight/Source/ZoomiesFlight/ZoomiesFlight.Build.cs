using UnrealBuildTool;

public class ZoomiesFlight : ModuleRules
{
	public ZoomiesFlight(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "DeveloperSettings" });
		PrivateDependencyModuleNames.AddRange(new[] { "PhysicsCore", "ProceduralMeshComponent" });
	}
}
