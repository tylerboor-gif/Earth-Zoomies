#include "BareGround.h"

#include <algorithm>
#include <cmath>

#include "PlainWebP.h"

namespace ZoomiesTerrain
{
	namespace { constexpr std::size_t MostFiles = 24; }

	FPixels FBareGround::Cut(const FPictureKey& Key, const std::vector<std::uint32_t>& File, int FileEdge, int FileZoom)
	{
		const int Parts = 1 << (Key.Zoom - FileZoom);
		const double Step = double(FileEdge) / Parts / Edge;
		const double West = double(Key.X % Parts) / Parts * FileEdge, North = double(Key.Y % Parts) / Parts * FileEdge;
		const auto At = [&](int X, int Y)
		{
			const std::uint32_t C = File[std::size_t(std::clamp(Y, 0, FileEdge - 1)) * FileEdge + std::clamp(X, 0, FileEdge - 1)];
			return double(C & 0xffffff) / 256.0;
		};
		FPixels Out;
		Out.Bytes.resize(std::size_t(Edge) * Edge * 4);
		for (int J = 0; J < Edge; ++J) for (int I = 0; I < Edge; ++I)
		{
			// Where one of ours covers just one of theirs, this is that one. At zoom 0 it is the middle of four.
			const double U = West + (I + 0.5) * Step - 0.5, V = North + (J + 0.5) * Step - 0.5;
			const int X = int(std::floor(U)), Y = int(std::floor(V));
			const double Fx = U - X, Fy = V - Y;
			const double Height = (At(X, Y) * (1 - Fx) + At(X + 1, Y) * Fx) * (1 - Fy) + (At(X, Y + 1) * (1 - Fx) + At(X + 1, Y + 1) * Fx) * Fy;
			const auto Whole = std::uint32_t(std::lround(Height * 256.0));
			std::uint8_t* To = &Out.Bytes[(std::size_t(J) * Edge + I) * 4];
			To[0] = std::uint8_t(Whole >> 16);
			To[1] = std::uint8_t(Whole >> 8);
			To[2] = std::uint8_t(Whole);
			To[3] = 255;
		}
		return Out;
	}

	void FBareGround::Get(const FPictureKey& Key, std::function<void(FPixels)> Done)
	{
		Climb(Key, Key.Zoom ? ParentOf(Key) : Key, std::move(Done));
	}

	void FBareGround::Climb(const FPictureKey& Key, const FPictureKey& From, std::function<void(FPixels)> Done)
	{
		Load(From, [Self = shared_from_this(), Key, From, Done = std::move(Done)](EBareAnswer Answer, FFilePtr File)
		{
			if (Answer == EBareAnswer::Came) Done(Cut(Key, File->Pixels, File->Edge, From.Zoom));
			else if (Answer == EBareAnswer::Missing && From.Zoom > 0) Self->Climb(Key, ParentOf(From), Done);
			else Self->Helpers.FetchOld(Key, Done);
		});
	}

	void FBareGround::Load(const FPictureKey& Name, FTake Take)
	{
		FFilePtr Here;
		bool bMissing = false;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			const auto Found = std::find_if(Kept.begin(), Kept.end(), [&Name](const auto& One) { return One.first == Name; });
			bMissing = Missing.count(Name) > 0;
			if (Found != Kept.end())
			{
				Kept.splice(Kept.begin(), Kept, Found);
				Here = Found->second;
			}
			else if (!bMissing)
			{
				std::vector<FTake>& Others = Waiting[Name];
				Others.push_back(std::move(Take));
				if (Others.size() > 1) return;
			}
		}
		if (Here || bMissing) { Take(Here ? EBareAnswer::Came : EBareAnswer::Missing, Here); return; }

		Helpers.Fetch(Name, [Self = shared_from_this(), Name](EBareAnswer Answer, std::vector<std::uint8_t> Bytes)
		{
			FFilePtr File;
			if (Answer == EBareAnswer::Came)
			{
				FPlainPicture Picture;
				if (ReadPlainWebP(Bytes.data(), Bytes.size(), Picture) && Picture.Width == Picture.Height && Picture.Width >= Edge)
				{
					File = std::make_shared<FFile>(FFile{ Picture.Width, std::move(Picture.Pixels) });
				}
				else Answer = EBareAnswer::Failed;
			}
			std::vector<FTake> Takers;
			{
				std::lock_guard<std::mutex> Hold(Self->Lock);
				if (File) Self->Kept.emplace_front(Name, File);
				if (Self->Kept.size() > MostFiles) Self->Kept.pop_back();
				if (Answer == EBareAnswer::Missing) Self->Missing.insert(Name);
				Takers.swap(Self->Waiting[Name]);
				Self->Waiting.erase(Name);
			}
			for (const FTake& Each : Takers) Each(Answer, File);
		});
	}
}
