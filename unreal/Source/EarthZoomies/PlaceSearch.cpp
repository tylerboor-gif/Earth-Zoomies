#include "PlaceSearch.h"

#include "Dom/JsonObject.h"
#include "GenericPlatform/GenericPlatformHttp.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	using FDone = TFunction<void(TOptional<FPlace>, const FString&)>;

	/** Null if the service did not answer sensibly. */
	void Ask(const FString& Url, TFunction<void(TSharedPtr<FJsonObject>)> Then)
	{
		const TSharedRef<IHttpRequest> Request = FHttpModule::Get().CreateRequest();
		Request->SetURL(Url);
		Request->SetVerb(TEXT("GET"));
		Request->SetTimeout(12.0f);
		Request->OnProcessRequestComplete().BindLambda([Then](FHttpRequestPtr, FHttpResponsePtr Response, bool bConnected)
		{
			TSharedPtr<FJsonObject> Answer;
			if (bConnected && Response.IsValid() && Response->GetResponseCode() == 200)
			{
				FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Response->GetContentAsString()), Answer);
			}
			Then(Answer);
		});
		Request->ProcessRequest();
	}

	TOptional<FPlace> FromCensus(const TSharedPtr<FJsonObject>& Answer)
	{
		const TSharedPtr<FJsonObject>* Result = nullptr;
		const TArray<TSharedPtr<FJsonValue>>* Matches = nullptr;
		if (!Answer || !Answer->TryGetObjectField(TEXT("result"), Result)
			|| !(*Result)->TryGetArrayField(TEXT("addressMatches"), Matches) || Matches->IsEmpty()) return {};

		const TSharedPtr<FJsonObject>* Match = nullptr;
		const TSharedPtr<FJsonObject>* At = nullptr;
		FPlace Place;
		if (!(*Matches)[0]->TryGetObject(Match) || !(*Match)->TryGetObjectField(TEXT("coordinates"), At)
			|| !(*At)->TryGetNumberField(TEXT("x"), Place.Lon) || !(*At)->TryGetNumberField(TEXT("y"), Place.Lat)) return {};
		(*Match)->TryGetStringField(TEXT("matchedAddress"), Place.Name);
		return Place;
	}

	TOptional<FPlace> FromPhoton(const TSharedPtr<FJsonObject>& Answer)
	{
		const TArray<TSharedPtr<FJsonValue>>* Features = nullptr;
		if (!Answer || !Answer->TryGetArrayField(TEXT("features"), Features) || Features->IsEmpty()) return {};

		const TSharedPtr<FJsonObject>* Feature = nullptr;
		const TSharedPtr<FJsonObject>* Shape = nullptr;
		const TArray<TSharedPtr<FJsonValue>>* At = nullptr;
		if (!(*Features)[0]->TryGetObject(Feature) || !(*Feature)->TryGetObjectField(TEXT("geometry"), Shape)
			|| !(*Shape)->TryGetArrayField(TEXT("coordinates"), At) || At->Num() < 2) return {};

		FPlace Place;
		Place.Lon = (*At)[0]->AsNumber();
		Place.Lat = (*At)[1]->AsNumber();
		const TSharedPtr<FJsonObject>* About = nullptr;
		if ((*Feature)->TryGetObjectField(TEXT("properties"), About))
		{
			(*About)->TryGetStringField(TEXT("name"), Place.Name);
		}
		return Place;
	}

	/** "40.7, -73.9" */
	TOptional<FPlace> FromNumbers(const FString& Text)
	{
		FString Lat, Lon;
		if (!Text.Split(TEXT(","), &Lat, &Lon)) return {};
		Lat.TrimStartAndEndInline();
		Lon.TrimStartAndEndInline();
		if (!Lat.IsNumeric() || !Lon.IsNumeric()) return {};
		const FPlace Place{ Text, FCString::Atod(*Lat), FCString::Atod(*Lon) };
		if (FMath::Abs(Place.Lat) > 90.0 || FMath::Abs(Place.Lon) > 180.0) return {};
		return Place;
	}

	void AskPhoton(const FString& Text, const FDone& Done)
	{
		Ask(TEXT("https://photon.komoot.io/api/?limit=1&lang=en&q=") + FGenericPlatformHttp::UrlEncode(Text),
			[Text, Done](TSharedPtr<FJsonObject> Answer)
			{
				TOptional<FPlace> Place = FromPhoton(Answer);
				if (Place && Place->Name.IsEmpty()) Place->Name = Text;
				if (Place) Done(Place, FString());
				else Done({}, Answer ? TEXT("No place found by that name.") : TEXT("The address search did not answer. Try again in a moment."));
			});
	}
}

const TArray<FPlace>& PlaceSearch::Favourites()
{
	// The same open spots the browser game drops to.
	static const TArray<FPlace> Places = {
		{ TEXT("Manhattan"), 40.75361, -73.98325 },
		{ TEXT("Grand Canyon"), 36.06191, -112.10913 },
		{ TEXT("Golden Gate"), 37.82937, -122.48350 },
		{ TEXT("Yosemite"), 37.72305, -119.63373 },
		{ TEXT("Big Ben"), 51.50072, -0.12622 },
		{ TEXT("Matterhorn"), 46.01878, 7.74815 },
	};
	return Places;
}

void PlaceSearch::Find(const FString& Text, TFunction<void(TOptional<FPlace>, const FString&)> Done)
{
	const FString Wanted = Text.TrimStartAndEnd();
	if (Wanted.IsEmpty())
	{
		Done({}, TEXT("Type an address or a place."));
		return;
	}
	if (const TOptional<FPlace> Place = FromNumbers(Wanted))
	{
		Done(Place, FString());
		return;
	}
	// A house number: the Census knows US doors that OpenStreetMap often lacks.
	if (FChar::IsDigit(Wanted[0]))
	{
		Ask(TEXT("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=")
				+ FGenericPlatformHttp::UrlEncode(Wanted),
			[Wanted, Done](TSharedPtr<FJsonObject> Answer)
			{
				if (const TOptional<FPlace> Place = FromCensus(Answer)) Done(Place, FString());
				else AskPhoton(Wanted, Done);
			});
		return;
	}
	AskPhoton(Wanted, Done);
}
