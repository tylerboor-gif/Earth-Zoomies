#include "Jukebox.h"

#include <algorithm>
#include <cmath>
#include <utility>

namespace zmusic {
namespace {

// With the volume at .5 the music measures -30 LUFS, because every track is at -20.
constexpr double Level = .6;
constexpr double OpenAir = 20000; // hertz. Unreal skips its filter up here
// The browser game cuts at 700, but Unreal's filter is half as steep.
constexpr double Underwater = 350;

/** Closes two thirds of the gap in Pace seconds, at any frame rate. */
double Glide(double From, double To, double Seconds, double Pace)
{
	return To + (From - To) * std::exp(-Seconds / Pace);
}

} // namespace

Playlist::Playlist(int Count, unsigned Seed) : Dice(Seed)
{
	for (int Track = 0; Track < Count; Track++) Tracks.push_back(Track);
}

int Playlist::Next()
{
	if (Tracks.empty()) return -1;
	if (Queue.empty())
	{
		Queue = Tracks;
		std::shuffle(Queue.begin(), Queue.end(), Dice);
		if (Last < 0)
		{
			const auto Favorite = std::find(Queue.begin(), Queue.end(), 0);
			if (Favorite != Queue.end()) std::swap(*Favorite, Queue.back());
		}
		else if (Queue.back() == Last) std::swap(Queue.front(), Queue.back());
	}
	Last = Queue.back();
	Queue.pop_back();
	return Last;
}

void Playlist::Remove(int Track)
{
	Tracks.erase(std::remove(Tracks.begin(), Tracks.end(), Track), Tracks.end());
	Queue.erase(std::remove(Queue.begin(), Queue.end(), Track), Queue.end());
}

void Ducker::Hit(double Strength)
{
	if (!(Strength > 0)) return;
	Strength = std::min(Strength, 1.0);
	const Hold New{ 1 - .75 * Strength, .5 + .5 * Strength };
	// Only what is deeper or lasts longer than the others counts, so a hail of hits stays a short list.
	for (const Hold& Old : Holds) if (Old.Floor <= New.Floor && Old.Left >= New.Left) return;
	Holds.erase(std::remove_if(Holds.begin(), Holds.end(), [&New](const Hold& Old)
	{
		return Old.Floor >= New.Floor && Old.Left <= New.Left;
	}), Holds.end());
	Holds.push_back(New);
}

void Ducker::Step(double Seconds)
{
	double Floor = 1;
	for (Hold& Each : Holds)
	{
		Floor = std::min(Floor, Each.Floor);
		Each.Left -= Seconds;
	}
	Holds.erase(std::remove_if(Holds.begin(), Holds.end(), [](const Hold& Each) { return Each.Left <= 0; }), Holds.end());
	Now = Glide(Now, Floor, Seconds, Floor < Now ? .025 : .7);
}

void Jukebox::SetVolume(bool bOn, double Volume)
{
	Target = bOn ? std::clamp(Volume, 0.0, 1.0) * Level : 0;
}

int Jukebox::Wanted()
{
	if (IsHalted() || Ready > 0 || TimeLeft() > LoadAhead) return -1;
	if (Next < 0) Next = List.Next();
	return Next;
}

void Jukebox::Loaded(double Seconds)
{
	if (Seconds > 0)
	{
		Ready = Seconds;
		return;
	}
	List.Remove(Next);
	Next = -1;
}

bool Jukebox::Step(double Seconds)
{
	Ducked.Step(Seconds);
	Muffle = Glide(Muffle, bSubmerged ? Underwater : OpenAir, Seconds, .14);
	if (!bSubmerged && Muffle > OpenAir - 1) Muffle = OpenAir;
	Master = Glide(Master, Target, Seconds, .05);
	if (IsHalted()) return false;

	for (Platter& Each : Decks)
	{
		Each.Left -= Seconds;
		Each.Played += Seconds;
		Each.Fade = std::clamp(Each.Fade + Each.Change * Seconds, 0.0, 1.0);
		if (Each.Left <= 0 || (Each.Change < 0 && Each.Fade <= 0)) Each.bRunning = false;
	}
	if (Ready <= 0 || TimeLeft() > Crossfade) return false;

	// After silence, or if it loaded late, it comes in sooner.
	const double Time = std::clamp(TimeLeft(), 1.0, Crossfade);
	Decks[At].Change = -1 / Time;
	At = 1 - At;
	Decks[At] = Platter{ Next, true, Ready, 0, 0, 1 / Time };
	Next = -1;
	Ready = 0;
	return true;
}

void Jukebox::Cut()
{
	// One that stops at once would do so again.
	if (Decks[At].Played < 1) List.Remove(Decks[At].Track);
	Decks[At].bRunning = false;
}

double Jukebox::Gain(int Deck) const
{
	// Sine out and cosine in: together two different tracks stay equally loud all the way.
	return Decks[Deck].bRunning ? Master * Ducked.Gain() * std::sin(Decks[Deck].Fade * 1.5707963267948966) : 0;
}

} // namespace zmusic
