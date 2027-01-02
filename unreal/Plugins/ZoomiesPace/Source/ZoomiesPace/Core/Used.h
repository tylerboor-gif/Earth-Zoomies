// What the game has drawn with, in words that mean the same on every computer. No Unreal here, so that it can be tested on its own.
#pragma once

#include <algorithm>
#include <array>
#include <charconv>
#include <set>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace ZoomiesPace
{
	/** One shader: the name of its kind, the number of its variant, the kind of mesh it is for and the material it belongs to. Either of the last two may be empty. */
	struct FShaderName
	{
		std::string Kind;
		int Number = 0;
		std::string Corners, Material;
		bool operator==(const FShaderName&) const = default;
	};

	/** One pipeline: its shaders, and everything else about it as Unreal writes it. */
	struct FUsed
	{
		/** For corners, points, meshes, groups of meshes and shapes. Or only the first, and that works without drawing. */
		std::array<FShaderName, 5> Shaders;
		std::string State;
		bool operator==(const FUsed&) const = default;
		bool IsGraphics() const { return !State.empty(); }

		/** Each one once. */
		std::vector<std::string> Materials() const
		{
			std::vector<std::string> All;
			for (const FShaderName& One : Shaders) if (!One.Material.empty() && std::find(All.begin(), All.end(), One.Material) == All.end()) All.push_back(One.Material);
			return All;
		}
	};

	namespace Lines
	{
		/** Up to the next mark, which goes too. False: there is no mark any more. */
		inline bool Cut(std::string_view& Rest, char Mark, std::string_view& Piece)
		{
			const size_t At = Rest.find(Mark);
			if (At == std::string_view::npos) return false;
			Piece = Rest.substr(0, At);
			Rest.remove_prefix(At + 1);
			return true;
		}

		inline std::string Write(const FUsed& Used)
		{
			std::string Line;
			for (const FShaderName& One : Used.Shaders)
			{
				if (!One.Kind.empty()) Line += One.Kind + ',' + std::to_string(One.Number) + ',' + One.Corners + ',' + One.Material;
				Line += '\t';
			}
			return Line + Used.State;
		}

		inline bool Read(std::string_view Line, FUsed& Used)
		{
			bool bAny = false;
			for (FShaderName& One : Used.Shaders)
			{
				std::string_view Words, Kind, Number, Corners;
				if (!Cut(Line, '\t', Words)) return false;
				if (Words.empty()) continue;
				if (!Cut(Words, ',', Kind) || !Cut(Words, ',', Number) || !Cut(Words, ',', Corners) || Kind.empty()) return false;
				if (std::from_chars(Number.data(), Number.data() + Number.size(), One.Number).ec != std::errc() || One.Number < 0) return false;
				One.Kind = Kind;
				One.Corners = Corners;
				One.Material = Words;
				bAny = true;
			}
			Used.State = Line;
			return bAny;
		}
	}

	/** The parts of a state between its commas, and how many numbers each one is: "<0 1>,2" is "<0 1>" with two and "2" with one. Nothing at all when anything in it is no number. */
	inline std::vector<std::pair<std::string, int>> ReadState(std::string_view State)
	{
		const auto IsNumber = [](std::string_view Word)
		{
			if (!Word.empty() && Word[0] == '-') Word.remove_prefix(1);
			const auto IsDigit = [](char One) { return One >= '0' && One <= '9'; };
			return !Word.empty() && IsDigit(Word.front()) && IsDigit(Word.back()) && std::count(Word.begin(), Word.end(), '.') <= 1
				&& std::all_of(Word.begin(), Word.end(), [&](char One) { return One == '.' || IsDigit(One); });
		};
		std::vector<std::pair<std::string, int>> All;
		const std::string Whole = std::string(State) + ',';
		std::string_view Rest = Whole, Part, Word;
		while (Lines::Cut(Rest, ',', Part))
		{
			std::string Words(Part);
			const bool bGroup = Words.size() > 2 && Words.front() == '<' && Words.back() == '>';
			if (bGroup) Words = Words.substr(1, Words.size() - 2);
			Words += ' ';
			int Count = 0;
			for (std::string_view Left = Words; Lines::Cut(Left, ' ', Word); ++Count) if (!IsNumber(Word)) return {};
			if (!bGroup && Count != 1) return {};
			All.emplace_back(Part, Count);
		}
		return All;
	}

	/** The first list as it is, and then whatever only the second one has. Nothing twice, and not more than that many. */
	inline std::vector<FUsed> JoinUsed(const std::vector<FUsed>& First, const std::vector<FUsed>& Second, size_t Most)
	{
		std::vector<FUsed> All;
		std::set<std::string> Known;
		for (const std::vector<FUsed>* const List : { &First, &Second }) for (const FUsed& One : *List) if (All.size() < Most && Known.insert(Lines::Write(One)).second) All.push_back(One);
		return All;
	}

	/** One a line. Lines that aren't like that are left out. */
	inline std::vector<FUsed> ReadUsed(const std::string& Text)
	{
		std::vector<FUsed> Read;
		for (size_t At = 0, End = 0; At < Text.size(); At = End + 1)
		{
			End = std::min(Text.find('\n', At), Text.size());
			std::string_view Line(Text.data() + At, End - At);
			if (!Line.empty() && Line.back() == '\r') Line.remove_suffix(1);
			FUsed One;
			if (!Line.empty() && Line[0] != '#' && Lines::Read(Line, One)) Read.push_back(std::move(One));
		}
		return Read;
	}

	inline std::string WriteUsed(const std::vector<FUsed>& List)
	{
		std::string Text;
		for (const FUsed& One : List) Text += Lines::Write(One) + '\n';
		return Text;
	}
}
