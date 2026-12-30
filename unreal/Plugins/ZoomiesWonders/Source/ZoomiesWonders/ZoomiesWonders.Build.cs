using UnrealBuildTool;

public class ZoomiesWonders : ModuleRules
{
	public ZoomiesWonders(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new[] { "PhysicsCore", "ZoomiesCore" });
	}
}
