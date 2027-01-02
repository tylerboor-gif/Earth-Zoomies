using UnrealBuildTool;

public class ZoomiesWonders : ModuleRules
{
	public ZoomiesWonders(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new[] { "PhysicsCore", "ZoomiesCore" });
		// The shapes are made in the editor, once per computer.
		if (Target.bBuildEditor) PrivateDependencyModuleNames.AddRange(new[] { "Json", "MeshDescription", "StaticMeshDescription", "UnrealEd" });
	}
}
