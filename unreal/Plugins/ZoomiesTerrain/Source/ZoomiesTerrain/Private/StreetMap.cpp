#include "StreetMap.h"

#include "Async/Async.h"
#include "Dom/JsonObject.h"
#include "Misc/Compression.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	/** Some systems hand a packed file over as it came. */
	bool Unpack(const TArray<uint8>& File, std::vector<std::uint8_t>& Out)
	{
		const int32 Size = File.Num();
		if (Size < 18 || File[0] != 0x1f || File[1] != 0x8b)
		{
			Out.assign(File.GetData(), File.GetData() + Size);
			return true;
		}
		// The last four bytes hold the size.
		const uint32 Full = File[Size - 4] | File[Size - 3] << 8 | File[Size - 2] << 16 | uint32(File[Size - 1]) << 24;
		if (Full > 64u << 20) return false;
		Out.resize(Full);
		return FCompression::UncompressMemory(NAME_Gzip, Out.data(), static_cast<int32>(Full), File.GetData(), Size);
	}
}

FStreetMap::FStreetMap(const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe>& InDownloads)
	: Downloads(InDownloads)
	, Files(MakeShared<FKeptFiles, ESPMode::ThreadSafe>(InDownloads, TEXT("Streets"), 400, 90))
{
}

void FStreetMap::Fetch(int32 Zoom, int32 X, int32 Y, FDone Done)
{
	const auto Find = [Self = AsShared(), Zoom, X, Y](TFunction<void(const FString&)> Found)
	{
		AsyncTask(ENamedThreads::GameThread, [Self, Zoom, X, Y, Found = MoveTemp(Found)]
		{
			Self->FindPattern([Zoom, X, Y, Found](const FString& Address)
			{
				Found(Address.Replace(TEXT("{z}"), *FString::FromInt(Zoom)).Replace(TEXT("{x}"), *FString::FromInt(X)).Replace(TEXT("{y}"), *FString::FromInt(Y)));
			});
		});
	};
	Files->Get(FString::Printf(TEXT("%d-%d-%d.pbf"), Zoom, X, Y), Find, [Self = AsShared(), Done = MoveTemp(Done)](const TArray<uint8>& File, bool bLast)
	{
		std::vector<std::uint8_t> Bytes;
		const bool bCame = !File.IsEmpty() && Unpack(File, Bytes);
		if (bCame || bLast) Done(bCame, MoveTemp(Bytes));
		// The map may have moved on to a new week.
		if (bLast && File.IsEmpty()) AsyncTask(ENamedThreads::GameThread, [Self] { Self->Pattern.Empty(); });
		return bCame;
	});
}

void FStreetMap::FindPattern(TFunction<void(const FString&)> Found)
{
	if (Downloads->IsStopped()) return;
	if (!Pattern.IsEmpty()) { Found(Pattern); return; }
	Waiting.Add(MoveTemp(Found));
	if (Waiting.Num() > 1) return;
	Downloads->Get(TEXT("https://tiles.openfreemap.org/planet"), [Self = AsShared()](int32, const TArray<uint8>& File)
	{
		const FUTF8ToTCHAR Text(reinterpret_cast<const ANSICHAR*>(File.GetData()), File.Num());
		TSharedPtr<FJsonObject> About;
		const TArray<TSharedPtr<FJsonValue>>* Tiles = nullptr;
		if (FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(FString::ConstructFromPtrSize(Text.Get(), Text.Length())), About) && About.IsValid()
			&& About->TryGetArrayField(TEXT("tiles"), Tiles) && !Tiles->IsEmpty())
		{
			(*Tiles)[0]->TryGetString(Self->Pattern);
		}
		const TArray<TFunction<void(const FString&)>> Ready = MoveTemp(Self->Waiting);
		Self->Waiting.Reset();
		for (const TFunction<void(const FString&)>& Go : Ready) Go(Self->Pattern);
	});
}
