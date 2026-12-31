// Makes the moving pictures of smoke, fire and explosions in Resources/Effects: a real simulation of
// hot gas in a box, drawn as 8 by 8 small pictures. Run it with smoke.sh; the game never does.
//   puff:  red, green = which way it bulges (right, up), blue = how much light gets in, alpha = how thick
//   blast, fire: red = heat, green = light from above, blue = which way it bulges to the right, alpha = how thick
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

using Field = std::vector<float>;
static const int N = 128, Side = 8, Frames = Side * Side;
static int at(int x, int y, int z) { return x + N * (y + N * z); }

static float hash(int x, int y, int z, int s)
{
	uint32_t h = uint32_t(x) * 374761393u + uint32_t(y) * 668265263u + uint32_t(z) * 2147483647u + uint32_t(s) * 1274126177u;
	h = (h ^ (h >> 13)) * 1274126177u;
	h = (h ^ (h >> 16)) * 2246822519u;
	return float((h ^ (h >> 13)) & 0xffffff) / 0xffffff;
}
static float noise(float x, float y, float z, int s)
{
	const int i = int(std::floor(x)), j = int(std::floor(y)), k = int(std::floor(z));
	float f[3] = {x - i, y - j, z - k};
	for (float& v : f) v = v * v * (3 - 2 * v);
	float r = 0;
	for (int c = 0; c < 8; c++)
		r += hash(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2), s) * (c & 1 ? f[0] : 1 - f[0]) * (c >> 1 & 1 ? f[1] : 1 - f[1]) * (c >> 2 ? f[2] : 1 - f[2]);
	return r;
}
static float fbm(float x, float y, float z, int s)
{
	float r = 0, a = 0.5f;
	for (int o = 0; o < 4; o++, a *= 0.5f, x *= 2.03f, y *= 2.03f, z *= 2.03f) r += a * noise(x, y, z, s + o);
	return r / 0.9375f;
}

struct Box
{
	Field u, v, w, smoke, heat, p, swell; // swell: gas that is being made here
	Box() { for (Field* f : {&u, &v, &w, &smoke, &heat, &p, &swell}) f->assign(size_t(N) * N * N, 0.f); }

