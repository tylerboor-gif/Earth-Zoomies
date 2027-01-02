#include "Pace.h"
#include "Recipes.h"
#include "Used.h"

#include <cmath>
#include <cstdio>

using namespace ZoomiesPace;

static int Failed = 0;
#define CHECK(What) do { if (!(What)) { std::printf("line %d: %s\n", __LINE__, #What); ++Failed; } } while (false)

static FPaceFrame Of(double Whole, double Game, double Render, double Graphics) { return { Whole, Game, Render, 1, Graphics }; }
/** Seconds until the step changes, or -1. */
static double Until(FPaceJudge& Judge, const FPaceFrame& Frame, double Seconds, bool bRoom = false, bool bBusy = false)
{
	for (double At = 0; At < Seconds * 1000; At += Frame.Whole) if (Judge.Fly(Frame, bRoom, bBusy)) return At / 1000;
	return -1;
}

int main()
{
	{
		FPaceFrames Some;
		for (int I = 1; I <= 100; ++I) Some.Add(Of(I, 1, 2, 3));
		CHECK(Some.Middle(&FPaceFrame::Whole) == 51 && Some.At(&FPaceFrame::Whole, .9) == 91 && Some.Slowest() == 100 && Some.LongerThan(33) == 67);
		double Its = 0;
		CHECK(Some.Busiest(Its) == EPacePart::Graphics && Its == 3);
		CHECK(FPaceFrames().Middle(&FPaceFrame::Whole) == 0 && FPaceFrames().Busiest(Its) == EPacePart::None);
	}
	{
		// A slow graphics chip: down after about four seconds each time, to the last step and no further.
		FPaceJudge Judge(5);
		Judge.Remember(1, 0);
		const FPaceFrame Heavy = Of(28, 6, 8, 27);
		const double First = Until(Judge, Heavy, 20);
		CHECK(First > 3 && First < 5 && Judge.GetStep() == 2 && Judge.GetReason() == EPacePart::Graphics && Judge.GetLimit() == 2);
		CHECK(Until(Judge, Heavy, 20) > 0 && Until(Judge, Heavy, 20) > 0 && Judge.GetStep() == 4);
		CHECK(Until(Judge, Heavy, 60) < 0 && Judge.GetStep() == 4);
	}
	{
		// However low one flight had to go, the next begins at most one step lower.
		FPaceJudge Judge(5);
		Judge.Remember(1, 1);
		const FPaceFrame Heavy = Of(40, 6, 8, 38);
		CHECK(Until(Judge, Heavy, 20) > 0 && Until(Judge, Heavy, 20) > 0 && Until(Judge, Heavy, 20) > 0 && Judge.GetStep() == 4 && Judge.GetBegin() == 1);
		Judge.Rest(true);
		CHECK(Judge.GetStep() == 2 && Judge.GetBegin() == 2);
		// Smooth on that step: it stays, and the one that was too slow isn't tried again.
		CHECK(Until(Judge, Of(16.7, 4, 5, 7), 70) < 0);
		Judge.Rest(true);
		CHECK(Judge.GetStep() == 2);
	}
	{
		// A flight in which shaders compiled proves nothing, neither slow nor smooth, unless the graphics chip was the slow one.
		FPaceJudge Judge(5);
		Judge.Remember(2, 1);
		CHECK(Until(Judge, Of(40, 6, 38, 12), 20) > 0 && Judge.GetStep() == 3);
		Judge.Rest(false);
		CHECK(Judge.GetStep() == 2 && Judge.GetBegin() == 2);
		Judge.Remember(2, 1);
		CHECK(Until(Judge, Of(16.7, 4, 5, 7), 70) < 0);
		Judge.Rest(false);
		CHECK(Judge.GetStep() == 2);
	}
	{
		// While the sharpness can still give way, the step waits. Smooth frames never change it.
		FPaceJudge Judge(5);
		Judge.Remember(1, 0);
		CHECK(Until(Judge, Of(40, 6, 8, 38), 30, true) < 0);
		CHECK(Until(Judge, Of(16.7, 6, 8, 15), 60) < 0);
		// The game's own thread: drawing less doesn't help.
		CHECK(Until(Judge, Of(40, 38, 8, 12), 30) < 0);
		// Something outside: nothing is busy and yet it is slow.
		CHECK(Until(Judge, Of(40, 5, 8, 12), 30) < 0);
		CHECK(Judge.GetStep() == 1);
	}
	{
		// One freeze in smooth flight changes nothing.
		FPaceJudge Judge(5);
		Judge.Remember(1, 0);
		for (int I = 0; I < 3000; ++I) CHECK(!Judge.Fly(I % 100 ? Of(16.7, 5, 6, 12) : Of(400, 390, 6, 12), false));
	}
	{
		// Up after a minute with much to spare, one step at a rest, and never beyond the limit.
		FPaceJudge Judge(5);
		Judge.Remember(2, 1);
		const FPaceFrame Light = Of(16.7, 4, 5, 7);
		const auto After = [&](double Seconds) { const bool bSame = Until(Judge, Light, Seconds) < 0; Judge.Rest(true); return bSame ? Judge.GetStep() : -1; };
		CHECK(After(30) == 2);
		CHECK(After(70) == 1 && Judge.GetBegin() == 1);
		CHECK(After(70) == 1);
	}
	{
		// Too slow a step is not tried again.
		FPaceJudge Judge(5);
		Judge.Remember(1, 0);
		CHECK(Until(Judge, Of(16.7, 4, 5, 7), 70) < 0);
		Judge.Rest(true);
		CHECK(Judge.GetStep() == 0);
		CHECK(Until(Judge, Of(30, 4, 5, 28), 20) > 0 && Judge.GetStep() == 1);
		CHECK(Until(Judge, Of(16.7, 4, 5, 7), 70) < 0);
		Judge.Rest(true);
		CHECK(Judge.GetStep() == 1);
	}
	{
		// The player picked one: nothing moves it, however slow, and the rest between flights neither.
		FPaceJudge Judge(5);
		Judge.Remember(1, 1);
		Judge.Hold(0);
		CHECK(Judge.GetStep() == 0 && Judge.IsHeld());
		CHECK(Until(Judge, Of(40, 6, 8, 38), 30) < 0);
		Judge.Rest(true);
		CHECK(Judge.GetStep() == 0);
		// Another pick at once, and then the game may choose again: from where it was before, as if nothing had been flown.
		Judge.Hold(3);
		CHECK(Judge.GetStep() == 3);
		CHECK(Until(Judge, Of(16.7, 4, 5, 7), 70) < 0);
		Judge.Release();
		CHECK(Judge.GetStep() == 1 && Judge.GetBegin() == 1 && !Judge.IsHeld());
		Judge.Rest(true);
		CHECK(Judge.GetStep() == 1);
		CHECK(Until(Judge, Of(40, 6, 8, 38), 20) > 0 && Judge.GetStep() == 2);
		Judge.Hold(99);
		CHECK(Judge.GetStep() == 4);
	}
	{
		// The first window on a real Mac. "Normal" stays near its full sharpness there: at half of it a person was made of blocks.
		const FPaceShare Small = ShareOf(.9, 1.8, 2, 1440, 900);
		CHECK(Small.Whole == 100 && Small.Least > 83 && Small.Least < 84 && Small.Most == 100);
		// On a big screen the best smoothing alone would take most of a frame. It works on fewer pixels, and those are stretched.
		const FPaceShare Wide = ShareOf(.9, 1.8, 2, 3440, 1440);
		CHECK(Wide.Whole > 63 && Wide.Whole < 64);
		// The shares are of what the smoothing works on, so the same number of pixels is drawn as in the small window.
		const auto Drawn = [](double Share, double Whole, double Width, double Height) { return Share * Share * Whole * Whole * Width * Height / 1e14; };
		CHECK(std::abs(Drawn(Wide.Least, Wide.Whole, 3440, 1440) - .9) < 1e-6 && std::abs(Drawn(Wide.Most, Wide.Whole, 3440, 1440) - 1.8) < 1e-6);
		// Never under half, never over the whole, and never the wrong way round.
		const FPaceShare Tiny = ShareOf(.9, 1.8, 2, 640, 360), Huge = ShareOf(.3, .2, 2, 7680, 4320);
		CHECK(Tiny.Least == 100 && Tiny.Most == 100 && Tiny.Whole == 100 && Huge.Whole == 50 && Huge.Least == 50 && Huge.Most == 50);
		// Before there is a window.
		const FPaceShare None = ShareOf(.9, 1.8, 2, 0, 0);
		CHECK(None.Least == 100 && None.Most == 100 && None.Whole == 100);
	}
	{
		// A sharp picture may cost a few frames: 45 a second are not slow yet, 40 are.
		FPaceJudge Judge(5);
		Judge.Remember(1, 1);
		CHECK(Until(Judge, Of(22.2, 5, 8, 21), 60) < 0);
		CHECK(Until(Judge, Of(25, 5, 8, 24), 20) > 0);
	}
	{
		// Clearing memory stops everything for a tenth of a second: when nobody moves, or behind a menu, but not all the time.
		CHECK(!IsTimeToTidy(20, true) && IsTimeToTidy(50, true));
		CHECK(!IsTimeToTidy(200, false));
		// It can't wait for ever.
		CHECK(IsTimeToTidy(301, false));
	}
	{
		// Number 8 on Ty's Mac, over finished land: 35 ms on the chip. That is no close call, so down after two seconds, not four.
		FPaceJudge Judge(5);
		Judge.Remember(1, 1);
		const double First = Until(Judge, Of(36, 5, 8, 35.5), 20);
		CHECK(First > 1.5 && First < 2.5 && Judge.GetStep() == 2);
		// 27 ms is one: that waits for a second look.
		CHECK(Until(Judge, Of(27, 5, 8, 26.5), 20) > 3.5);
	}
	{
		// While shaders compile, the computer's own threads say nothing about the settings. The graphics chip compiles nothing.
		FPaceJudge Judge(5);
		Judge.Remember(1, 1);
		CHECK(Until(Judge, Of(40, 6, 38, 12), 30, false, true) < 0);
		CHECK(Until(Judge, Of(36, 5, 8, 35.5), 20, false, true) > 0 && Judge.GetStep() == 2);
		// What the chip said also counts for the next flight, though something compiled in this one.
		Judge.Rest(false);
		CHECK(Judge.GetStep() == 2 && Judge.GetBegin() == 2);
	}
	{
		// The list of shaders: one a line, its name and a number. Whatever else stands there is no reason to stop.
		const std::vector<FRecipe> Some = ReadRecipes("# command line: who knows\ntype,permutation,permutation_count\nFOneCS,3,8,1,0,41.5\r\n\nFTwoCS,0\nFOneCS,3\nFOneCS,4\nbroken\nFBadCS,-1\nFBadCS,x\n,5\nFLastCS,12");
		CHECK(Some.size() == 4);
		CHECK(Some.size() == 4 && Some[0] == (FRecipe{ "FOneCS", 3 }) && Some[1] == (FRecipe{ "FTwoCS", 0 }) && Some[2] == (FRecipe{ "FOneCS", 4 }) && Some[3] == (FRecipe{ "FLastCS", 12 }));
		// What is written can be read.
		CHECK(ReadRecipes(WriteRecipes(Some)) == Some);
		CHECK(ReadRecipes("").empty() && WriteRecipes({}).empty());
		// This Mac's own list first, and nothing twice.
		const std::vector<FRecipe> Both = JoinRecipes({ { "FOneCS", 4 }, { "FNewCS", 1 } }, Some);
		CHECK(Both.size() == 5 && Both[0].Number == 4 && Both[1].Name == "FNewCS" && Both[2] == Some[0]);
	}
	{
		// What the game has drawn with: the kind of each shader, its number, the kind of mesh and the material, and then everything else as Unreal writes it.
		const FUsed Leaf{ { { { "FVertex", 3, "FNaniteVertexFactory", "/Plug/M_leaves" }, { "FPixel", 0, "", "/Plug/M_leaves" }, {}, {}, {} } }, "<0 1>,2, 3," };
		const FUsed Sun{ { { { "FLightVS", 1, "", "" }, { "FLightPS", 77, "", "" }, {}, {}, {} } }, "x" };
		const FUsed Chip{ { { { "FRasterCS", 12, "", "/Plug/M_leaves" }, {}, {}, {}, {} } }, "" };
		CHECK(Leaf.IsGraphics() && !Chip.IsGraphics());
		CHECK((Leaf.Materials() == std::vector<std::string>{ "/Plug/M_leaves" }) && Sun.Materials().empty());
		// What is written can be read, also with the ends of lines that Windows makes and with what doesn't belong there.
		const std::string Text = WriteUsed({ Leaf, Sun, Chip });
		CHECK((ReadUsed(Text) == std::vector<FUsed>{ Leaf, Sun, Chip }));
		CHECK((ReadUsed("# a note\n\nnonsense\n\t\t\t\n" + WriteUsed({ Sun }) + "FHalf,1\n") == std::vector<FUsed>{ Sun }));
		CHECK(ReadUsed("F,x,,\t\t\t\t\tstate").empty() && ReadUsed("F,-1,,\t\t\t\t\tstate").empty() && ReadUsed(",1,,\t\t\t\t\tstate").empty() && ReadUsed("F,1\t\t\t\t\tstate").empty());
		std::string Windows;
		for (const char One : Text) { if (One == '\n') Windows += '\r'; Windows += One; }
		CHECK(ReadUsed(Windows) == ReadUsed(Text));
		// This computer's own first, nothing twice, and the last ones go if there are too many.
		CHECK((JoinUsed({ Sun }, { Leaf, Sun, Chip }, 9) == std::vector<FUsed>{ Sun, Leaf, Chip }));
		CHECK((JoinUsed({ Sun }, { Leaf, Chip }, 2) == std::vector<FUsed>{ Sun, Leaf }));

		// The state as Unreal writes it. What reads it there stops the game at a number too few, so each part says how many it holds.
		using FParts = std::vector<std::pair<std::string, int>>;
		CHECK((ReadState("<0 1 15>,<0.000000 -2.5>,7,4294967296") == FParts{ { "<0 1 15>", 3 }, { "<0.000000 -2.5>", 2 }, { "7", 1 }, { "4294967296", 1 } }));
		for (const char* const Wrong : { "", "1,,2", "1,2,", "<0 1,2>", "<0 1>2,3", "<>,1", "1 2,3", "x", "<0 x>,1", "1-2", "-", ".", "1e9" }) CHECK(ReadState(Wrong).empty());
	}
	{
		// Nonsense from the settings file.
		FPaceJudge Judge(5);
		Judge.Remember(99, -7);
		CHECK(Judge.GetStep() == 4 && Judge.GetLimit() == 0);
		Judge.Remember(-3, 9);
		CHECK(Judge.GetStep() == 0 && Judge.GetLimit() == 0);
	}
	std::puts(Failed ? "FAILED" : "pace: all good");
	return Failed != 0;
}
