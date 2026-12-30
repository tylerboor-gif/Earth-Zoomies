// usage: hlsl <libdxcompiler.so> file.hlsl...: says whether Unreal's own shader compiler takes each file as a pixel shader.
#include <dxc/WinAdapter.h>
#include <dxc/dxcapi.h>

#include <dlfcn.h>

#include <cstdio>
#include <fstream>
#include <sstream>

int main(int Count, char** Words)
{
	void* const Library = Count > 1 ? dlopen(Words[1], RTLD_NOW) : nullptr;
	const auto Make = Library ? reinterpret_cast<DxcCreateInstanceProc>(dlsym(Library, "DxcCreateInstance")) : nullptr;
	IDxcCompiler3* Compiler = nullptr;
	if (!Make || FAILED(Make(CLSID_DxcCompiler, __uuidof(IDxcCompiler3), reinterpret_cast<void**>(&Compiler)))) return std::puts("no compiler"), 2;
	int Wrong = 0;
	for (int I = 2; I < Count; I++)
	{
		std::stringstream Text;
		Text << std::ifstream(Words[I]).rdbuf();
		const std::string Source = Text.str();
		const DxcBuffer Buffer{ Source.data(), Source.size(), DXC_CP_UTF8 };
		// As Unreal calls it: 16-bit types on, the 2021 language, SPIR-V on the way to Metal.
		const wchar_t* Options[] = { L"-T", L"ps_6_6", L"-E", L"Main", L"-HV", L"2021", L"-enable-16bit-types", L"-spirv", L"-fspv-target-env=vulkan1.3", L"-Wall" };
		IDxcResult* Result = nullptr;
		Compiler->Compile(&Buffer, Options, std::size(Options), nullptr, __uuidof(IDxcResult), reinterpret_cast<void**>(&Result));
		HRESULT Status = E_FAIL;
		IDxcBlobUtf8* Said = nullptr;
		if (Result)
		{
			Result->GetStatus(&Status);
			Result->GetOutput(DXC_OUT_ERRORS, __uuidof(IDxcBlobUtf8), reinterpret_cast<void**>(&Said), nullptr);
		}
		std::printf("%s %s\n%s", FAILED(Status) ? "FAILED" : "ok", Words[I], Said ? Said->GetStringPointer() : "");
		Wrong += FAILED(Status);
	}
	return Wrong ? 1 : 0;
}
