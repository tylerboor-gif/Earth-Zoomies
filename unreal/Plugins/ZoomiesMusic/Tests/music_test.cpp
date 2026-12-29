#include "Jukebox.h"
#include "Tracks.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <set>
#include <string>

using namespace zmusic;

namespace {

int Failed = 0, Passed = 0;
#define CHECK(x) ((x) ? void(Passed++) : void((Failed++, std::printf("FAILED line %d  %s\n", __LINE__, #x))))

/** Stands in for Unreal: loads what is wanted after a while, and remembers what was started when. */
struct Game {
	Jukebox Box;
	double Length = 60, LoadTime = .5, Now = 0, Loading = -1;
	std::set<int> Broken;
	std::vector<int> Started;
	std::vector<double> When;

	explicit Game(int Count, unsigned Seed = 1) : Box(Count, Seed) { Box.SetVolume(true, .5); }

	void Frame(double Seconds)
	{
		Now += Seconds;
		if (Box.Step(Seconds))
		{
			Started.push_back(Box.Track());
			When.push_back(Now);
		}
		const int Track = Box.Wanted();
		if (Track < 0) return;
		if (Loading < 0) Loading = LoadTime;
		Loading -= Seconds;
		if (Loading > 0) return;
		Loading = -1;
		Box.Loaded(Broken.count(Track) ? 0 : Length);
	}
	void Run(double Seconds, double Fps = 60)
	{
		for (int Left = int(std::lround(Seconds * Fps)); Left > 0; Left--) Frame(1 / Fps);
	}
	double Loudness() const { return std::hypot(Box.Gain(0), Box.Gain(1)); }
};

void Order()
{
	for (int Count : { 1, 2, 5, TrackCount })
		for (unsigned Seed = 0; Seed < 200; Seed++)
		{
			Playlist List(Count, Seed);
			for (int Round = 0, Last = -1; Round < 6; Round++)
			{
				std::set<int> Heard;
				for (int Index = 0; Index < Count; Index++)
				{
					const int Track = List.Next();
					if (Round == 0 && Index == 0) CHECK(Track == 0);
					if (Count > 1) CHECK(Track != Last);
					Heard.insert(Last = Track);
				}
				CHECK(int(Heard.size()) == Count && *Heard.begin() == 0 && *Heard.rbegin() == Count - 1);
			}
		}

	// Different games play in a different order.
	std::set<std::vector<int>> Orders;
	for (unsigned Seed = 0; Seed < 50; Seed++)
	{
		Playlist List(TrackCount, Seed);
		std::vector<int> One;
		for (int Index = 0; Index < TrackCount; Index++) One.push_back(List.Next());
		Orders.insert(One);
	}
	CHECK(Orders.size() == 50);

	Playlist List(4, 7);
	List.Remove(0);
	List.Next();
	List.Remove(2);
	for (int Index = 0; Index < 20; Index++) { const int Track = List.Next(); CHECK(Track == 1 || Track == 3); }
	List.Remove(1);
	List.Remove(3);
	CHECK(List.Next() == -1 && List.IsEmpty());
}

void Crossfading()
{
	for (double Fps : { 20.0, 60.0, 144.0 })
	{
		Game G(TrackCount);
		G.Run(600, Fps);
		CHECK(G.Started.size() == 11 && G.Started[0] == 0 && G.When[0] < 1);
		for (size_t Index = 1; Index < G.When.size(); Index++) CHECK(std::fabs(G.When[Index] - G.When[Index - 1] - 56) < .11);
	}

	Game G(3);
	G.Run(10);
	CHECK(std::fabs(G.Loudness() - .3) < 1e-4 && !G.Box.IsRunning(1 - G.Box.Front()));
	while (G.Started.size() < 2) G.Frame(1 / 60.0);
	const int Old = 1 - G.Box.Front();
	double Low = 1, High = 0;
	for (int Index = 0; Index < 118; Index++) { G.Frame(1 / 60.0); Low = std::min(Low, G.Loudness()); High = std::max(High, G.Loudness()); }
	CHECK(std::fabs(G.Box.Gain(0) - G.Box.Gain(1)) < .02); // halfway
	for (int Index = 0; Index < 118; Index++) { G.Frame(1 / 60.0); Low = std::min(Low, G.Loudness()); High = std::max(High, G.Loudness()); }
	CHECK(G.Box.IsRunning(Old) && G.Box.Gain(Old) < .02);
	CHECK(Low > .299 && High < .301);
	G.Run(.2);
	CHECK(!G.Box.IsRunning(Old) && G.Box.Gain(Old) == 0);
}

void Trouble()
{
	Game Skips(5);
	Skips.Broken = { 0, 3 };
	Skips.Run(1200);
	CHECK(Skips.Started.size() > 15);
	CHECK(std::none_of(Skips.Started.begin(), Skips.Started.end(), [](int Track) { return Track == 0 || Track == 3; }));

	Game Silent(3);
	Silent.Broken = { 0, 1, 2 };
	CHECK(!Silent.Box.IsOver());
	Silent.Run(5);
	CHECK(Silent.Box.IsOver() && Silent.Started.empty());
	CHECK(Jukebox(0, 1).IsOver());

	// No sound card: every track stops the moment it starts.
	Game Mute(3);
	for (int Index = 0; Index < 600; Index++) { Mute.Frame(1 / 60.0); if (Mute.Box.Track() >= 0) Mute.Box.Cut(); }
	CHECK(Mute.Box.IsOver() && Mute.Started.size() == 3);

	// One that stops halfway makes way for the next, and is played again another time.
	Game Stops(2);
	Stops.Run(30);
	Stops.Box.Cut();
	Stops.Run(3);
	CHECK(Stops.Started.size() == 2 && std::fabs(Stops.Loudness() - .3) < 1e-4);
	Stops.Run(60);
	CHECK(Stops.Started.size() == 3 && Stops.Started[2] == Stops.Started[0]);

	// A track that loads late starts as soon as it is there.
	Game Late(2);
	Late.LoadTime = 40;
	Late.Run(39);
	CHECK(Late.Started.empty());
	Late.Run(100);
	CHECK(Late.Started.size() == 2);

	// A frame of a minute.
	Game Stuck(4);
	Stuck.Run(20);
	Stuck.Frame(60);
	Stuck.Run(5);
	CHECK(Stuck.Started.size() == 2 && std::fabs(Stuck.Loudness() - .3) < 1e-4);
}

void Switch()
{
	Game G(4);
	G.Run(10);
	G.Box.SetVolume(false, .5);
	G.Run(.1);
	CHECK(!G.Box.IsHalted() && G.Loudness() < .1);
	G.Run(.4);
	CHECK(G.Box.IsHalted());
	G.Run(3600);
	CHECK(G.Started.size() == 1 && G.Box.Track() == 0);
	G.Box.SetVolume(true, 1);
	G.Run(1);
	CHECK(!G.Box.IsHalted() && std::fabs(G.Loudness() - .6) < 1e-4);
	G.Run(44);
	CHECK(G.Started.size() == 1); // went on where it stopped
	G.Run(3);
	CHECK(G.Started.size() == 2);
	G.Box.SetVolume(true, 0);
	G.Run(1);
	CHECK(G.Box.IsHalted());

	// A game that opens with the music off loads nothing.
	Jukebox Off(4, 1);
	Off.SetVolume(false, .5);
	CHECK(!Off.Step(1) && Off.Wanted() == -1 && !Off.IsOver());
}

double After(Ducker& One, double Seconds)
{
	for (int Left = int(std::lround(Seconds * 60)); Left > 0; Left--) One.Step(1 / 60.0);
	return One.Gain();
}

void Ducking()
{
	Ducker Strong;
	Strong.Hit(1);
	CHECK(After(Strong, .1) < .27);
	Strong.Hit(.1); // a soft landing during a boom
	CHECK(After(Strong, .8) < .26);
	CHECK(After(Strong, .3) < .55 && After(Strong, 4) > .99);

	// Nor while it swells in again: the weak one must not hurry it.
	Ducker Alone, Joined;
	Alone.Hit(1);
	Joined.Hit(1);
	After(Alone, 1.1);
	After(Joined, 1.1);
	Joined.Hit(.1);
	for (int Index = 0; Index < 120; Index++) CHECK(After(Joined, 1 / 60.0) <= After(Alone, 1 / 60.0) + 1e-9);

	// A hail of weak ones doesn't hold a boom down for longer.
	Ducker Hail;
	Hail.Hit(1);
	for (int Index = 0; Index < 300; Index++) { Hail.Hit(.2); Hail.Step(1 / 60.0); }
	CHECK(std::fabs(Hail.Gain() - .85) < .01);

	// A strong one takes over from a weak one, a weak one only goes as deep as it should.
	Ducker Weak;
	Weak.Hit(.2);
	CHECK(std::fabs(After(Weak, .3) - .85) < .01);
	Weak.Hit(1);
	CHECK(After(Weak, .15) < .27);

	Ducker Odd;
	Odd.Hit(0);
	Odd.Hit(-1);
	Odd.Hit(std::nan(""));
	CHECK(After(Odd, .5) == 1);
	Odd.Hit(50);
	CHECK(After(Odd, .5) >= .25 && After(Odd, 5) > .99);

	Game G(2);
	G.Run(10);
	G.Box.Duck(1);
	G.Run(.5);
	CHECK(std::fabs(G.Loudness() - .075) < .001);
}

void Water()
{
	Game G(2);
	CHECK(G.Box.Cutoff() == 20000);
	G.Box.SetSubmerged(true);
	G.Run(.05);
	CHECK(G.Box.Cutoff() > 5000);
	G.Run(1);
	CHECK(G.Box.Cutoff() < 400);
	G.Box.SetSubmerged(false);
	G.Run(2);
	CHECK(G.Box.Cutoff() == 20000);
}

void Files(const std::filesystem::path& Plugin)
{
	std::ifstream Page(Plugin / "README.md");
	const std::string Credits((std::istreambuf_iterator<char>(Page)), {});
	std::set<std::string> Names;
	for (const std::string Title : Titles)
	{
		CHECK(Credits.find(Title) != std::string::npos);
		std::string Name = Title;
		Name.erase(std::remove(Name.begin(), Name.end(), ' '), Name.end());
		Names.insert(Name + ".mp3");
	}
	CHECK(TrackCount == 11 && int(Names.size()) == TrackCount);
	std::set<std::string> There;
	for (const auto& File : std::filesystem::directory_iterator(Plugin / "Resources/Music"))
	{
		There.insert(File.path().filename().string());
		CHECK(File.file_size() > 1'000'000 && File.file_size() < 5'000'000);
	}
	CHECK(There == Names);
}

} // namespace

int main(int Count, char** Args)
{
	Order();
	Crossfading();
	Trouble();
	Switch();
	Ducking();
	Water();
	Files(Count > 1 ? Args[1] : "..");
	std::printf("music: %d passed, %d failed\n", Passed, Failed);
	return Failed ? 1 : 0;
}
