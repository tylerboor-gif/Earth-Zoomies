#include "PlainWebP.h"

#include <algorithm>
#include <cstdlib>
#include <cstring>

namespace ZoomiesTerrain
{
	namespace
	{
		constexpr int MostPixels = 4096;
		constexpr int LongestCode = 15;
		constexpr int QuickBits = 8;

		class FBits
		{
		public:
			FBits(const std::uint8_t* InBytes, std::size_t InSize) : Bytes(InBytes), Size(InSize) {}

			/** The next bits, lowest first, without taking them. Past the end come zeros. */
			std::uint32_t Peek(int Count)
			{
				while (Held < Count)
				{
					if (At < Size) Store |= std::uint64_t(Bytes[At]) << Held;
					++At;
					Held += 8;
				}
				return std::uint32_t(Store & ((std::uint64_t(1) << Count) - 1));
			}
			void Skip(int Count) { Store >>= Count; Held -= Count; }
			std::uint32_t Read(int Count)
			{
				if (!Count) return 0;
				const std::uint32_t Value = Peek(Count);
				Skip(Count);
				return Value;
			}
			/** Whether more was taken than there is. */
			bool IsOver() const { return At > Size && (At - Size) * 8 > std::size_t(Held); }

		private:
			const std::uint8_t* Bytes;
			std::size_t Size, At = 0;
			std::uint64_t Store = 0;
			int Held = 0;
		};

		/** A prefix code. Short ones are looked up, long ones counted through. */
		class FCode
		{
		public:
			bool Make(const std::vector<std::uint8_t>& Lengths)
			{
				std::fill(std::begin(Count), std::end(Count), 0);
				int Used = 0, Last = 0;
				for (std::size_t Symbol = 0; Symbol < Lengths.size(); ++Symbol)
				{
					if (!Lengths[Symbol]) continue;
					++Count[Lengths[Symbol]];
					++Used;
					Last = int(Symbol);
				}
				if (!Used) return false;
				bSingle = Used == 1;
				if (bSingle) { Single = Last; return true; }
				int Left = 1;
				for (int Length = 1; Length <= LongestCode; ++Length)
				{
					Left = Left * 2 - Count[Length];
					if (Left < 0) return false;
				}
				if (Left) return false;
				int Offset[LongestCode + 2] = {};
				for (int Length = 1; Length <= LongestCode; ++Length) Offset[Length + 1] = Offset[Length] + Count[Length];
				Symbols.resize(Used);
				for (std::size_t Symbol = 0; Symbol < Lengths.size(); ++Symbol)
				{
					if (Lengths[Symbol]) Symbols[Offset[Lengths[Symbol]]++] = std::uint16_t(Symbol);
				}
				// The codes stand in the file with their first bit lowest.
				std::fill(std::begin(Quick), std::end(Quick), FQuick());
				int Code = 0, Index = 0;
				for (int Length = 1; Length <= QuickBits; ++Length)
				{
					for (int K = 0; K < Count[Length]; ++K, ++Code, ++Index)
					{
						int Turned = 0;
						for (int Bit = 0; Bit < Length; ++Bit) if (Code >> Bit & 1) Turned |= 1 << (Length - 1 - Bit);
						for (int Slot = Turned; Slot < 1 << QuickBits; Slot += 1 << Length) Quick[Slot] = { Symbols[Index], std::uint16_t(Length) };
					}
					Code <<= 1;
				}
				return true;
			}

			int Read(FBits& Bits) const
			{
				if (bSingle) return Single;
				std::uint32_t Next = Bits.Peek(LongestCode);
				const FQuick& Fast = Quick[Next & ((1 << QuickBits) - 1)];
				if (Fast.Length) { Bits.Skip(Fast.Length); return Fast.Symbol; }
				int Code = 0, First = 0, Index = 0;
				for (int Length = 1; Length <= LongestCode; ++Length, Next >>= 1)
				{
					Code |= int(Next & 1);
					if (Code - First < Count[Length])
					{
						Bits.Skip(Length);
						return Symbols[Index + Code - First];
					}
					Index += Count[Length];
					First = (First + Count[Length]) << 1;
					Code <<= 1;
				}
				Bits.Skip(LongestCode);
				return 0; // can't be: Make saw that the code is complete
			}

