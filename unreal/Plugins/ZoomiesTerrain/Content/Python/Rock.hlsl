// Rock on steep ground, for M_RealGround here and for M_Ground of the homes, so that no edge shows between them. A photo from above is
// smeared down a cliff in streaks; this lays two scans on from the side and keeps only the photo's colour.
// Needs: RockMean, the photo's linear colour over some 30 metres, and RockLand, over a kilometre or so; RockUp, the surface's direction in the world; RockSpot, metres in the
// world, and how it changes from pixel to pixel, RockX and RockY; Beds and Massive, T_RockBeds and T_RockMassive: red and green lean, blue the root of a quarter of the lightness, which is 1 on average.
// RockReach, from MPC_Space, says how much the graphics settings allow: 1 is normal.
// Gives: Rock, how much of it there is, RockColour, and RockFacing in the world. Every number has an f, or Metal stops.
float RockGreen = saturate((RockMean.g - max(RockMean.r, RockMean.b)) / max(RockMean.g, 0.01f) * 6.0f);
// Country without a green cover, where more red than green comes back from the land: desert, canyons, badlands.
float RockWarm = smoothstep(0.07f, 0.13f, (RockLand.r - RockLand.g) / max(RockLand.r, 0.01f));
// Trees and grass hold on to slopes where bare rock would not be seen yet, and in the desert it shows on gentler ones.
float Rock = smoothstep(0.0f, 0.18f, 0.80f + 0.09f * RockWarm - 0.14f * RockGreen - RockUp.z);
float3 RockColour = RockMean, RockFacing = RockUp;
if (Rock > 0.005f)
{
    float2 RockSide = RockUp.xy * RockUp.xy;
    RockSide *= RockSide;
    RockSide /= max(RockSide.x + RockSide.y, 0.00001f);
    // East and west walls show north-south, the others east-west. Up in the scan is up in the world.
    float2 RockAt[2] = { float2(RockSpot.y, -RockSpot.z), float2(RockSpot.x, -RockSpot.z) };
    float RockWide[3] = { 7.0f, 46.0f, 310.0f }, RockShare[3] = { 0.75f, 1.0f, 0.9f };
    // One wall, one scan: two only where a corner turns.
    RockSide = saturate(RockSide * 4.0f - 1.5f);
    RockSide /= RockSide.x + RockSide.y;
    float RockDot = max(sqrt(length(RockX) * length(RockY)), 0.0001f);
    float RockLight = 1.0f;
    float3 RockLean = float3(0.0f, 0.0f, 0.0f);
    for (int Face = 0; Face < 2; Face++)
    {
        if (RockSide[Face] < 0.04f) continue;
        float3 RockSum = float3(0.0f, 0.0f, 0.0f);
        for (int Size = 0; Size < 3; Size++)
        {
            // Reads are what this costs. Stones smaller than a pixel are one even grey, so that size fades out unread.
            // Lighter looks (RockReach.x follows r.ViewDistanceScale) leave out the finest, the lightest ones the widest too.
            float RockSeen = RockShare[Size] * (1.0f - smoothstep(0.08f, 0.25f, RockDot / RockWide[Size]));
            if (RockSeen < 0.01f || (Size == 0 && RockReach.x < 0.9f) || (Size == 2 && RockReach.x < 0.7f)) continue;
            float2 UVs = RockAt[Face] / RockWide[Size] + float(Size) * 0.37f;
            // A plain level, no Grad: with that, slanted walls took five times as long.
            float RockMip = log2(max(RockDot / RockWide[Size] * 1024.0f, 1.0f));
            float3 One = float3(0.5f, 0.5f, 0.5f);
            if (RockWarm > 0.02f) One = lerp(One, Texture2DSampleLevel(Beds, BedsSampler, UVs, RockMip).rgb, RockWarm);
            if (RockWarm < 0.98f) One += (Texture2DSampleLevel(Massive, MassiveSampler, UVs, RockMip).rgb - 0.5f) * (1.0f - RockWarm);
            RockSum += float3(One.xy * 2.0f - 1.0f, 4.0f * One.z * One.z - 1.0f) * RockSeen;
        }
        RockLight += RockSum.z * RockSide[Face] * 0.8f;
        RockLean += float3(Face == 0 ? 0.0f : RockSum.x, Face == 0 ? RockSum.x : 0.0f, -RockSum.y) * RockSide[Face];
    }
    // Dry, warm rock lies in beds: pale and dark ones, thick and thin, that run level along the whole wall.
    float RockLevel = RockSpot.z + 9.0f * sin(RockSpot.x * 0.0031f + 1.3f) + 7.0f * sin(RockSpot.y * 0.0043f);
    float2 RockBeds = float2(RockLevel / 41.0f, RockLevel / 11.0f), RockLow = floor(RockBeds), RockPart = smoothstep(0.35f, 0.65f, frac(RockBeds));
    float2 RockLuck = lerp(frac(sin(RockLow * 41.31f) * 751.317f), frac(sin((RockLow + 1.0f) * 41.31f) * 751.317f), RockPart) - 0.5f;
    float RockPixel = max(length(float2(RockX.z, RockY.z)), 0.001f);
    RockLuck *= 1.0f - smoothstep(0.3f, 1.2f, RockPixel / float2(41.0f, 11.0f));
    float RockBed = (RockLuck.x + 0.6f * RockLuck.y) * RockWarm;
    // The photo's shade belongs to its own hour, not to ours, and its blue to the sky in that shade: there the land around decides.
    float RockGrey = dot(RockMean, float3(0.3f, 0.59f, 0.11f)), RockAll = max(dot(RockLand, float3(0.3f, 0.59f, 0.11f)), 0.01f);
    float RockShade = 1.0f - smoothstep(0.45f, 1.0f, RockGrey / max(RockAll, 0.13f));
    float3 RockTint = lerp(RockMean, RockLand / RockAll * max(RockAll, 0.13f) * 0.9f, 0.3f + 0.7f * RockShade);
    RockTint = lerp(dot(RockTint, float3(0.3f, 0.59f, 0.11f)) * float3(1.04f, 1.0f, 0.94f), RockTint, 0.4f + 0.5f * RockWarm);
    RockTint.g = min(RockTint.g, RockTint.r);
    RockTint.b = min(RockTint.b, RockTint.g);
    RockColour = RockTint * clamp(RockLight, 0.25f, 2.2f) * (1.0f + 0.75f * RockBed) * lerp(float3(1.0f, 1.0f, 1.0f), float3(1.12f, 0.96f, 0.84f), saturate(-1.5f * RockBed));
    RockFacing = normalize(RockUp + RockLean * 0.8f);
}