	static float look(const Field& f, float x, float y, float z, float* low = nullptr, float* high = nullptr)
	{
		x = std::clamp(x, 0.f, N - 1.001f); y = std::clamp(y, 0.f, N - 1.001f); z = std::clamp(z, 0.f, N - 1.001f);
		const int i = int(x), j = int(y), k = int(z);
		const float a = x - i, b = y - j, c = z - k;
		const float* q = &f[size_t(at(i, j, k))];
		const float e[8] = {q[0], q[1], q[N], q[N + 1], q[N * N], q[N * N + 1], q[N * N + N], q[N * N + N + 1]};
		if (low) { *low = *std::min_element(e, e + 8); *high = *std::max_element(e, e + 8); }
		const float r = (e[0] * (1 - a) + e[1] * a) * (1 - b) + (e[2] * (1 - a) + e[3] * a) * b;
		const float s = (e[4] * (1 - a) + e[5] * a) * (1 - b) + (e[6] * (1 - a) + e[7] * a) * b;
		return r * (1 - c) + s * c;
	}
	// There, back again, and half the difference put right: keeps the curls sharp.
	void carry(Field& f, const Field& U, const Field& V, const Field& W, float dt) const
	{
		Field there(f.size()), out(f.size());
#pragma omp parallel for
		for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++)
		{
			const int i = at(x, y, z);
			there[i] = look(f, x - dt * U[i], y - dt * V[i], z - dt * W[i]);
		}
#pragma omp parallel for
		for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++)
		{
			const int i = at(x, y, z);
			float low, high;
			look(f, x - dt * U[i], y - dt * V[i], z - dt * W[i], &low, &high);
			const float back = look(there, x + dt * U[i], y + dt * V[i], z + dt * W[i]);
			out[i] = std::clamp(there[i] + 0.5f * (f[i] - back), low, high);
		}
		f.swap(out);
	}
	void curl(float strength, float dt)
	{
		Field a(u.size()), b(u.size()), c(u.size()), m(u.size());
#pragma omp parallel for
		for (int z = 1; z < N - 1; z++) for (int y = 1; y < N - 1; y++) for (int x = 1; x < N - 1; x++)
		{
			const int i = at(x, y, z);
			a[i] = 0.5f * (w[i + N] - w[i - N] - v[i + N * N] + v[i - N * N]);
			b[i] = 0.5f * (u[i + N * N] - u[i - N * N] - w[i + 1] + w[i - 1]);
			c[i] = 0.5f * (v[i + 1] - v[i - 1] - u[i + N] + u[i - N]);
			m[i] = std::sqrt(a[i] * a[i] + b[i] * b[i] + c[i] * c[i]);
		}
#pragma omp parallel for
		for (int z = 2; z < N - 2; z++) for (int y = 2; y < N - 2; y++) for (int x = 2; x < N - 2; x++)
		{
			const int i = at(x, y, z);
			float gx = m[i + 1] - m[i - 1], gy = m[i + N] - m[i - N], gz = m[i + N * N] - m[i - N * N];
			const float l = 1 / (std::sqrt(gx * gx + gy * gy + gz * gz) + 1e-5f);
			gx *= l; gy *= l; gz *= l;
			u[i] += dt * strength * (gy * c[i] - gz * b[i]);
			v[i] += dt * strength * (gz * a[i] - gx * c[i]);
			w[i] += dt * strength * (gx * b[i] - gy * a[i]);
		}
	}
	// Neighbours share a little of their speed, or the grid itself would show as grain.
	void calm(Field& f, float much)
	{
		Field out = f;
#pragma omp parallel for
		for (int z = 1; z < N - 1; z++) for (int y = 1; y < N - 1; y++) for (int x = 1; x < N - 1; x++)
		{
			const int i = at(x, y, z);
			out[i] = f[i] + much * ((f[i + 1] + f[i - 1] + f[i + N] + f[i - N] + f[i + N * N] + f[i - N * N]) / 6 - f[i]);
		}
		f.swap(out);
	}
	void press()
	{
		Field d(u.size());
#pragma omp parallel for
		for (int z = 1; z < N - 1; z++) for (int y = 1; y < N - 1; y++) for (int x = 1; x < N - 1; x++)
		{
			const int i = at(x, y, z);
			d[i] = 0.5f * (u[i + 1] - u[i - 1] + v[i + N] - v[i - N] + w[i + N * N] - w[i - N * N]) - swell[i];
		}
		for (int round = 0; round < 60; round++)
			for (int colour = 0; colour < 2; colour++)
#pragma omp parallel for
				for (int z = 1; z < N - 1; z++) for (int y = 1; y < N - 1; y++) for (int x = 1 + ((y + z + colour) & 1); x < N - 1; x += 2)
				{
					const int i = at(x, y, z);
					const float next = (p[i + 1] + p[i - 1] + p[i + N] + p[i - N] + p[i + N * N] + p[i - N * N] - d[i]) / 6;
					p[i] += 1.75f * (next - p[i]);
				}
#pragma omp parallel for
		for (int z = 1; z < N - 1; z++) for (int y = 1; y < N - 1; y++) for (int x = 1; x < N - 1; x++)
		{
			const int i = at(x, y, z);
			u[i] -= 0.5f * (p[i + 1] - p[i - 1]);
			v[i] -= 0.5f * (p[i + N] - p[i - N]);
			w[i] -= 0.5f * (p[i + N * N] - p[i - N * N]);
		}
	}
	void step(float dt, float lift, float weight, float swirl)
	{
#pragma omp parallel for
		for (int i = 0; i < N * N * N; i++) v[i] += dt * (lift * heat[i] - weight * smoke[i]);
		curl(swirl, dt);
		for (Field* f : {&u, &v, &w}) { calm(*f, 0.6f); calm(*f, 0.6f); }
		press();
		const Field U = u, V = v, W = w;
		for (Field* f : {&u, &v, &w, &smoke, &heat}) carry(*f, U, V, W, dt);
	}
};

