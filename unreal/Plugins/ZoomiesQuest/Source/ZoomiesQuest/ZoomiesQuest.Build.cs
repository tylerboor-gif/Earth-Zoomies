using UnrealBuildTool;

public class ZoomiesQuest : ModuleRules
{
	public ZoomiesQuest(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		// The files in Core are plain C++ and also compile without Unreal. Keep them apart.
		bUseUnity = false;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new[]
		{
			"ProceduralMeshComponent", "Slate", "SlateCore", "ZoomiesCore", "ZoomiesFlight", "ZoomiesLaser", "ZoomiesScreens", "ZoomiesWonders"
		});
	}
}
