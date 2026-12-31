using UnrealBuildTool;

public class ZoomiesSound : ModuleRules
{
	public ZoomiesSound(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		// The files in Core are plain C++ and also compile without Unreal. Keep them apart.
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "AudioMixer", "ZoomiesFlight" });
		PrivateDependencyModuleNames.AddRange(new[] { "Projects", "SignalProcessing", "ZoomiesCore" });
		// Read as plain files while the game runs, so a packaged game needs them beside it.
		RuntimeDependencies.Add("$(PluginDir)/Resources/Sounds/...", StagedFileType.NonUFS);
	}
}
