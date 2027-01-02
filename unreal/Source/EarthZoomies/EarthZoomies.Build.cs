using UnrealBuildTool;

public class EarthZoomies : ModuleRules
{
	public EarthZoomies(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "ZoomiesCore", "ZoomiesFlight" });
		PrivateDependencyModuleNames.AddRange(new[]
		{
			"CesiumRuntime", "EnhancedInput", "HTTP", "InputCore", "Json", "Slate", "SlateCore",
			"ZoomiesBreak", "ZoomiesFlyer", "ZoomiesLaser", "ZoomiesMusic", "ZoomiesPace", "ZoomiesQuest", "ZoomiesScreens", "ZoomiesSky", "ZoomiesSound", "ZoomiesTerrain", "ZoomiesWonders", "ZoomiesWorld"
		});
	}
}
