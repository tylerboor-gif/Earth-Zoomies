#pragma once

#include "Core/PlaceHost.h"
#include "CoreMinimal.h"

class IImageWrapperModule;

/** Downloads, pictures and files for the place builder, by Unreal's own means. Make it on the game thread. */
class FPlaceServices : public ZoomiesPlace::IServices
{
public:
	FPlaceServices();

	virtual void Fetch(const std::string& Url, const std::string& Range, std::function<void(ZoomiesPlace::FWebReply)> Done) override;
	virtual void Decode(ZoomiesPlace::FBytes Data, std::function<void(ZoomiesPlace::FPicture)> Done) override;
	virtual bool Read(const std::string& Name, ZoomiesPlace::FBytes& Out) override;
	virtual void Log(const std::string& Line) override;

private:
	IImageWrapperModule& Images;
	FString Folder;
};
