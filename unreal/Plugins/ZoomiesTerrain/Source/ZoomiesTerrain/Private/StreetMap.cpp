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

void FStreetMap::Fetch(int32 X, int32 Y, FDone Done)
{
	AsyncTask(ENamedThreads::GameThread, [Self = AsShared(), X, Y, Done = MoveTemp(Done)] { Self->FetchNow(X, Y, Done); });
}

void FStreetMap::FetchNow(int32 X, int32 Y, FDone Done)
{
	if (Downloads->IsStopped()) return;
	if (Pattern.IsEmpty())
	{
		Waiting.Add([Self = AsShared(), X, Y, Done]
		{
			if (Self->Pattern.IsEmpty()) Done(false, {});
			else Self->FetchNow(X, Y, Done);
		});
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
			const TArray<TFunction<void()>> Ready = MoveTemp(Self->Waiting);
			Self->Waiting.Reset();
			for (const TFunction<void()>& Go : Ready) Go();
		});
		return;
	}

	const FString Url = Pattern.Replace(TEXT("{z}"), TEXT("14")).Replace(TEXT("{x}"), *FString::FromInt(X)).Replace(TEXT("{y}"), *FString::FromInt(Y));
	Downloads->Get(Url, [Self = AsShared(), Done](int32 Status, const TArray<uint8>& File)
	{
		// The map may have moved on to a new week.
		if (Status == 404 || Status == 410) Self->Pattern.Empty();
		std::vector<std::uint8_t> Bytes;
		const bool bCame = Status == 200 && Unpack(File, Bytes);
		Done(bCame, MoveTemp(Bytes));
	});
}
