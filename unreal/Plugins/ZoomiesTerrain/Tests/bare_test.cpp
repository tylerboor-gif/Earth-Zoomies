// The bare heights: reading the picture, cutting four of ours out of one of theirs, climbing where there is nothing fine, and the older map.
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "BareGround.h"
#include "PlainWebP.h"

using namespace ZoomiesTerrain;

#define CHECK(X) do { if (!(X)) { std::printf("%s:%d: %s\n", __FILE__, __LINE__, #X); std::exit(1); } } while (0)

// 512 by 512: 100 m in the north-west, 0.25 m more for each pixel east and 1 m for each one south.
static const std::vector<std::uint8_t> Slope = {
	82, 73, 70, 70, 180, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 76, 167, 0, 0, 0, 47, 255, 193, 127, 0, 185, 10, 68, 244, 63, 118, 17, 209, 255, 48, 40,
	104, 219, 70, 218, 184, 30, 127, 46, 191, 175, 2, 130, 34, 207, 77, 31, 160, 48, 218, 182, 77, 202, 230, 55, 134, 198, 202, 164, 157, 250, 123, 195,
	255, 241, 191, 215, 95, 252, 175, 147, 132, 255, 198, 127, 227, 191, 241, 223, 248, 111, 252, 55, 254, 27, 255, 141, 255, 198, 127, 227, 191, 241,
	223, 248, 111, 252, 55, 10, 26, 255, 141, 255, 227, 127, 252, 143, 255, 241, 63, 254, 199, 255, 248, 31, 255, 227, 127, 252, 143, 255, 241, 63, 254,
	199, 255, 248, 31, 255, 255, 14, 128, 255, 198, 127, 227, 191, 241, 223, 248, 111, 252, 55, 254, 27, 255, 141, 255, 198, 127, 227, 191, 241, 223,
	248, 111, 252, 55, 254, 27, 255, 199, 255, 248, 31, 255, 227, 127, 252, 143, 255, 241, 63, 254, 199, 255, 248, 223, 117, 17, 255, 251, 0 };

static double At(const FPixels& P, int X, int Y)
{
	const std::uint8_t* C = &P.Bytes[(Y * Edge + X) * 4];
	return C[0] * 256.0 + C[1] + C[2] / 256.0 - 32768.0;
}

int main()
{
	FPlainPicture Picture;
	CHECK(ReadPlainWebP(Slope.data(), Slope.size(), Picture) && Picture.Width == 512 && Picture.Height == 512);
	for (std::size_t Size = 0; Size < Slope.size(); ++Size) { FPlainPicture Half; ReadPlainWebP(Slope.data(), Size, Half); }

	int Files = 0, Old = 0;
	std::vector<std::function<void()>> Later;
	const auto Ground = std::make_shared<FBareGround>(FBareHelpers{
		[&](const FPictureKey& File, std::function<void(EBareAnswer, std::vector<std::uint8_t>)> Done)
		{
			++Files;
			const EBareAnswer Answer = File.X > 1000 ? EBareAnswer::Failed : File.Zoom > 12 ? EBareAnswer::Missing : EBareAnswer::Came;
			Later.push_back([Answer, Done] { Done(Answer, Answer == EBareAnswer::Came ? Slope : std::vector<std::uint8_t>()); });
		},
		[&](const FPictureKey&, std::function<void(FPixels)> Done) { ++Old; Done({}); } });
	FPixels Got[4];
	const auto Run = [&] { while (!Later.empty()) { const auto Now = std::move(Later); Later.clear(); for (const auto& Do : Now) Do(); } };

	for (int K = 0; K < 4; ++K) Ground->Get({ 13, 20 + K % 2, 40 + K / 2 }, [&Got, K](FPixels P) { Got[K] = std::move(P); });
	CHECK(Files == 1);
	Run();
	for (int K = 0; K < 4; ++K) CHECK(Got[K].IsWhole() && At(Got[K], 3, 5) == 100 + (3 + K % 2 * 256) * 0.25 + 5 + K / 2 * 256);

	// Nothing at 13: a quarter of the half above it, with the heights in between.
	FPixels Fine;
	Ground->Get({ 14, 41, 83 }, [&](FPixels P) { Fine = std::move(P); });
	Run();
	CHECK(Fine.IsWhole() && std::abs(At(Fine, 100, 60) - (100 + (128 + 100.5 / 2 - 0.5) * 0.25 + (384 + 60.5 / 2 - 0.5))) < 0.01);
	const int Before = Files;
	Ground->Get({ 14, 40, 83 }, [](FPixels P) { CHECK(P.IsWhole()); });
	Run();
	CHECK(Files == Before); // it knows that there is nothing, and still has the other one

	FPixels World;
	Ground->Get({ 0, 0, 0 }, [&](FPixels P) { World = std::move(P); });
	Run();
	CHECK(At(World, 0, 0) == 100 + 0.5 * 0.25 + 0.5);

	bool bCame = false;
	Ground->Get({ 14, 3000, 5 }, [&](FPixels P) { bCame = P.Bytes.empty(); });
	Run();
	CHECK(bCame && Old == 1);
	std::puts("All tests of the bare heights passed");
}
