#include "PlaceServices.h"

#include <cstdio>

#include "HomeThreads.h"
#include "HttpModule.h"
#include "IImageWrapper.h"
#include "IImageWrapperModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "ZoomiesTerrainSubsystem.h"
#include "ZoomiesWorldLog.h"

using namespace ZoomiesPlace;

FPlaceServices::FPlaceServices()
	: Images(FModuleManager::LoadModuleChecked<IImageWrapperModule>(TEXT("ImageWrapper")))
{
	FHttpModule::Get();
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesWorld"));
	if (Plugin) Folder = FPaths::Combine(Plugin->GetContentDir(), TEXT("Place"));
}

void FPlaceServices::Fetch(const std::string& Url, const std::string& Range, std::function<void(FWebReply)> Done)
{
	// The same heights that the wide land around is made of.
	int Zoom = 0, X = 0, Y = 0;
	if (std::sscanf(Url.c_str(), "ground://%d/%d/%d", &Zoom, &X, &Y) == 3)
	{
		UZoomiesTerrain::FetchHeights(Zoom, X, Y, [Done = MoveTemp(Done)](std::vector<uint8> Pixels)
		{
			FWebReply Reply;
			Reply.Status = Pixels.empty() ? 404 : 200;
			Reply.Body.assign(Pixels.begin(), Pixels.end());
			Done(MoveTemp(Reply));
		});
		return;
	}
	// Never by way of the game's own thread: every answer would wait for the next frame, and frames are slow while a place loads.
	const TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetDelegateThreadPolicy(EHttpRequestDelegateThreadPolicy::CompleteOnHttpThread);
	Request->SetURL(UTF8_TO_TCHAR(Url.c_str()));
	Request->SetVerb(TEXT("GET"));
	Request->SetTimeout(30.f);
	if (!Range.empty()) Request->SetHeader(TEXT("Range"), UTF8_TO_TCHAR(Range.c_str()));
	Request->OnProcessRequestComplete().BindLambda([Done = MoveTemp(Done)](FHttpRequestPtr, FHttpResponsePtr Response, bool bWorked)
	{
		FWebReply Reply;
		if (bWorked && Response.IsValid())
		{
			Reply.Status = Response->GetResponseCode();
			const TArray<uint8>& Content = Response->GetContent();
			Reply.Body.assign(Content.GetData(), Content.GetData() + Content.Num());
			Reply.Headers = TCHAR_TO_UTF8(*FString::Join(Response->GetAllHeaders(), TEXT("\n")));
		}
		Done(MoveTemp(Reply));
	});
	Request->ProcessRequest();
}

void FPlaceServices::Decode(FBytes Data, std::function<void(FPicture)> Done)
{
	// Ahead of everything: it takes a few milliseconds, and a whole tile waits for the pictures of its heights.
	HomeThreads::Do(EQueuedWorkPriority::Highest, [&Images = Images, Data = MoveTemp(Data), Done = MoveTemp(Done)]
	{
		FPicture Picture;
		const int64 Size = static_cast<int64>(Data.size());
		const EImageFormat Format = Images.DetectImageFormat(Data.data(), Size);
		const TSharedPtr<IImageWrapper> Wrapper = Format == EImageFormat::Invalid ? nullptr : Images.CreateImageWrapper(Format);
		TArray64<uint8> Raw;
		if (Wrapper.IsValid() && Wrapper->SetCompressed(Data.data(), Size) && Wrapper->GetRaw(ERGBFormat::RGBA, 8, Raw))
		{
			Picture.Width = static_cast<int>(Wrapper->GetWidth());
			Picture.Height = static_cast<int>(Wrapper->GetHeight());
			Picture.Pixels.assign(Raw.GetData(), Raw.GetData() + Raw.Num());
		}
		Done(MoveTemp(Picture));
	});
}

bool FPlaceServices::Read(const std::string& Name, FBytes& Out)
{
	TArray<uint8> Content;
	if (!FFileHelper::LoadFileToArray(Content, *FPaths::Combine(Folder, UTF8_TO_TCHAR(Name.c_str())))) return false;
	Out.assign(Content.GetData(), Content.GetData() + Content.Num());
	return true;
}

void FPlaceServices::Log(const std::string& Line)
{
	UE_LOG(LogZoomiesWorld, Log, TEXT("%s"), UTF8_TO_TCHAR(Line.c_str()));
}
