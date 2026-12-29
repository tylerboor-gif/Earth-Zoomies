#pragma once
// Which track plays, when the next one starts and how loud each is. Plain C++, no Unreal, so it can
// be tested anywhere: see Tests/. The browser game's src/flyer/music.js behaves the same way.
#include <random>
#include <vector>

namespace zmusic {

inline constexpr double Crossfade = 4;  // seconds
inline constexpr double LoadAhead = 25; // seconds before a track ends

/** Every track once a round, in chance order, and never the same one twice in a row. */
class Playlist {
public:
	/** Track 0 opens the first round. */
	Playlist(int Count, unsigned Seed);
	/** -1 when there are no tracks left. */
	int Next();
	/** Never play this one again. */
	void Remove(int Track);
	bool IsEmpty() const { return Tracks.empty(); }

private:
	std::vector<int> Tracks;
	std::vector<int> Queue; // played from the back
	int Last = -1;
	std::mt19937 Dice;
};

/** Steps back for something loud, then swells in again. */
class Ducker {
public:
	/** From 0 to 1. A weak one never lifts the music out of a stronger one. */
	void Hit(double Strength);
	void Step(double Seconds);
	double Gain() const { return Now; }

private:
	struct Hold { double Floor, Left; };
	std::vector<Hold> Holds;
	double Now = 1;
};

/** The player: two decks that take turns. */
class Jukebox {
public:
	Jukebox(int Count, unsigned Seed) : List(Count, Seed) {}

	void SetVolume(bool bOn, double Volume);
	void SetSubmerged(bool bUnder) { bSubmerged = bUnder; }
	void Duck(double Strength) { Ducked.Hit(Strength); }

	/** The track to load now, or -1. Goes on naming it until Loaded is called. */
	int Wanted();
	/** The wanted track is ready and this many seconds long, or 0 if it can't be played. */
	void Loaded(double Seconds);
	/** Moves time on. True if the loaded track has to start now, on deck Front(). */
	bool Step(double Seconds);
	/** The front deck fell silent before its time. */
	void Cut();
	/** This track isn't there. */
	void Remove(int Track) { List.Remove(Track); }

	/** Nothing plays and nothing ever will. */
	bool IsOver() const { return List.IsEmpty() && TimeLeft() <= 0 && Ready <= 0; }
	/** Nobody hears it, so both decks stand still. */
	bool IsHalted() const { return Target <= 0 && Master < .001; }

	int Front() const { return At; }
	/** The track on the front deck, or -1. */
	int Track() const { return Decks[At].bRunning ? Decks[At].Track : -1; }
	bool IsRunning(int Deck) const { return Decks[Deck].bRunning; }
	/** How loud a deck is now, everything included. */
	double Gain(int Deck) const;
	/** Where the highs are cut, in hertz. */
	double Cutoff() const { return Muffle; }

private:
	struct Platter {
		int Track = -1;
		bool bRunning = false;
		double Left = 0;   // seconds until it ends
		double Played = 0;
		double Fade = 0;   // 0 silent, 1 full
		double Change = 0; // of the fade, per second
	};
	double TimeLeft() const { return Decks[At].bRunning ? Decks[At].Left : 0; }

	Playlist List;
	Ducker Ducked;
	Platter Decks[2];
	int At = 0;
	int Next = -1;
	double Ready = 0; // length of the next track once it has loaded
	double Target = 0;
	double Master = 0;
	bool bSubmerged = false;
	double Muffle = 20000;
};

} // namespace zmusic
