using UnrealBuildTool;

public class ZoomiesTerrain : ModuleRules
{
	public ZoomiesTerrain(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "ZoomiesCore" });
		PrivateDependencyModuleNames.AddRange(new[] { "HTTP", "ImageWrapper", "Json", "Projects" });
		RuntimeDependencies.Add("$(PluginDir)/Content/Data/seas.bin", StagedFileType.NonUFS);
	}
}
