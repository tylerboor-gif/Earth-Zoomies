using UnrealBuildTool;

public class EarthZoomiesEditorTarget : TargetRules
{
	public EarthZoomiesEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("EarthZoomies");
	}
}
