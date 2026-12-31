using UnrealBuildTool;

public class ZoomiesScreens : ModuleRules
{
	public ZoomiesScreens(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		bUseUnity = false;
		// No Engine here on purpose: these screens also run in a small program without a game (see README).
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "InputCore", "Slate", "SlateCore" });
		PrivateDependencyModuleNames.AddRange(new[] { "Projects" });
		// Slate reads the fonts as plain files, so a packaged game needs them beside it.
		RuntimeDependencies.Add("$(PluginDir)/Resources/Fonts/...", StagedFileType.NonUFS);
	}
}
