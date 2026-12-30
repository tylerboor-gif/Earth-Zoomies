using UnrealBuildTool;

public class EarthZoomiesEditorTarget : TargetRules
{
	public EarthZoomiesEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("EarthZoomies");
		bUseUnityBuild = false; // The plugins have only ever been compiled file by file; joined into bigger files, names could clash.
		// A newer compiler finds new things to warn about, in Cesium too. That shouldn't stop anyone from flying.
		bOverrideBuildEnvironment = true;
		AdditionalCompilerArguments = "-Wno-error";
	}
}