		private:
			struct FQuick { std::uint16_t Symbol = 0, Length = 0; };
			FQuick Quick[1 << QuickBits];
			int Count[LongestCode + 1] = {};
			std::vector<std::uint16_t> Symbols;
			bool bSingle = false;
			int Single = 0;
		};

		/** Green with lengths and remembered colours, red, blue, alpha, distance. */
		struct FGroup { FCode Codes[5]; };

		bool ReadCode(FBits& Bits, int Alphabet, FCode& Out)
		{
			std::vector<std::uint8_t> Lengths(Alphabet, 0);
			if (Bits.Read(1))
			{
				const bool bTwo = Bits.Read(1) != 0;
				const int First = int(Bits.Read(Bits.Read(1) ? 8 : 1)), Second = bTwo ? int(Bits.Read(8)) : First;
				if (First >= Alphabet || Second >= Alphabet) return false;
				Lengths[First] = Lengths[Second] = 1;
				return Out.Make(Lengths);
			}
			static constexpr int Order[19] = { 17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 };
			std::vector<std::uint8_t> Short(19, 0);
			const int Given = 4 + int(Bits.Read(4));
			for (int K = 0; K < Given; ++K) Short[Order[K]] = std::uint8_t(Bits.Read(3));
			FCode Code;
			if (!Code.Make(Short)) return false;
			int Most = Alphabet;
			if (Bits.Read(1))
			{
				const int Wide = 2 + 2 * int(Bits.Read(3));
				Most = 2 + int(Bits.Read(Wide));
				if (Most > Alphabet) return false;
			}
			int Before = 8;
			for (int Symbol = 0; Symbol < Alphabet && Most-- > 0;)
			{
				const int What = Code.Read(Bits);
				if (What < 16)
				{
					Lengths[Symbol++] = std::uint8_t(What);
					if (What) Before = What;
					continue;
				}
				const int Times = What == 16 ? 3 + int(Bits.Read(2)) : What == 17 ? 3 + int(Bits.Read(3)) : 11 + int(Bits.Read(7));
				if (Symbol + Times > Alphabet) return false;
				if (What == 16) std::fill_n(Lengths.begin() + Symbol, Times, std::uint8_t(Before));
				Symbol += Times;
			}
			return !Bits.IsOver() && Out.Make(Lengths);
		}

		/** Lengths and distances: a few sizes, and bits that say which within. */
		int ReadAmount(FBits& Bits, int Prefix)
		{
			if (Prefix < 4) return Prefix + 1;
			const int Extra = (Prefix - 2) >> 1;
			return ((2 + (Prefix & 1)) << Extra) + int(Bits.Read(Extra)) + 1;
		}

		/** The first 120 distances mean pixels close by, above and beside. */
		int DistanceOf(int Code, int Width)
		{
			static constexpr signed char Near[120][2] = {
				{ 0, 1 }, { 1, 0 }, { 1, 1 }, { -1, 1 }, { 0, 2 }, { 2, 0 }, { 1, 2 }, { -1, 2 }, { 2, 1 }, { -2, 1 }, { 2, 2 }, { -2, 2 }, { 0, 3 }, { 3, 0 }, { 1, 3 }, { -1, 3 },
				{ 3, 1 }, { -3, 1 }, { 2, 3 }, { -2, 3 }, { 3, 2 }, { -3, 2 }, { 0, 4 }, { 4, 0 }, { 1, 4 }, { -1, 4 }, { 4, 1 }, { -4, 1 }, { 3, 3 }, { -3, 3 }, { 2, 4 }, { -2, 4 },
				{ 4, 2 }, { -4, 2 }, { 0, 5 }, { 3, 4 }, { -3, 4 }, { 4, 3 }, { -4, 3 }, { 5, 0 }, { 1, 5 }, { -1, 5 }, { 5, 1 }, { -5, 1 }, { 2, 5 }, { -2, 5 }, { 5, 2 }, { -5, 2 },
				{ 4, 4 }, { -4, 4 }, { 3, 5 }, { -3, 5 }, { 5, 3 }, { -5, 3 }, { 0, 6 }, { 6, 0 }, { 1, 6 }, { -1, 6 }, { 6, 1 }, { -6, 1 }, { 2, 6 }, { -2, 6 }, { 6, 2 }, { -6, 2 },
				{ 4, 5 }, { -4, 5 }, { 5, 4 }, { -5, 4 }, { 3, 6 }, { -3, 6 }, { 6, 3 }, { -6, 3 }, { 0, 7 }, { 7, 0 }, { 1, 7 }, { -1, 7 }, { 5, 5 }, { -5, 5 }, { 7, 1 }, { -7, 1 },
				{ 4, 6 }, { -4, 6 }, { 6, 4 }, { -6, 4 }, { 2, 7 }, { -2, 7 }, { 7, 2 }, { -7, 2 }, { 3, 7 }, { -3, 7 }, { 7, 3 }, { -7, 3 }, { 5, 6 }, { -5, 6 }, { 6, 5 }, { -6, 5 },
				{ 8, 0 }, { 4, 7 }, { -4, 7 }, { 7, 4 }, { -7, 4 }, { 8, 1 }, { 8, 2 }, { 6, 6 }, { -6, 6 }, { 8, 3 }, { 5, 7 }, { -5, 7 }, { 7, 5 }, { -7, 5 }, { 8, 4 }, { 6, 7 },
				{ -6, 7 }, { 7, 6 }, { -7, 6 }, { 8, 5 }, { 7, 7 }, { -7, 7 }, { 8, 6 }, { 8, 7 } };
			if (Code > 120) return Code - 120;
			return std::max(1, Near[Code - 1][0] + Near[Code - 1][1] * Width);
		}

