using UnrealBuildTool;

public class ZoomiesWorld : ModuleRules
{
	public ZoomiesWorld(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "ZoomiesCore", "ZoomiesBreak" });
		PrivateDependencyModuleNames.AddRange(new[] { "HTTP", "ImageWrapper", "Json", "MeshDescription", "PhysicsCore", "Projects", "StaticMeshDescription" });

		// The place builder is a script. macOS and iOS bring an engine for it.
		if (Target.Platform == UnrealTargetPlatform.Mac || Target.Platform == UnrealTargetPlatform.IOS)
		{
			PublicFrameworks.Add("JavaScriptCore");
		}
		RuntimeDependencies.Add("$(PluginDir)/Content/Place/...", StagedFileType.NonUFS);
	}
}
