using UnrealBuildTool;

public class EarthZoomiesTarget : TargetRules
{
	public EarthZoomiesTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("EarthZoomies");
		bUseUnityBuild = false; // The plugins have only ever been compiled file by file; joined into bigger files, names could clash.
	}
}