		int Blocks(int Pixels, int Bits) { return (Pixels + (1 << Bits) - 1) >> Bits; }

		/** One picture out of the file: the whole one, or a small one that says how to read it. */
		bool ReadImage(FBits& Bits, int Width, int Height, bool bWhole, std::vector<std::uint32_t>& Out)
		{
			int MemoryBits = 0;
			if (Bits.Read(1))
			{
				MemoryBits = int(Bits.Read(4));
				if (MemoryBits < 1 || MemoryBits > 11) return false;
			}
			std::vector<std::uint32_t> Memory(MemoryBits ? std::size_t(1) << MemoryBits : 0, 0);
			const auto SlotOf = [MemoryBits](std::uint32_t Colour) { return (Colour * 0x1e35a7bdu) >> (32 - MemoryBits); };

			std::vector<std::uint32_t> Which;
			int BlockBits = 0, Across = 0, Groups = 1;
			if (bWhole && Bits.Read(1))
			{
				BlockBits = 2 + int(Bits.Read(3));
				Across = Blocks(Width, BlockBits);
				if (!ReadImage(Bits, Across, Blocks(Height, BlockBits), false, Which)) return false;
				for (std::uint32_t& One : Which)
				{
					One = One >> 8 & 0xffff;
					Groups = std::max(Groups, int(One) + 1);
				}
				if (std::size_t(Groups) > Which.size()) return false;
			}
			std::vector<FGroup> All(Groups);
			for (FGroup& Group : All)
			{
				const int Alphabets[5] = { 256 + 24 + int(Memory.size()), 256, 256, 256, 40 };
				for (int K = 0; K < 5; ++K) if (!ReadCode(Bits, Alphabets[K], Group.Codes[K])) return false;
			}

			const std::size_t Total = std::size_t(Width) * Height;
			Out.assign(Total, 0);
			std::size_t At = 0;
			int X = 0, Y = 0;
			while (At < Total)
			{
				const FGroup& Group = Which.empty() ? All[0] : All[Which[std::size_t(Y >> BlockBits) * Across + (X >> BlockBits)]];
				const int Green = Group.Codes[0].Read(Bits);
				if (Green >= 256 && Green < 256 + 24)
				{
					const int Length = ReadAmount(Bits, Green - 256);
					const int Back = DistanceOf(ReadAmount(Bits, Group.Codes[4].Read(Bits)), Width);
					if (std::size_t(Back) > At || At + Length > Total || Bits.IsOver()) return false;
					for (int K = 0; K < Length; ++K, ++At)
					{
						Out[At] = Out[At - Back];
						if (MemoryBits) Memory[SlotOf(Out[At])] = Out[At];
					}
					X += Length;
					while (X >= Width) { X -= Width; ++Y; }
					continue;
				}
				std::uint32_t Colour;
				if (Green < 256)
				{
					const std::uint32_t Red = Group.Codes[1].Read(Bits), Blue = Group.Codes[2].Read(Bits), Alpha = Group.Codes[3].Read(Bits);
					Colour = Alpha << 24 | Red << 16 | std::uint32_t(Green) << 8 | Blue;
					if (MemoryBits) Memory[SlotOf(Colour)] = Colour;
				}
				else Colour = Memory[Green - 256 - 24];
				Out[At++] = Colour;
				if (++X == Width) { X = 0; ++Y; if (Bits.IsOver()) return false; }
			}
			return !Bits.IsOver();
		}

