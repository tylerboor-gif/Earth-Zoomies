// When to turn the picture down or up. No Unreal here, so that it can be tested on its own.
#pragma once

#include <algorithm>
#include <vector>

namespace ZoomiesPace
{
	/** One frame, in milliseconds. The last four are how long each part worked, without its waiting. */
	struct FPaceFrame { double Whole = 0, Game = 0, Render = 0, Metal = 0, Graphics = 0; };

	/** Which part the others wait for. */
	enum class EPacePart { None, Game, Render, Metal, Graphics };

	/** The frame in the middle, and at the edge of the slowest tenth. */
	class FPaceFrames
	{
	public:
		void Add(const FPaceFrame& Frame) { All.push_back(Frame); Passed += Frame.Whole; }
		void Clear() { All.clear(); Passed = 0; }
		size_t Count() const { return All.size(); }
		double Milliseconds() const { return Passed; }

		double At(double FPaceFrame::*Which, double Share) const
		{
			if (All.empty()) return 0;
			std::vector<double> Sorted;
			Sorted.reserve(All.size());
			for (const FPaceFrame& One : All) Sorted.push_back(One.*Which);
			const size_t I = std::min(Sorted.size() - 1, static_cast<size_t>(Share * static_cast<double>(Sorted.size())));
			std::nth_element(Sorted.begin(), Sorted.begin() + static_cast<std::ptrdiff_t>(I), Sorted.end());
			return Sorted[I];
		}
		double Middle(double FPaceFrame::*Which) const { return At(Which, .5); }
		double Slowest() const { double Most = 0; for (const FPaceFrame& One : All) Most = std::max(Most, One.Whole); return Most; }
		int LongerThan(double Milliseconds) const { return static_cast<int>(std::count_if(All.begin(), All.end(), [=](const FPaceFrame& One) { return One.Whole > Milliseconds; })); }

		/** The part with the most work in the middle frame. */
		EPacePart Busiest(double& Its) const
		{
			const double Game = Middle(&FPaceFrame::Game), Render = Middle(&FPaceFrame::Render), Metal = Middle(&FPaceFrame::Metal), Graphics = Middle(&FPaceFrame::Graphics);
			Its = std::max({ Game, Render, Metal, Graphics });
			if (Its <= 0) return EPacePart::None;
			return Its == Graphics ? EPacePart::Graphics : Its == Render ? EPacePart::Render : Its == Metal ? EPacePart::Metal : EPacePart::Game;
		}

	private:
		std::vector<FPaceFrame> All;
		double Passed = 0;
	};

	/**
	 * Judges two seconds of flying at a time. Down after two slow judgements in a row; up only between flights, after a
	 * minute with much to spare, and never back to a step that was too slow before.
	 */
	class FPaceJudge
	{
	public:
		static constexpr double Window = 2000, Slow = 20, Easy = 10, Proof = 60000;

		explicit FPaceJudge(int InSteps) : Steps(InSteps) {}

		/** From the settings file. Limit is the richest step that may be tried. */
		void Remember(int InStep, int InLimit) { Step = std::clamp(InStep, 0, Steps - 1); Limit = std::clamp(InLimit, 0, Step); }
		int GetStep() const { return Step; }
		int GetLimit() const { return Limit; }
		EPacePart GetReason() const { return Reason; }

		/** What was seen so far says nothing any more: new settings, another place, a pause. */
		void Forget() { Seen.Clear(); InARow = 0; }

		/** bRoom: the picture's sharpness can still give way by itself, so wait for that. True if the step changed. */
		bool Fly(const FPaceFrame& Frame, bool bRoom)
		{
			Seen.Add(Frame);
			if (Seen.Milliseconds() < Window || Seen.Count() < 10) return false;
			const double Whole = Seen.Middle(&FPaceFrame::Whole);
			double Most = 0;
			const EPacePart Part = Seen.Busiest(Most);
			Flown += Seen.Milliseconds();
			if (Most > Easy) Hard += Seen.Milliseconds();
			Seen.Clear();
			// Fewer things to draw don't help the game's own thread, and a frame can also be long because it waits.
			const bool bHelps = Part != EPacePart::Game && Part != EPacePart::None && Most > .6 * Whole;
			if (Whole <= Slow || !bHelps || (Part == EPacePart::Graphics && bRoom)) { InARow = 0; return false; }
			if (++InARow < 2 || Step + 1 >= Steps) return false;
			++Step;
			Limit = Step;
			Reason = Part;
			InARow = 0;
			Flown = Hard = 0;
			return true;
		}

		/** Between two flights. True if there is so much to spare that the picture may be richer. */
		bool Rest()
		{
			Forget();
			const bool bEasy = Flown >= Proof && Hard < .02 * Flown && Step > Limit;
			Flown = Hard = 0;
			if (!bEasy) return false;
			--Step;
			Reason = EPacePart::None;
			return true;
		}

	private:
		FPaceFrames Seen;
		int Steps, Step = 0, Limit = 0, InARow = 0;
		double Flown = 0, Hard = 0;
		EPacePart Reason = EPacePart::None;
	};
}
