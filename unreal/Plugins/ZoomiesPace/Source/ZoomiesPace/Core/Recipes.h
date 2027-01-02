// Lists of the shaders that a graphics chip needs recipes ("pipelines") for. No Unreal here, so that it can be tested on its own.
#pragma once

#include <algorithm>
#include <charconv>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace ZoomiesPace
{
	/** One of Unreal's own shaders: the name of its kind, and the number of its variant. */
	struct FRecipe
	{
		std::string Name;
		int Number = 0;
		bool operator==(const FRecipe&) const = default;
	};

	/** The first list as it is, and then whatever only the second one has. Nothing twice. */
	inline std::vector<FRecipe> JoinRecipes(const std::vector<FRecipe>& First, const std::vector<FRecipe>& Second)
	{
		std::vector<FRecipe> All;
		std::set<std::pair<std::string, int>> Known;
		for (const std::vector<FRecipe>* const List : { &First, &Second }) for (const FRecipe& One : *List) if (Known.emplace(One.Name, One.Number).second) All.push_back(One);
		return All;
	}

	/** One a line: its name, a comma, its number, and then anything. Lines that aren't like that are left out, as Unreal's own lists begin with some. */
	inline std::vector<FRecipe> ReadRecipes(const std::string& Text)
	{
		std::vector<FRecipe> Read;
		for (size_t At = 0, End = 0; At < Text.size(); At = End + 1)
		{
			End = std::min(Text.find('\n', At), Text.size());
			const std::string Line = Text.substr(At, End - At);
			const size_t Comma = Line.find(',');
			if (Comma == std::string::npos || Comma == 0 || Line[0] == '#') continue;
			int Number = -1;
			if (std::from_chars(Line.data() + Comma + 1, Line.data() + Line.size(), Number).ec != std::errc() || Number < 0) continue;
			Read.push_back({ Line.substr(0, Comma), Number });
		}
		return JoinRecipes(Read, {});
	}

	inline std::string WriteRecipes(const std::vector<FRecipe>& List)
	{
		std::string Text;
		for (const FRecipe& One : List) Text += One.Name + ',' + std::to_string(One.Number) + '\n';
		return Text;
	}
}