		std::uint32_t Sum(std::uint32_t A, std::uint32_t B)
		{
			return (((A & 0xff00ff00u) + (B & 0xff00ff00u)) & 0xff00ff00u) | (((A & 0x00ff00ffu) + (B & 0x00ff00ffu)) & 0x00ff00ffu);
		}
		std::uint32_t Half(std::uint32_t A, std::uint32_t B) { return (((A ^ B) & 0xfefefefeu) >> 1) + (A & B); }
		int Part(std::uint32_t Colour, int Shift) { return int(Colour >> Shift & 255); }

		std::uint32_t Chosen(std::uint32_t Left, std::uint32_t Top, std::uint32_t Corner)
		{
			int ToLeft = 0, ToTop = 0;
			for (int Shift = 0; Shift < 32; Shift += 8)
			{
				ToLeft += std::abs(Part(Top, Shift) - Part(Corner, Shift));
				ToTop += std::abs(Part(Left, Shift) - Part(Corner, Shift));
			}
			return ToLeft < ToTop ? Left : Top;
		}
		template <typename F> std::uint32_t Each(F&& Value)
		{
			std::uint32_t Result = 0;
			for (int Shift = 0; Shift < 32; Shift += 8) Result |= std::uint32_t(std::clamp(Value(Shift), 0, 255)) << Shift;
			return Result;
		}

		std::uint32_t Guess(int Mode, std::uint32_t L, std::uint32_t T, std::uint32_t TR, std::uint32_t TL)
		{
			switch (Mode)
			{
			case 1: return L;
			case 2: return T;
			case 3: return TR;
			case 4: return TL;
			case 5: return Half(Half(L, TR), T);
			case 6: return Half(L, TL);
			case 7: return Half(L, T);
			case 8: return Half(TL, T);
			case 9: return Half(T, TR);
			case 10: return Half(Half(L, TL), Half(T, TR));
			case 11: return Chosen(L, T, TL);
			case 12: return Each([=](int S) { return Part(L, S) + Part(T, S) - Part(TL, S); });
			case 13:
			{
				const std::uint32_t Middle = Half(L, T);
				return Each([=](int S) { return Part(Middle, S) + (Part(Middle, S) - Part(TL, S)) / 2; });
			}
			default: return 0xff000000u;
			}
		}

		struct FChange { int Kind = 0, Bits = 0, Width = 0; std::vector<std::uint32_t> Data; };

		void Undo(const FChange& Change, int Width, int Height, std::vector<std::uint32_t>& Pixels)
		{
			if (Change.Kind == 0)
			{
				const int Across = Blocks(Width, Change.Bits);
				for (int Y = 0; Y < Height; ++Y)
				{
					std::uint32_t* Row = &Pixels[std::size_t(Y) * Width];
					const std::uint32_t* Above = Y ? Row - Width : nullptr;
					for (int X = 0; X < Width; ++X)
					{
						std::uint32_t Before;
						if (!Y) Before = X ? Row[X - 1] : 0xff000000u;
						else if (!X) Before = Above[0];
						// The one above to the right of the last pixel is the first of this row, as the format wants it.
						else Before = Guess(int(Change.Data[std::size_t(Y >> Change.Bits) * Across + (X >> Change.Bits)] >> 8 & 15), Row[X - 1], Above[X], Above[X + 1], Above[X - 1]);
						Row[X] = Sum(Row[X], Before);
					}
				}
			}
			else if (Change.Kind == 1)
			{
				const int Across = Blocks(Width, Change.Bits);
				const auto Share = [](int Much, int Of) { return (static_cast<signed char>(Much) * static_cast<signed char>(Of)) >> 5; };
				for (int Y = 0; Y < Height; ++Y) for (int X = 0; X < Width; ++X)
				{
					std::uint32_t& One = Pixels[std::size_t(Y) * Width + X];
					const std::uint32_t How = Change.Data[std::size_t(Y >> Change.Bits) * Across + (X >> Change.Bits)];
					const int Green = Part(One, 8), Red = (Part(One, 16) + Share(Part(How, 0), Green)) & 255;
					const int Blue = (Part(One, 0) + Share(Part(How, 8), Green) + Share(Part(How, 16), Red)) & 255;
					One = (One & 0xff00ff00u) | std::uint32_t(Red) << 16 | std::uint32_t(Blue);
				}
			}
			else if (Change.Kind == 2)
			{
				for (std::uint32_t& One : Pixels)
				{
					const std::uint32_t Green = One >> 8 & 255;
					One = (One & 0xff00ff00u) | (((One & 0x00ff00ffu) + (Green << 16 | Green)) & 0x00ff00ffu);
				}
			}
			else
			{
				const std::vector<std::uint32_t> Small = std::move(Pixels);
				const int Packed = Blocks(Width, Change.Bits), Each = 8 >> Change.Bits;
				Pixels.assign(std::size_t(Width) * Height, 0);
				for (int Y = 0; Y < Height; ++Y) for (int X = 0; X < Width; ++X)
				{
					const std::uint32_t Green = Small[std::size_t(Y) * Packed + (X >> Change.Bits)] >> 8 & 255;
					const std::uint32_t Index = Green >> ((X & ((1 << Change.Bits) - 1)) * Each) & ((1u << Each) - 1);
					if (Index < Change.Data.size()) Pixels[std::size_t(Y) * Width + X] = Change.Data[Index];
				}
			}
		}