struct Picture { std::vector<uint8_t> rgba; int size; };

// Looks along z. Light comes from six sides; how it differs tells which way the smoke bulges.
struct View { float x, y, half; }; // the part of the box that fills the picture
static void draw(const Box& b, View view, float thick, float shade, bool hot, float bright, int cell, Picture& out, int frame)
{
	const size_t all = b.smoke.size();
	std::vector<Field> lit(6, Field(all));
	Field s(all);
#pragma omp parallel for
	for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++)
	{
		// Nothing may touch the edge of its picture.
		auto rim = [&](float off) { const float d = std::clamp((view.half - std::fabs(off)) / (view.half * 0.16f), 0.f, 1.f); return d * d * (3 - 2 * d); };
		const int i = at(x, y, z);
		s[i] = std::max(0.f, b.smoke[i]) * rim(x - view.x) * rim(y - view.y);
	}
	const int stride[3] = {1, N, N * N};
#pragma omp parallel for
	for (int side = 0; side < 6; side++)
	{
		const int along = side / 2, a = stride[along], o1 = stride[(along + 1) % 3], o2 = stride[(along + 2) % 3];
		for (int p = 0; p < N; p++) for (int q = 0; q < N; q++)
		{
			float sum = 0;
			for (int t = 0; t < N; t++)
			{
				const int i = p * o1 + q * o2 + (side & 1 ? t : N - 1 - t) * a;
				lit[size_t(side)][i] = std::exp(-shade * sum);
				sum += s[i];
			}
		}
	}
	const int column = frame % Side, row = frame / Side;
#pragma omp parallel for
	for (int py = 0; py < cell; py++) for (int px = 0; px < cell; px++)
	{
		const float x = view.x + ((px + 0.5f) / cell * 2 - 1) * view.half, y = view.y - ((py + 0.5f) / cell * 2 - 1) * view.half;
		float see = 1, got[6] = {}, sum = 0, warm = 0;
		for (int z = N - 1; z >= 0 && see > 0.003f; z--)
		{
			const float d = Box::look(s, x, y, float(z));
			const float block = 1 - std::exp(-thick * d);
			if (hot) warm += see * std::max(0.f, Box::look(b.heat, x, y, float(z))) * std::min(1.f, d * 4) * bright;
			if (block <= 0) continue;
			for (int side = 0; side < 6; side++) got[side] += see * block * Box::look(lit[size_t(side)], x, y, float(z));
			sum += see * block;
			see *= 1 - block;
		}
		const float n = sum > 1e-4f ? 1 / sum : 0;
		for (float& g : got) g *= n;
		// Sides: 0 from the right, 1 left, 2 above, 3 below, 4 in front, 5 behind.
		const float right = got[0] - got[1], up = got[2] - got[3];
		float open = 0;
		for (const float g : got) open += g / 6;
		const float alpha = 1 - see;
		auto byte = [](float v) { return uint8_t(std::clamp(int(v * 255 + 0.5f), 0, 255)); };
		uint8_t* to = &out.rgba[size_t((row * cell + py) * out.size + column * cell + px) * 4];
		to[0] = hot ? byte(std::sqrt(std::min(1.f, warm))) : byte(0.5f + 0.5f * right);
		to[1] = hot ? byte(0.3f * open + 0.7f * got[2]) : byte(0.5f + 0.5f * up);
		to[2] = hot ? byte(0.5f + 0.5f * right) : byte(open);
		to[3] = byte(alpha);
	}
}

