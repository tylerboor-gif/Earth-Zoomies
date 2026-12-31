using UnrealBuildTool;

public class ZoomiesCore : ModuleRules
{
	public ZoomiesCore(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "EnhancedInput", "InputCore" });
		PrivateDependencyModuleNames.AddRange(new[] { "Projects" });
		RuntimeDependencies.Add("$(PluginDir)/Content/Data/egm96-degree.bin", StagedFileType.NonUFS);
	}
}