		std::uint32_t Number(const std::uint8_t* At) { return At[0] | std::uint32_t(At[1]) << 8 | std::uint32_t(At[2]) << 16 | std::uint32_t(At[3]) << 24; }
	}

	bool ReadPlainWebP(const std::uint8_t* Bytes, std::size_t Size, FPlainPicture& Out)
	{
		if (!Bytes || Size < 20 || std::memcmp(Bytes, "RIFF", 4) || std::memcmp(Bytes + 8, "WEBP", 4)) return false;
		std::size_t At = 12;
		while (At + 8 <= Size && std::memcmp(Bytes + At, "VP8L", 4)) At += 8 + std::size_t(Number(Bytes + At + 4)) + (Number(Bytes + At + 4) & 1);
		if (At + 8 > Size) return false;
		const std::size_t Length = Number(Bytes + At + 4);
		if (Length < 5 || Length > Size - At - 8 || Bytes[At + 8] != 0x2f) return false;

		FBits Bits(Bytes + At + 9, Length - 1);
		const int Width = int(Bits.Read(14)) + 1, Height = int(Bits.Read(14)) + 1;
		const bool bAlpha = Bits.Read(1) != 0;
		if (Bits.Read(3) || Width > MostPixels || Height > MostPixels) return false;

		std::vector<FChange> Changes;
		int Wide = Width, Seen = 0;
		while (Bits.Read(1))
		{
			FChange Change;
			Change.Kind = int(Bits.Read(2));
			Change.Width = Wide;
			if (Seen & 1 << Change.Kind) return false;
			Seen |= 1 << Change.Kind;
			if (Change.Kind < 2)
			{
				Change.Bits = 2 + int(Bits.Read(3));
				if (!ReadImage(Bits, Blocks(Wide, Change.Bits), Blocks(Height, Change.Bits), false, Change.Data)) return false;
			}
			else if (Change.Kind == 3)
			{
				const int Colours = int(Bits.Read(8)) + 1;
				if (!ReadImage(Bits, Colours, 1, false, Change.Data)) return false;
				for (int K = 1; K < Colours; ++K) Change.Data[K] = Sum(Change.Data[K], Change.Data[K - 1]);
				Change.Bits = Colours <= 2 ? 3 : Colours <= 4 ? 2 : Colours <= 16 ? 1 : 0;
				Wide = Blocks(Wide, Change.Bits);
			}
			Changes.push_back(std::move(Change));
		}
		std::vector<std::uint32_t> Pixels;
		if (!ReadImage(Bits, Wide, Height, true, Pixels)) return false;
		for (auto Change = Changes.rbegin(); Change != Changes.rend(); ++Change) Undo(*Change, Change->Width, Height, Pixels);
		if (!bAlpha) for (std::uint32_t& One : Pixels) One |= 0xff000000u;
		Out.Width = Width;
		Out.Height = Height;
		Out.Pixels = std::move(Pixels);
		return true;
	}
}