int main(int count, char** words)
{
	const std::string what = count > 1 ? words[1] : "puff";
	const int cell = count > 3 ? atoi(words[3]) : 256;
	Picture out{std::vector<uint8_t>(size_t(cell) * cell * Frames * 4), cell * Side};
	Box b;
	const float mid = (N - 1) * 0.5f;
	auto each = [&](auto&& run)
	{
#pragma omp parallel for
		for (int z = 1; z < N - 1; z++) for (int y = 1; y < N - 1; y++) for (int x = 1; x < N - 1; x++) run(at(x, y, z), float(x), float(y), float(z));
	};
	if (what == "puff")
	{
		each([&](int i, float x, float y, float z)
		{
			const float X = x - mid, Y = y - mid, Z = z - mid, r = std::sqrt(X * X + Y * Y + Z * Z);
			const float edge = 21 + 22 * (fbm(x * 0.045f, y * 0.045f, z * 0.045f, 3) - 0.5f);
			b.smoke[i] = std::clamp((edge - r) * 0.35f, 0.f, 1.f) * (0.6f + 0.8f * fbm(x * 0.1f, y * 0.1f, z * 0.1f, 9));
			b.heat[i] = b.smoke[i];
			// Rolls outward, differently everywhere.
			const float push = r > 0.5f && r < 40 ? 1.1f / (r + 6) * std::exp(-r * 0.03f) * 40 : 0;
			b.u[i] = X / (r + 1) * push + 5 * (fbm(x * 0.06f, y * 0.06f, z * 0.06f, 20) - 0.5f);
			b.v[i] = Y / (r + 1) * push + 5 * (fbm(x * 0.06f, y * 0.06f, z * 0.06f, 30) - 0.5f);
			b.w[i] = Z / (r + 1) * push + 5 * (fbm(x * 0.06f, y * 0.06f, z * 0.06f, 40) - 0.5f);
		});
		for (int f = 0; f < Frames; f++)
		{
			draw(b, {mid, mid + 4, 58}, 0.16f, 0.075f, false, 0, cell, out, f);
			for (int k = 0; k < 2; k++)
			{
				each([&](int i, float x, float y, float z)
				{
					const float X = x - mid, Y = y - mid, Z = z - mid;
					b.swell[i] = f < 26 ? 0.05f * b.smoke[i] * std::exp(-(X * X + Y * Y + Z * Z) / 900) * (1 - f / 26.f) : 0;
				});
				b.step(0.8f, 0.004f, 0, 0.5f);
				// Thin parts go first, so it falls apart instead of fading.
				const float lose = f < 12 ? 0 : 0.0008f + 0.00009f * (f - 12);
				each([&](int i, float, float, float) { b.smoke[i] = std::max(0.f, b.smoke[i] * 0.994f - lose); b.heat[i] *= 0.97f; });
			}
		}
	}
	else if (what == "blast")
	{
		each([&](int i, float x, float y, float z)
		{
			const float X = x - mid, Y = y - 38, Z = z - mid, r = std::sqrt(X * X + Y * Y + Z * Z);
			// Ragged from the start: tongues that shoot out ahead of the rest.
			const float n = 1 / (r + 0.5f), tongue = fbm(X * n * 2.6f + 9, Y * n * 2.6f + 9, Z * n * 2.6f + 9, 61);
			const float edge = 8 + 30 * std::max(0.f, tongue - 0.32f) + 16 * (fbm(x * 0.16f, y * 0.16f, z * 0.16f, 5) - 0.5f);
			b.smoke[i] = std::clamp((edge - r) * 0.4f, 0.f, 1.f);
			b.heat[i] = b.smoke[i] * 1.6f;
			const float push = r < 40 ? 7.f * std::exp(-r * 0.06f) : 0;
			const float rough = 0.15f + 3.6f * tongue * tongue + 0.9f * fbm(x * 0.17f, y * 0.17f, z * 0.17f, 50);
			b.u[i] = X / (r + 1) * push * rough;
			b.v[i] = std::max(-0.6f, Y / (r + 1)) * push * rough;
			b.w[i] = Z / (r + 1) * push * rough;
		});
		for (int f = 0; f < Frames; f++)
		{
			draw(b, {mid, 56, 52}, 0.22f, 0.09f, true, 0.045f, cell, out, f);
			for (int k = 0; k < 2; k++)
			{
				each([&](int i, float x, float y, float z) { b.swell[i] = f < 9 ? 0.3f * std::min(1.f, b.heat[i]) * 2.6f * std::pow(fbm(x * 0.17f, y * 0.17f, z * 0.17f, 70 + f / 2), 1.7f) * (1 - f / 9.f) : 0; });
				b.step(0.8f, 0.04f, 0, 0.5f);
				const float lose = f < 26 ? 0 : 0.001f + 0.00022f * (f - 26);
				each([&](int i, float x, float y, float z)
				{
					// What burns out turns to soot, sooner in some places than in others.
					const float here = std::max(0.f, fbm(x * 0.13f, y * 0.13f - f * 0.05f, z * 0.13f, 110) * 5 - 1.6f);
					const float burnt = std::min(b.heat[i], here * (b.heat[i] * (f < 6 ? 0.02f : 0.05f) + (f < 6 ? 0 : 0.008f)));
					b.heat[i] = std::max(0.f, b.heat[i] - burnt);
					if (f < 26 && b.smoke[i] > 0.02f) b.smoke[i] = std::min(1.2f, b.smoke[i] + burnt * 0.25f);
					b.smoke[i] = std::max(0.f, b.smoke[i] * 0.997f - lose);
				});
			}
		}
	}
	else
	{
		// Burns for a while before the first picture, and the last pictures run over into the first ones.
		const int Over = 16;
		Picture extra{std::vector<uint8_t>(out.rgba.size()), out.size};
		for (int f = -40; f < Frames + Over; f++)
		{
			if (f >= 0 && f < Frames) draw(b, {mid, 50, 50}, 0.045f, 0.05f, true, 0.022f, cell, out, f);
			if (f >= Frames) draw(b, {mid, 50, 50}, 0.045f, 0.05f, true, 0.022f, cell, extra, f - Frames);
			for (int k = 0; k < 2; k++)
			{
				each([&](int i, float x, float y, float z)
				{
					const float X = x - mid, Y = (y - 13) * 1.5f, Z = z - mid, r = std::sqrt(X * X + Y * Y + Z * Z);
					const float t = (f * 2 + k) * 0.06f;
					const float feed = std::clamp((21 + 22 * (fbm(x * 0.07f, y * 0.07f - t, z * 0.07f, 80) - 0.5f) - r) * 0.15f, 0.f, 1.f);
					b.heat[i] = std::max(b.heat[i], feed);
					b.smoke[i] = std::max(b.smoke[i], feed * 0.8f);
					b.swell[i] = feed * 0.012f;
					b.u[i] += 0.5f * (fbm(x * 0.05f + t, y * 0.05f - t, z * 0.05f, 90) - 0.5f);
					b.w[i] += 0.5f * (fbm(x * 0.05f - t, y * 0.05f - t, z * 0.05f, 95) - 0.5f);
				});
				b.step(0.6f, 0.17f, 0, 0.5f);
				each([&](int i, float, float, float) { b.heat[i] = std::max(0.f, b.heat[i] * 0.985f - 0.011f); b.smoke[i] = std::max(0.f, b.smoke[i] * 0.985f - 0.008f); });
			}
		}
		for (int f = 0; f < Over; f++) for (int y = 0; y < cell; y++) for (int x = 0; x < cell * 4; x++)
		{
			const size_t i = size_t(f / Side * cell + y) * out.size * 4 + size_t(f % Side * cell) * 4 + x;
			const float t = float(f + 1) / (Over + 1);
			out.rgba[i] = uint8_t(out.rgba[i] * t + extra.rgba[i] * (1 - t) + 0.5f);
		}
	}
	FILE* file = fopen(count > 2 ? words[2] : "out.rgba", "wb");
	fwrite(out.rgba.data(), 1, out.rgba.size(), file);
	fclose(file);
}
