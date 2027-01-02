// Streets, sidewalks, squares, drives and paths, after src/city/street-shaders.js. Colours are worked out as the eye reads them and made
// linear at the end. Every number has an f, or Metal stops. What comes in is packed by pave() in place/skin.js.
// Kinds, times 255: 32 a drive of tarmac, 33 dirt, 34 and 36 concrete, 37 the street, 39 the inside of a junction, 200 and more a
// sidewalk: + region + 8 all tarmac + 16 New York.
struct FZoomiesPaving
{
	float Dice(float2 P) { return frac(sin(dot(P, float2(41.31f, 289.17f))) * 7351.317f); }
	float Cloud(float2 P)
	{
		float2 C = floor(P), F = frac(P);
		F = F * F * (3.0f - 2.0f * F);
		return lerp(lerp(Dice(C), Dice(C + float2(1.0f, 0.0f)), F.x), lerp(Dice(C + float2(0.0f, 1.0f)), Dice(C + float2(1.0f, 1.0f)), F.x), F.y);
	}
	/** How much of a pixel lies inside, for a distance that is negative there. */
	float In(float Distance, float Pixel) { return saturate(0.5f - Distance / max(Pixel, 0.004f)); }
	/** A repeating stripe, which fades to its average where it is finer than a pixel. */
	float Stripes(float X, float Period, float Wide, float Pixel) { return lerp(In(abs(frac(X / Period) - 0.5f) * Period - Wide * 0.5f, Pixel), Wide / Period, smoothstep(0.35f, 0.9f, Pixel / Period)); }
	float Box(float2 P, float2 Half) { float2 D = abs(P) - Half; return max(D.x, D.y); }
	/** Winter cracks across the road, and long ones beside the wheel tracks. */
	float Cracks(float2 P, float Seed, float Pixel, float Wide)
	{
		// Seldom from curb to curb: most run out somewhere, and where the filling has worn off there is a gap. Without that they look like a wire on the street.
		float Row = floor(P.y / 11.0f), Luck = Dice(float2(Row, floor(Seed * 200.0f))), Line = 0.0f;
		float Across = (frac(P.y / 11.0f) - 0.3f - 0.4f * frac(Luck * 7.0f)) * 11.0f, Reach = smoothstep(0.1f, 0.5f, 1.0f + Luck * 3.0f - abs(P.x + (frac(Luck * 31.0f) - 0.5f) * 7.0f)) * smoothstep(0.34f, 0.46f, Cloud(P * float2(0.9f, 0.2f) + Luck * 60.0f));
		if (Luck > 0.58f && abs(Across) < 1.6f) Line = In(abs(Across + (Cloud(P * float2(0.8f, 0.3f) + Seed * 90.0f) - 0.5f) * 2.4f + (Cloud(P * float2(5.0f, 1.0f)) - 0.5f) * 0.3f) - Wide, Pixel) * Reach;
		float Beside = abs(P.x) - 1.75f;
		if (abs(Beside) < 0.75f)
		{
			float Some = smoothstep(0.52f, 0.62f, Cloud(float2(P.y * 0.07f, Seed * 70.0f + sign(P.x))));
			Line = max(Line, In(abs(Beside + (Cloud(P * float2(0.2f, 0.5f) + Seed * 40.0f) - 0.5f) * 1.1f + (Cloud(P.yx * float2(4.0f, 1.0f)) - 0.5f) * 0.16f) - Wide, Pixel) * Some);
		}
		return Line;
	}
	float3 Even(float3 Scan, float Keep)
	{
		float3 Wear = clamp(Scan / 0.216f, 0.25f, 2.6f);
		float Grey = dot(Wear, float3(0.3f, 0.59f, 0.11f));
		return pow(lerp(float3(Grey, Grey, Grey), Wear, Keep), 0.4545f);
	}
};
FZoomiesPaving Z;
float Kind = floor(Kinds * 255.0f + 0.5f), Range = Away * 0.01f;
float2 P = UV, DX = ddx(UV), DY = ddy(UV), Wide2 = max(abs(DX) + abs(DY), 0.002f);
float Pixel = max(Wide2.x, Wide2.y), Close = 1.0f - smoothstep(45.0f, 130.0f, Range), Sharp = 1.0f - smoothstep(0.03f, 0.14f, sqrt(length(DX) * length(DY)));
float2 Lean = float2(0.0f, 0.0f);
float3 Colour = Tint;
if (Kinds * 255.0f > 36.5f && Kinds * 255.0f < 39.5f) Colour = float3(1.0f, 1.0f, 1.0f);
float Rough = 0.88f;
bool Street = Kind > 36.5f && Kind < 37.5f, Junction = Kind > 38.5f && Kind < 39.5f, Walk = Kind > 199.5f, Dirt = Kind > 32.5f && Kind < 33.5f;
bool Slab = Walk || Kind > 33.5f && Kind < 34.5f || Kind > 35.5f && Kind < 36.5f;
float2 Form2 = float2(0.0f, 0.0f);
if (Slab)
{
	// Each slab was cast by itself, so each shows another part of the scan, and some lie the other way.
	float Region = Walk ? fmod(Kind - 200.0f, 8.0f) : 0.0f;
	bool Tarmac = Walk && fmod(floor((Kind - 200.0f) / 8.0f), 2.0f) > 0.5f, Drive = !Walk && More.x > 0.9f;
	float2 Size = Walk ? (Region < 0.5f ? float2(1.52f, 1.52f) : Region < 1.5f ? float2(0.90f, 0.60f) : Region > 2.5f && Region < 3.5f ? float2(0.40f, 0.40f) : Region > 3.5f && Region < 4.5f ? float2(0.21f, 0.105f) : float2(0.62f, 0.42f)) : Drive ? float2(max(More.x, 1.2f), 3.0f) : float2(max(More.x * 2.0f, 0.8f), 1.2f);
	float2 At = Walk ? P : float2(P.x + More.x, P.y);
	if (Walk && Region > 0.5f && !(Region > 2.5f && Region < 3.5f)) At.x += 0.5f * Size.x * abs(fmod(floor(At.y / Size.y), 2.0f));
	float2 Cell = floor(At / Size), From = (frac(At / Size) - 0.5f) * Size, Free = Size * 0.5f - abs(From);
	float Luck = Z.Dice(Cell + 5.0f), Other = Z.Dice(Cell.yx + 31.0f), Gap = min(Free.x, Free.y), Least = min(Size.x, Size.y), Keep = 1.0f - smoothstep(0.18f, 0.6f, Pixel / Least);
	if (Sharp > 0.0f)
	{
		float2 Fit = float2(0.5f, -0.5f), Spot = (P + float2(Luck, Other) * 9.0f) * Fit;
		Colour *= lerp(float3(1.0f, 1.0f, 1.0f), Z.Even(Texture2DSampleGrad(SlabColour, SlabColourSampler, Spot, DX * Fit, DY * Fit).rgb, 0.35f), Sharp * 0.8f);
		Form2 = (Texture2DSampleGrad(SlabForm, SlabFormSampler, Spot, DX * Fit, DY * Fit).rg * 2.0f - 1.0f) * Sharp;
	}
	Colour *= 0.93f + 0.14f * Z.Cloud(P * 0.3f);
	if (Tarmac) Colour *= 0.82f;
	else
	{
		float Vary = Walk ? (Region < 0.5f ? 0.15f : 0.20f) : 0.09f;
		Colour *= 1.0f + ((Luck - 0.5f) * Vary + (Luck > 0.93f ? 0.5f : Luck < 0.06f ? -0.65f : 0.0f) * Vary) * Keep;
		float Trowel = Z.In(Gap - 0.065f, 0.006f) * (Region < 0.5f ? 1.0f : 0.0f) * (1.0f - smoothstep(0.02f, 0.06f, Pixel));
		Colour *= 1.0f + 0.05f * Trowel;
		Form2 *= 1.0f - 0.7f * Trowel;
		Colour *= 1.0f - 0.50f * Z.In(Gap - 0.008f, Pixel) * min(1.0f, 0.03f / Pixel) * Keep;
		Lean += ((float2(Luck, Other) - 0.5f) * 0.05f + (Free.x < Free.y ? float2(sign(From.x), 0.0f) : float2(0.0f, sign(From.y))) * 0.5f * smoothstep(0.022f, 0.008f, Gap) * (1.0f - smoothstep(0.02f, 0.06f, Pixel))) * Keep;
		if (Luck > (Walk ? 0.78f : 0.88f) && Region < 0.5f)
		{
			// A crack from one side to the other, with a branch.
			float2 Q = float2(From.x * cos(Luck * 40.0f) + From.y * sin(Luck * 40.0f), From.y * cos(Luck * 40.0f) - From.x * sin(Luck * 40.0f));
			float Wander = (Z.Cloud(float2(Q.x * 2.1f, Luck * 90.0f)) - 0.5f) * 0.5f + (Z.Cloud(float2(Q.x * 11.0f, Luck * 30.0f)) - 0.5f) * 0.09f;
			Colour *= 1.0f - 0.55f * Z.In(min(abs(Q.y - Wander), Q.x > 0.1f ? abs(Q.y - Wander - (Q.x - 0.1f) * 0.8f) : 9.0f) - 0.0035f, Pixel) * (1.0f - smoothstep(0.008f, 0.03f, Pixel));
		}
	}
	// Old gum, spills, and dirt along the foot of the walls.
	float2 Drop = floor(P * 1.7f);
	float Gum = Z.Dice(Drop + 40.0f), Spill = Z.Cloud(P * 0.8f + 17.0f) * 0.7f + Z.Cloud(P * 4.1f) * 0.3f;
	if (Walk) Colour *= 1.0f - 0.28f * step(0.72f, Gum) * Z.In(length(frac(P * 1.7f) - 0.3f - 0.4f * float2(frac(Gum * 13.0f), frac(Gum * 29.0f))) - 0.045f - 0.03f * frac(Gum * 7.0f), Pixel * 1.7f) * Close;
	Colour *= 1.0f - 0.18f * smoothstep(0.55f, 0.80f, Spill);
	if (Drive) Colour *= 1.0f - 0.20f * smoothstep(0.5f, 0.9f, Z.Cloud(P * float2(0.9f, 0.5f) + 5.0f)) * exp(-1.4f * pow(abs(abs(P.x) - More.x * 0.5f), 2.0f));
	if (Walk)
	{
		Colour *= 1.0f - 0.28f * smoothstep(0.55f, 0.0f, More.y - More.x + (Z.Cloud(P * 2.3f) - 0.5f) * 0.5f) * step(1.6f, More.y);
		if (Region > 3.5f && Region < 4.5f && More.y > 2.0f) Colour = lerp(Colour, float3(0.78f, 0.62f, 0.16f), Z.In(abs(More.x - min(1.5f, More.y * 0.5f)) - 0.15f, Pixel));
		float Curb = Z.In(More.x - (Region < 0.5f ? 0.16f : 0.28f), Pixel), Run = P.x + P.y;
		float3 Stone = (Region < 0.5f ? float3(0.68f, 0.68f, 0.665f) : float3(0.62f, 0.61f, 0.59f)) * (0.90f + 0.16f * Z.Dice(float2(floor(Run / 1.8f), 3.0f)));
		Stone *= 1.0f - 0.5f * Z.In(0.9f - abs(frac(Run / 1.8f) - 0.5f) * 1.8f - 0.006f, Pixel) * min(1.0f, 0.03f / Pixel);
		Colour = lerp(Colour, Stone, Curb);
		Lean *= 1.0f - Curb;
	}
	Rough = 0.86f;
}
else
{
	// Tarmac: grit, age, tyres, repairs and paint. How pale it has become is seen from the air, below the middle of the street.
	float2 Below = Spot.xy, Onward = float2(0.0f, 0.0f);
	// Centimetres, and no wider than a lane is, or the grass beside it makes it dark. More.x begins with half its width, see below.
	float Seen = Street ? clamp(fmod(floor(More.x + 0.5f), 1024.0f) * 1.2f, 150.0f, 400.0f) : 400.0f;
	if (Street)
	{
		// Which way across the street is, by how both change from pixel to pixel.
		float2 Aside = ddx(Spot.xy) * DY.y - ddy(Spot.xy) * DX.y;
		Aside *= sign(DX.x * DY.y - DY.x * DX.y) / max(length(Aside), 0.0000001f);
		Below -= Aside * 100.0f * P.x;
		// Over a good length, or every shadow and patch in the photograph would lie across the street as a band.
		Onward = float2(Aside.y, -Aside.x) * 900.0f / float2(Wide, Deep);
	}
	float3 Aged = float3(0.0f, 0.0f, 0.0f);
	float2 Over = Below / float2(Wide, Deep) + 0.5f, Reach = float2(Seen / Wide, 0.0f);
	for (int Along2 = -2; Along2 < 3; Along2++) Aged += Texture2DSampleGrad(Air, AirSampler, Over + Onward * float(Along2), Reach.xy, Reach.yx).rgb * 0.2f;
	// Never paler than 0.178 of the light, the streets of the finely built land: a sunlit photograph burns them out to the white of the sidewalk.
	// But where place/yards.js has measured a street against that sidewalk, it says so with less green than any tarmac has, and may be as pale as it was.
	// It comes in between 4 and 8 percent of missing green, as the packed picture rounds its colours.
	float Measured = smoothstep(1.09f, 1.19f, min(Aged.r, Aged.b) / max(Aged.g, 0.0001f));
	float Old = lerp(1.0f, clamp(pow(max(dot(Aged, float3(0.3f, 0.59f, 0.11f)), 0.00001f), 0.68f) / 0.39f, 0.82f, lerp(1.26f, 1.75f, Measured)), HasPhoto);
	float3 Paler = min(pow(max(dot(Aged, float3(0.3f, 0.59f, 0.11f)), 0.0f), 0.4545f), 0.82f) * float3(0.87f, 0.86f, 0.83f);
	float Lot = HasPhoto * smoothstep(0.32f, 0.42f, Paler.g) * 0.95f;
	if (Sharp > 0.0f)
	{
		float2 Fit = float2(0.5f, -0.5f);
		Colour *= lerp(float3(1.0f, 1.0f, 1.0f), Z.Even(Texture2DSampleGrad(RoadColour, RoadColourSampler, P * Fit, DX * Fit, DY * Fit).rgb, 0.4f), Sharp * 1.25f);
		// Close by the scan once more, turned and finer, for the stones in the tar. A flat view stretches a pixel, which must not blur them all away.
		float Stony = 1.0f - smoothstep(0.004f, 0.016f, sqrt(length(DX) * length(DY)));
		if (Stony > 0.0f)
		{
			float2 Turn = float2(P.x * 0.78f - P.y * 0.63f, P.y * 0.78f + P.x * 0.63f) * 1.13f, TX = float2(DX.x * 0.78f - DX.y * 0.63f, DX.y * 0.78f + DX.x * 0.63f) * 0.75f, TY = float2(DY.x * 0.78f - DY.y * 0.63f, DY.y * 0.78f + DY.x * 0.63f) * 0.75f;
			Colour *= lerp(float3(1.0f, 1.0f, 1.0f), clamp(Z.Even(Texture2DSampleGrad(RoadColour, RoadColourSampler, Turn, TX, TY).rgb, 0.5f) * 1.7f - 0.7f, 0.35f, 2.0f), Stony * 0.8f);
		}
		Form2 = (Texture2DSampleGrad(RoadForm, RoadFormSampler, P * Fit, DX * Fit, DY * Fit).rg * 2.0f - 1.0f) * Sharp;
	}
	if (Dirt)
	{
		float Rut = exp(-2.2f * abs(abs(P.x) - More.x * 0.63f));
		Colour *= lerp(0.86f, 1.12f, Z.Cloud(P * float2(1.6f, 0.4f))) * lerp(float3(1.0f, 1.0f, 1.0f), float3(1.17f, 1.08f, 0.92f), Rut * 0.8f);
		Rough = 0.95f;
	}
	else if (!Street) Colour *= (Junction ? lerp(float3(0.326f, 0.333f, 0.342f) * Old, Paler, More.x > 0.5f ? Lot : 0.0f) * (0.92f + 0.13f * Z.Cloud(P * 0.09f)) : float3(0.84f, 0.84f, 0.85f) * (0.90f + 0.20f * Z.Cloud(P * 0.35f))) * (Junction ? 1.0f : 1.0f - 0.3f * Z.Cracks(P, More.y, Pixel, 0.004f) * Close);
	else
	{
		// More.x: half width in centimetres, lanes * 1024, flags * 16384. More.y: free length in decimetres, family * 32768.
		float PackX = floor(More.x + 0.5f), PackY = floor(More.y + 0.5f), Flags = floor(PackX / 16384.0f), Family = floor(PackY / 32768.0f), Seed = (floor(Tint.r * 255.0f + 0.5f) + 0.3f) / 255.6f; // a whole step: the least difference between pixels would pick other dice
		float Half = fmod(PackX, 1024.0f) * 0.01f, Lanes = max(fmod(floor(PackX / 1024.0f), 16.0f), 1.0f), Clear = fmod(PackY, 32768.0f) * 0.1f, Region = fmod(Family, 8.0f);
		bool LeftHand = fmod(floor(Family / 8.0f), 2.0f) > 0.5f, City = fmod(floor(Family / 16.0f), 2.0f) > 0.5f, Service = fmod(floor(Family / 32.0f), 2.0f) > 0.5f, Fast = fmod(floor(Family / 64.0f), 2.0f) > 0.5f;
		bool StartCross = fmod(Flags, 2.0f) > 0.5f, EndCross = fmod(floor(Flags / 2.0f), 2.0f) > 0.5f, StartHalt = fmod(floor(Flags / 4.0f), 2.0f) > 0.5f, EndHalt = fmod(floor(Flags / 8.0f), 2.0f) > 0.5f, OneWay = fmod(floor(Flags / 16.0f), 2.0f) > 0.5f;
		float ParkLeft = fmod(floor(Flags / 32.0f), 2.0f) * 2.2f, ParkRight = Service ? 0.0f : fmod(floor(Flags / 64.0f), 2.0f) * 2.2f;
		// A cool grey, since the sun is warm and would make it brown.
		float3 Base = float3(0.326f, 0.333f, 0.342f);
		bool Home = !City && !Service && !Fast;
		// The lanes of a car park are one pour with the bays beside them, which show the photograph. A lane among homes stays a street.
		Colour = lerp(Base * Old * (Service ? 0.93f : 1.0f), Paler, Service && Flags > 63.5f ? Lot : 0.0f) * Colour * (0.93f + 0.16f * Z.Cloud(P * 0.09f));
		if (Home) Colour *= 1.02f * lerp(0.955f, 1.045f, smoothstep(0.25f, 0.75f, Z.Cloud(float2(P.x * 0.30f, P.y * 0.055f) + Seed * 60.0f) * 0.65f + Z.Cloud(P * float2(0.9f, 0.22f)) * 0.35f));
		float Lateral = abs(P.x);
		if (Lateral > Half && !Service)
		{
			// The concrete gutter of a suburban street, with silt in its bend.
			float Silt = smoothstep(0.30f, 0.75f, Z.Cloud(float2(P.y * 0.8f, Lateral * 5.0f)) * 0.6f + Z.Cloud(float2(P.y * 0.13f, 4.0f)) * 0.5f);
			float3 Pan = float3(0.60f, 0.60f, 0.59f) * (0.86f + 0.22f * Z.Cloud(P * 0.7f)) * lerp(float3(0.95f, 0.95f, 0.95f), float3(0.70f, 0.68f, 0.65f), Silt * 0.7f);
			Colour = lerp(Colour, Pan * (1.0f - 0.3f * Z.In(abs(frac(P.y / 3.0f) - 0.5f) * 3.0f - 0.012f, Wide2.y) * min(1.0f, 0.04f / Wide2.y)), Z.In(Half - Lateral, Wide2.x));
		}
		else
		{
			float Left = -Half + ParkLeft, Right = Half - ParkRight, Lane = (Right - Left) / Lanes, InLane = (frac((P.x - Left) / Lane) - 0.5f) * Lane, Middle = OneWay || Lanes < 1.5f ? 99.0f : Left + Lane * floor(Lanes * 0.5f);
			float Zone = min(P.y, Clear - P.y), Along = smoothstep(-0.4f, 0.4f, Zone);
			bool Driven = P.x > Left && P.x < Right;
			if (Driven && !Service)
			{
				// Tyres polish two paths in every lane, and engines drip between them.
				Colour *= 0.965f + 0.07f * Z.Dice(float2(floor((P.x - Left) / Lane), floor(Seed * 255.0f)));
				Colour *= 1.0f + (0.055f * exp(-7.0f * pow(abs(abs(InLane) - 0.82f), 2.0f)) - 0.075f * exp(-5.0f * InLane * InLane) * (0.6f + 0.8f * Z.Cloud(float2(P.x * 2.0f, P.y * 0.09f)))) * Along;
			}
			if (!Driven) Colour *= 0.90f + 0.10f * Z.Cloud(P * 0.8f);
			if (!Service) Colour *= 1.0f - (City ? 0.22f : 0.17f) * smoothstep(Half - 0.55f, Half, Lateral);
			float Luck = Z.Dice(float2(floor(P.y / 19.0f), floor(Seed * 251.0f)));
			if (Luck > (City ? 0.42f : 0.70f) && !Service && Zone > 5.0f)
			{
				// Trenches for pipes and squares around old leaks, sealed with tar.
				bool Trench = Luck > (City ? 0.74f : 0.88f);
				float A = frac(Luck * 37.0f), B = frac(Luck * 91.0f), C = frac(Luck * 153.0f);
				float2 Size = Trench ? float2(0.32f + 0.22f * A, 3.5f + 5.5f * B) : float2(0.55f + 0.75f * A, 0.5f + 1.1f * B);
				float Edge = Z.Box(float2(P.x - (C - 0.5f) * (Half * 2.0f - 3.4f), (frac(P.y / 19.0f) - 0.5f) * 19.0f), Size) + (Z.Cloud(P * 3.7f) - 0.5f) * 0.07f;
				Colour *= lerp(1.0f, C > 0.35f ? 0.72f : 1.17f, Z.In(Edge, Pixel));
				Colour = lerp(Colour, float3(0.105f, 0.105f, 0.11f), Z.In(abs(Edge + 0.01f) - 0.028f - 0.03f * Z.Cloud(P * 6.0f), Pixel) * 0.78f * (1.0f - smoothstep(0.1f, 0.4f, Pixel)));
			}
			if (Close > 0.01f && !Service)
			{
				float Step = floor(P.y / 23.0f), Pick = Z.Dice(float2(Step, floor(Seed * 255.0f)));
				float2 Lid = float2(P.x - (Pick - 0.5f) * Half * 0.9f, P.y - (Step + 0.3f + 0.4f * frac(Pick * 17.0f)) * 23.0f), Drain = float2(Half - 0.24f - Lateral, (frac(P.y / 29.0f + Seed) - 0.5f) * 29.0f);
				float R = length(Lid);
				if (R < 1.0f && Zone > 6.0f && (City || Pick < 0.55f)) Colour = lerp(Colour * (1.0f - 0.3f * Z.In(abs(R - 0.38f) - 0.05f, Pixel)), float3(0.21f, 0.20f, 0.19f) * (0.8f + 0.5f * lerp(0.19f, step(abs(frac(Lid.x * 7.0f) - 0.5f), 0.22f) * step(abs(frac(Lid.y * 7.0f) - 0.5f), 0.22f), 1.0f - smoothstep(0.02f, 0.07f, Pixel))), Z.In(R - 0.33f, Pixel) * Close);
				if (Zone > 3.0f) Colour = lerp(Colour, lerp(float3(0.05f, 0.05f, 0.05f), float3(0.27f, 0.26f, 0.25f), Z.Stripes(Drain.y, 0.11f, 0.05f, Pixel)), Z.In(Z.Box(Drain, float2(0.2f, 0.34f)), Pixel) * Close);
				if (!City)
				{
					float Spot = floor(P.y / 6.6f), Oily = Z.Dice(float2(Spot + sign(P.x) * 40.0f, floor(Seed * 255.0f)));
					float2 Drip = float2(Lateral - Half + 1.1f + (Oily - 0.5f) * 0.5f, (frac(P.y / 6.6f) - 0.5f) * 6.6f + (Oily - 0.5f) * 3.0f);
					Colour *= 1.0f - 0.26f * saturate(exp(-dot(Drip, Drip) * (5.0f + 40.0f * Oily)) * step(Oily, 0.22f)) * Close;
				}
				bool Filled = frac(Seed * 5.7f) > 0.55f;
				if (Zone > 0.0f && Pixel < 0.22f)
				{
					float Crack = Z.Cracks(P, Seed, Pixel, Filled ? 0.010f + 0.016f * Z.Cloud(P * 3.0f) : 0.006f) * Close * (1.0f - smoothstep(0.02f, Filled ? 0.18f : 0.10f, Pixel));
					Colour = lerp(Colour, Filled ? max(Colour * 0.40f, float3(0.115f, 0.115f, 0.12f)) : Colour * 0.42f, Crack * (Filled ? 0.85f : 1.0f));
					if (Filled) Rough = lerp(Rough, 0.70f, Crack);
				}
			}
			float White = 0.0f, Yellow = 0.0f;
			bool American = Region < 0.5f, British = Region > 0.5f && Region < 1.5f, Japanese = Region > 3.5f && Region < 4.5f, NearStart = P.y < Clear * 0.5f;
			bool Crossing = NearStart ? StartCross : EndCross, Halt = NearStart ? StartHalt : EndHalt;
			float Band = American ? 3.0f : British ? 2.6f : 3.4f, Hold = Crossing ? 0.8f + Band + 1.2f : 0.9f, ClearOf = Z.In(Hold + 0.3f - Zone, Wide2.y);
			bool Mine = OneWay ? !NearStart : (P.x > (Middle < 90.0f ? Middle : 0.0f)) == (NearStart == LeftHand);
			if (Zone > 0.0f && Clear > 4.0f && !Service)
			{
				// A line thinner than a pixel leaves its share, so streets keep their lines from high up.
				float Thin = min(1.0f, 0.14f / Wide2.x);
				if (Middle < 90.0f && Half > (American && !City ? 4.3f : 2.7f))
				{
					float Off = abs(P.x - Middle);
					if (American) Yellow = lerp(Z.In(abs(Off - 0.13f) - 0.055f, Wide2.x), Z.In(Off - 0.19f, Wide2.x) * 0.6f, smoothstep(0.08f, 0.2f, Wide2.x)) * ClearOf * min(1.0f, 0.4f / Wide2.x);
					else White = Z.In(Off - 0.06f, Wide2.x) * ClearOf * Thin * (British ? Z.Stripes(P.y, 6.0f, Zone < 26.0f ? 4.0f : 2.0f, Wide2.y) : Japanese ? 1.0f : Z.Stripes(P.y, 5.0f, Zone < 20.0f ? 5.0f : 2.4f, Wide2.y));
				}
				if (Lanes > 2.5f || OneWay && Lanes > 1.5f)
				{
					float Border = (P.x - Left) / Lane, Nearest = floor(Border + 0.5f);
					if (Nearest > 0.5f && Nearest < Lanes - 0.5f && abs(Left + Nearest * Lane - Middle) > 0.5f) White = max(White, Z.In(abs(Border - Nearest) * Lane - 0.065f, Wide2.x) * Thin * ClearOf * (Zone < Hold + 15.0f && Halt ? 1.0f : Z.Stripes(P.y, American ? 12.0f : 7.5f, 3.0f, Wide2.y)));
				}
				float Side = P.x < 0.0f ? Left : Right;
				if (abs(Side) < Half - 0.5f && !British) White = max(White, Z.In(abs(P.x - Side) - 0.05f, Wide2.x) * ClearOf * 0.8f * Thin);
				if (Fast)
				{
					float Rim = Z.In(abs(Lateral - Half + 0.45f) - 0.06f, Wide2.x) * Thin;
					if (American && OneWay && P.x < 0.0f) Yellow = max(Yellow, Rim);
					else White = max(White, Rim);
				}
				if (British && City && abs(Side) > Half - 0.5f) Yellow = max(Yellow, max(Z.In(abs(Lateral - Half + 0.28f) - 0.035f, Wide2.x), Z.In(abs(Lateral - Half + 0.45f) - 0.035f, Wide2.x)) * 0.85f * ClearOf * Thin);
				if (Halt && Mine && Lateral < Half - 0.2f) White = max(White, Z.In(abs(Zone - Hold + 0.2f) - (American ? 0.2f : 0.13f), Wide2.y) * (British && !Crossing ? Z.Stripes(P.x, 0.9f, 0.6f, Wide2.x) : 1.0f) * min(1.0f, 0.4f / Wide2.y));
				if (Crossing)
				{
					float Inside = Z.In(abs(Zone - 0.8f - Band * 0.5f) - Band * 0.5f, Wide2.y) * Z.In(Lateral - Half + 0.25f, Wide2.x);
					if (American && Half < 4.2f && !City) Inside = max(Z.In(abs(Zone - 0.95f) - 0.15f, Wide2.y), Z.In(abs(Zone - 0.8f - Band) - 0.15f, Wide2.y));
					else if (British) Inside = max(Z.In(abs(Zone - 0.9f) - 0.06f, Wide2.y), Z.In(abs(Zone - 0.9f - Band) - 0.06f, Wide2.y)) * Z.Stripes(P.x, 0.7f, 0.32f, Wide2.x);
					else Inside *= Z.Stripes(P.x, American ? 1.2f : 0.95f, American ? 0.60f : 0.48f, Wide2.x);
					White = max(White, Inside);
				}
				float Ahead = Zone - Hold - 6.0f;
				if (Halt && Crossing && Half > 4.4f && Driven && Mine && Ahead > -0.2f && Ahead < 3.4f) White = max(White, Z.In(min(max(abs(InLane) - 0.08f, abs(Ahead - 2.1f) - 1.0f), max(abs(InLane) - Ahead * 0.32f, abs(Ahead - 0.6f) - 0.6f)), Pixel));
			}
			float Worn = 0.95f - 0.42f * smoothstep(0.50f, 0.78f, Z.Cloud(P * 5.5f)) * (1.0f - smoothstep(0.04f, 0.25f, Pixel)) - 0.10f * Z.Cloud(P * 0.4f);
			Colour = lerp(Colour, float3(0.84f, 0.63f, 0.17f), Yellow * Worn * 0.90f);
			Colour = lerp(Colour, float3(0.84f, 0.85f, 0.83f), White * Worn * 0.92f);
			Rough = lerp(Rough, 0.65f, max(White, Yellow) * Worn);
			Form2 *= 1.0f - 0.5f * max(White, Yellow);
		}
	}
}
Normal = normalize(float3(Lean + Form2 * 0.8f, 1.0f));
Roughness = Rough;
return saturate(pow(max(Colour, 0.0f), 2.2f));
