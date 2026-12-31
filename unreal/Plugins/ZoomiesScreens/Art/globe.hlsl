// The Earth behind the welcome screen: the body of a Custom node, see Content/Python/zoomies_screens_setup.py.
// The same sums as ZoomiesPlanetView.h. Inputs: UV over the whole picture, Aspect (width through height),
// Eye (latitude and longitude in radians, distance in Earth radii, radius of the outline in half heights),
// Place (the globe's middle, in half heights), Earth (NASA's Blue Marble). Gives linear light.

float2 P = float2((UV.x * 2.0f - 1.0f) * Aspect, 1.0f - UV.y * 2.0f);

// A few stars, fixed to the picture, in cells of which one in some has one.
float3 Colour = float3(0.0006f, 0.0011f, 0.0024f);
for (int Layer = 0; Layer < 2; ++Layer)
{
	float Cells = Layer == 0 ? 21.0f : 7.0f;
	float2 Q = P * Cells + float(Layer) * 17.3f;
	float2 Cell = floor(Q);
	float3 R = frac(sin(float3(dot(Cell, float2(127.1f, 311.7f)), dot(Cell, float2(269.5f, 183.3f)), dot(Cell, float2(419.2f, 371.9f)))) * 43758.5453f);
	float2 Off = Q - Cell - 0.2f - 0.6f * R.xy;
	float Size = (Layer == 0 ? 0.0011f : 0.0016f) * Cells;
	float Star = exp(-dot(Off, Off) / (Size * Size)) * step(0.78f, R.z) * (0.15f + 0.85f * frac(R.z * 91.7f));
	Colour += Star * lerp(float3(1.0f, 0.86f, 0.70f), float3(0.72f, 0.84f, 1.0f), R.x) * (Layer == 0 ? 0.35f : 0.8f);
}

float D = Eye.z;
float Focal = Eye.w * sqrt(D * D - 1.0f);
float3 Ray = float3((P - Place) / Focal, -1.0f);
float RayRay = dot(Ray, Ray);
// How near this ray comes to the middle of the Earth.
float Near = D * sqrt(max(0.0f, 1.0f - 1.0f / RayRay));
float Soft = max(fwidth(Near), 0.00001f);
float Inside = saturate((1.0f - Near) / Soft + 0.5f);

float3 Sun = normalize(float3(-0.50f, 0.42f, 0.80f));
float3 Limb = normalize(float3(P - Place, 0.0001f));
float SunSide = saturate(dot(Limb, Sun) * 0.7f + 0.62f);
float Above = max(0.0f, Near - 1.0f);
Colour += float3(0.12f, 0.34f, 0.85f) * SunSide * (0.55f * exp(-Above * 95.0f) + 0.035f * exp(-Above * 13.0f)) * (1.0f - Inside);

if (Inside > 0.0f)
{
	float Way = (D - sqrt(max(0.0f, D * D - RayRay * (D * D - 1.0f)))) / RayRay;
	float3 N = normalize(float3(0.0f, 0.0f, D) + Ray * Way);
	float SinB = sin(Eye.x), CosB = cos(Eye.x);
	float Lat = asin(clamp(N.y * CosB + N.z * SinB, -1.0f, 1.0f));
	float Lon = Eye.y + atan2(N.x, N.z * CosB - N.y * SinB);
	float2 Map = float2(Lon / 6.2831853f + 0.5f, 0.5f - Lat / 3.14159265f);
	float2 AlongX = ddx(Map), AlongY = ddy(Map);
	// Across the date line the map starts again, which is no reason to blur it.
	AlongX.x -= round(AlongX.x);
	AlongY.x -= round(AlongY.x);
	// At the poles all of the map's width meets in one point.
	AlongX.x = clamp(AlongX.x, -0.01f, 0.01f);
	AlongY.x = clamp(AlongY.x, -0.01f, 0.01f);
	float3 Land = EARTH(Map, AlongX, AlongY);

	float Sea = smoothstep(0.02f, 0.10f, Land.b - max(Land.r, Land.g * 0.8f));
	float Grey = dot(Land, float3(0.2126f, 0.7152f, 0.0722f));
	Land = max(float3(0.0f, 0.0f, 0.0f), lerp(float3(Grey, Grey, Grey), Land, 1.22f));

	float Light = dot(N, Sun);
	float Day = smoothstep(-0.12f, 0.75f, Light);
	float Facing = saturate(N.z);
	float3 Ground = Land * (0.05f + 2.5f * Day);
	// Keeps the snow from burning out.
	Ground = Ground / (1.0f + 0.55f * Ground);
	float3 Half = normalize(Sun + float3(0.0f, 0.0f, 1.0f));
	float Glint = pow(saturate(dot(N, Half)), 26.0f);
	Ground += Sea * Glint * float3(0.16f, 0.17f, 0.16f);
	// Air: a veil that thickens toward the edge.
	float Air = pow(1.0f - Facing, 2.6f);
	Ground = lerp(Ground, float3(0.14f, 0.36f, 0.82f) * (0.12f + 0.75f * Day), saturate(Air * 0.70f + 0.02f));
	Colour = lerp(Colour, Ground, Inside);
}
return Colour;
