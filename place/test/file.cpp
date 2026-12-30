// Reads the answers of host.cpp the way the game does, and checks that they make sense.
#include "../../unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceFile.h"

#include <cmath>
#include <fstream>
#include <iostream>
#include <iterator>
#include <set>

using namespace ZoomiesPlace;

int main(int Count, char** Words)
{
	int Wrong = 0;
	const auto Check = [&Wrong](bool bRight, const std::string& What) { if (!bRight) Wrong++, std::cout << "WRONG: " << What << "\n"; };
	for (int I = 1; I < Count; I++)
	{
		std::ifstream In(Words[I], std::ios::binary);
		auto File = std::make_shared<const std::vector<uint8_t>>(std::istreambuf_iterator<char>(In), std::istreambuf_iterator<char>());
		FPlace Place;
		Check(ReadPlace(File, Place), "the file is whole");
		size_t Triangles = 0, Turned = 0, Loose = 0;
		for (const auto* List : { &Place.Far, &Place.Middle, &Place.Near, &Place.Roads, &Place.Things, &Place.Land, &Place.TreeModels }) for (const FMeshView& Mesh : *List)
		{
			Triangles += Mesh.Indices / 3;
			for (uint32_t K = 0; K < Mesh.Indices; K += 3)
			{
				const float* P[3];
				for (int C = 0; C < 3; C++) P[C] = Mesh.Position + Mesh.Index[K + C] * 3;
				const int8_t* N = Mesh.Normal + Mesh.Index[K] * 4;
				float U[3], V[3];
				for (int C = 0; C < 3; C++) U[C] = P[1][C] - P[0][C], V[C] = P[2][C] - P[0][C];
				const float Facing = (U[1] * V[2] - U[2] * V[1]) * N[0] + (U[2] * V[0] - U[0] * V[2]) * N[1] + (U[0] * V[1] - U[1] * V[0]) * N[2];
				if (Facing < 0) Turned++;
				for (const float* One : P) if (!std::isfinite(One[0] + One[1] + One[2]) || (Place.Wide > 0 && std::abs(One[0]) > Place.Wide)) Loose++;
			}
		}
		for (size_t K = 0; K + 8 <= Place.Trees.Count; K += 8)
		{
			const float* const T = Place.Trees.Data + K;
			Check(std::isfinite(T[0] + T[1] + T[2]) && T[3] > .1f && T[3] < 103 && T[4] >= 0 && T[4] < 16, "tree " + std::to_string(K / 8));
		}
		Check(Place.TreeModels.empty() || Place.TreeModels.size() == 48, "every kind of tree has three forms");
		std::set<uint64_t> Keys;
		for (size_t K = 0; K < Place.BuildingCount; K++)
		{
			const FBuilding& One = Place.Buildings[K];
			Keys.insert(One.Key);
			Check(One.Roof > One.Floor - .01f && One.Block < 64 && One.FirstLoop + One.Loops <= Place.LoopCount, "building " + std::to_string(K));
			for (uint32_t L = One.FirstLoop; L < One.FirstLoop + One.Loops; L++) Check((Place.Loops[L * 2] + Place.Loops[L * 2 + 1]) * 2 <= Place.Points.Count, "footprint");
		}
		Check(Keys.size() == Place.BuildingCount, "every building has a key of its own");
		Check(!Turned, "triangles face the way of their normals: " + std::to_string(Turned));
		Check(!Loose, "corners lie in the tile: " + std::to_string(Loose));
		for (const FMeshView& Land : Place.Land) for (uint32_t K = 0; K < Place.GroundSize * Place.GroundSize; K++)
		{
			const float* const P = Land.Position + K * 3;
			if (std::abs(P[2] - Place.GroundAt(P[0], P[1])) > .02f) { Check(false, "the drawn ground is where the houses stand"); break; }
		}
		if (Place.BuildingCount) Check(std::abs(Place.Wide - Place.High) < Place.Wide * .02, "a tile is nearly square");
		std::cout << Words[I] << ": " << Place.BuildingCount << " buildings, " << Triangles << " triangles, " << Place.Wires.Count / 6 << " wires, " << Place.Trees.Count / 8 << " trees, ground " << Place.GroundAt(0, 0) << " m, " << Place.Wide << " by " << Place.High << " m\n";
	}
	std::cout << (Wrong ? "FAILED\n" : "all right\n");
	return Wrong ? 1 : 0;
}
