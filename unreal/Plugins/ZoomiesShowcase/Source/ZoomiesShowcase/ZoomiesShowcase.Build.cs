using UnrealBuildTool;

public class ZoomiesShowcase : ModuleRules
{
	public ZoomiesShowcase(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "ZoomiesCore", "ZoomiesBreak" });
		PrivateDependencyModuleNames.AddRange(new[] { "PhysicsCore", "Projects", "RenderCore", "RHI", "ZoomiesLaser", "ZoomiesPace" });
		// The models are made in the editor, once per computer.
		if (Target.bBuildEditor)
		{
			PrivateDependencyModuleNames.AddRange(new[] { "MeshDescription", "StaticMeshDescription", "UnrealEd" });
		}
		RuntimeDependencies.Add("$(PluginDir)/Content/Place/...", StagedFileType.NonUFS);
	}
}
