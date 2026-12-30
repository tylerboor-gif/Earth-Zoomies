// Lets Cesium's own library, the one the game uses, load the ground from our server with real elevation tiles.
// It checks heights at known places, counts what a view needs, and draws the views it is given. See cesium.sh.
#include <Cesium3DTilesSelection/IPrepareRendererResources.h>
#include <Cesium3DTilesSelection/Tile.h>
#include <Cesium3DTilesSelection/Tileset.h>
#include <Cesium3DTilesSelection/ViewState.h>
#include <Cesium3DTilesSelection/ViewUpdateResult.h>
#include <CesiumAsync/IAssetAccessor.h>
#include <CesiumAsync/IAssetRequest.h>
#include <CesiumAsync/IAssetResponse.h>
#include <CesiumAsync/ITaskProcessor.h>
#include <CesiumGeospatial/Ellipsoid.h>
#include <CesiumGltf/AccessorView.h>
#include <CesiumGltfContent/GltfUtilities.h>
#include <CesiumUtility/CreditSystem.h>
#include <glm/gtc/matrix_inverse.hpp>

#include <arpa/inet.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <sys/socket.h>
#include <unistd.h>

#define STB_IMAGE_IMPLEMENTATION
#define STB_IMAGE_STATIC
#include <stb_image.h>

#include "LoopbackServer.h"
#include "TerrainService.h"
#include "ZoomiesGeo.h"

using namespace Cesium3DTilesSelection;
using namespace CesiumAsync;
using CesiumGeospatial::Cartographic;
using CesiumGeospatial::Ellipsoid;

class FPool
{
public:
	explicit FPool(int Count) { for (int I = 0; I < Count; ++I) Threads.emplace_back([this] { Run(); }); }
	~FPool() { { std::lock_guard Hold(Lock); bStop = true; } Bell.notify_all(); for (auto& T : Threads) T.join(); }
	void Add(std::function<void()> Job) { { std::lock_guard Hold(Lock); Jobs.push_back(std::move(Job)); } Bell.notify_one(); }
private:
	void Run()
	{
		for (;;)
		{
			std::function<void()> Job;
			{
				std::unique_lock Hold(Lock);
				Bell.wait(Hold, [this] { return bStop || !Jobs.empty(); });
				if (bStop) return;
				Job = std::move(Jobs.front()); Jobs.pop_front();
			}
			Job();
		}
	}
	std::mutex Lock; std::condition_variable Bell; std::deque<std::function<void()>> Jobs; bool bStop = false; std::vector<std::thread> Threads;
};

static std::vector<std::uint8_t> ReadFile(const std::string& Name)
{
	std::ifstream File(Name, std::ios::binary);
	return { (std::istreambuf_iterator<char>(File)), {} };
}

/** An answer over a real connection, as Unreal would get it. */
class FWebRequest : public IAssetRequest, public IAssetResponse
{
public:
	FWebRequest(const std::string& InUrl) : Url(InUrl)
	{
		const std::size_t Colon = InUrl.find(':', 5), Slash = InUrl.find('/', Colon);
		const int Socket = socket(AF_INET, SOCK_STREAM, 0);
		sockaddr_in To{}; To.sin_family = AF_INET; To.sin_addr.s_addr = htonl(INADDR_LOOPBACK); To.sin_port = htons(std::uint16_t(std::stoi(InUrl.substr(Colon + 1))));
		if (connect(Socket, reinterpret_cast<sockaddr*>(&To), sizeof(To)) == 0)
		{
			const std::string Ask = "GET " + InUrl.substr(Slash) + " HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n";
			send(Socket, Ask.data(), Ask.size(), MSG_NOSIGNAL);
			std::string All; char Part[65536];
			for (ssize_t N; (N = recv(Socket, Part, sizeof(Part), 0)) > 0;) All.append(Part, std::size_t(N));
			const std::size_t End = All.find("\r\n\r\n");
			if (End != std::string::npos) { Status = std::uint16_t(std::stoi(All.substr(9, 3))); Body.assign(reinterpret_cast<const std::byte*>(All.data() + End + 4), reinterpret_cast<const std::byte*>(All.data() + All.size())); }
		}
		close(Socket);
	}
	const std::string& method() const override { return Get; }
	const std::string& url() const override { return Url; }
	const HttpHeaders& headers() const override { return None; }
	const IAssetResponse* response() const override { return this; }
	std::uint16_t statusCode() const override { return Status; }
	std::string contentType() const override { return {}; }
	std::span<const std::byte> data() const override { return Body; }
private:
	std::string Get = "GET", Url; HttpHeaders None; std::uint16_t Status = 0; std::vector<std::byte> Body;
};

class FWeb : public IAssetAccessor
{
public:
	Future<std::shared_ptr<IAssetRequest>> get(const AsyncSystem& Async, const std::string& Url, const std::vector<THeader>&) override
	{
		return Async.createFuture<std::shared_ptr<IAssetRequest>>([&](const auto& Promise) { Pool.Add([Promise, Url] { Promise.resolve(std::make_shared<FWebRequest>(Url)); }); });
	}
	Future<std::shared_ptr<IAssetRequest>> request(const AsyncSystem& Async, const std::string&, const std::string& Url, const std::vector<THeader>& Headers, const std::span<const std::byte>&) override { return get(Async, Url, Headers); }
	void tick() noexcept override {}
	FPool Pool{ 16 };
};

class FTasks : public ITaskProcessor
{
public:
	void startTask(std::function<void()> Job) override { Pool.Add(std::move(Job)); }
	FPool Pool{ 4 };
};

struct FPart { std::vector<glm::dvec3> Points; std::vector<glm::dvec3> Normals; std::vector<std::uint32_t> Indices; };

class FPrepare : public IPrepareRendererResources
{
public:
	Future<TileLoadResultAndRenderResources> prepareInLoadThread(const AsyncSystem& Async, TileLoadResult&& Result, const glm::dmat4& Transform, const std::any&) override
	{
		auto* Part = new FPart;
		if (auto* Model = std::get_if<CesiumGltf::Model>(&Result.contentKind))
		{
			const glm::dmat4 Up = CesiumGltfContent::GltfUtilities::applyGltfUpAxisTransform(*Model, CesiumGltfContent::GltfUtilities::applyRtcCenter(*Model, Transform));
			Model->forEachPrimitiveInScene(-1, [&](const CesiumGltf::Model& M, const CesiumGltf::Node&, const CesiumGltf::Mesh&, const CesiumGltf::MeshPrimitive& P, const glm::dmat4& Node)
			{
				const glm::dmat4 All = Up * Node;
				const auto Normal = P.attributes.find("NORMAL");
				const CesiumGltf::AccessorView<glm::vec3> Points(M, P.attributes.at("POSITION"));
				for (std::int64_t I = 0; I < Points.size(); ++I) Part->Points.emplace_back(All * glm::dvec4(glm::dvec3(Points[I]), 1.0));
				if (Normal != P.attributes.end())
				{
					const CesiumGltf::AccessorView<glm::vec3> Normals(M, Normal->second);
					for (std::int64_t I = 0; I < Normals.size(); ++I) Part->Normals.push_back(glm::normalize(glm::dvec3(All * glm::dvec4(glm::dvec3(Normals[I]), 0.0))));
				}
				const CesiumGltf::AccessorView<std::uint16_t> Short(M, P.indices);
				const CesiumGltf::AccessorView<std::uint32_t> Long(M, P.indices);
				if (Short.status() == CesiumGltf::AccessorViewStatus::Valid) for (std::int64_t I = 0; I < Short.size(); ++I) Part->Indices.push_back(Short[I]);
				else for (std::int64_t I = 0; I < Long.size(); ++I) Part->Indices.push_back(Long[I]);
			});
		}
		return Async.createResolvedFuture(TileLoadResultAndRenderResources{ std::move(Result), Part });
	}
	void* prepareInMainThread(Tile&, void* Part) override { return Part; }
	void free(Tile&, void* A, void* B) noexcept override { delete static_cast<FPart*>(A ? A : B); }
	void attachRasterInMainThread(const Tile&, std::int32_t, const CesiumRasterOverlays::RasterOverlayTile&, void*, const glm::dvec2&, const glm::dvec2&) override {}
	void detachRasterInMainThread(const Tile&, std::int32_t, const CesiumRasterOverlays::RasterOverlayTile&, void*) noexcept override {}
	void* prepareRasterInLoadThread(CesiumImage::ImageAsset&, const std::any&) override { return nullptr; }
	void* prepareRasterInMainThread(CesiumRasterOverlays::RasterOverlayTile&, void*) override { return nullptr; }
	void freeRaster(const CesiumRasterOverlays::RasterOverlayTile&, void*, void*) noexcept override {}
};

struct FView { std::string Name; double Lat, Lon, Above, Heading, Pitch; };
constexpr int PictureWidth = 1600, PictureHeight = 900;

struct FCamera
{
	glm::dvec3 At, Forward, Right, Up;
	double Focal = PictureWidth / 2.0;   // 90 degrees across, as in the game
	FCamera(const FView& V, double Ground)
	{
		At = Ellipsoid::WGS84.cartographicToCartesian(Cartographic::fromDegrees(V.Lon, V.Lat, Ground + V.Above));
		const double La = V.Lat * Zoomies::Radians, Lo = V.Lon * Zoomies::Radians, He = V.Heading * Zoomies::Radians, Pi = V.Pitch * Zoomies::Radians;
		const glm::dvec3 E(-sin(Lo), cos(Lo), 0), N(-sin(La) * cos(Lo), -sin(La) * sin(Lo), cos(La)), U(cos(La) * cos(Lo), cos(La) * sin(Lo), sin(La));
		Forward = (E * sin(He) + N * cos(He)) * cos(Pi) + U * sin(Pi);
		Right = glm::normalize(glm::cross(Forward, U));
		Up = glm::cross(Right, Forward);
	}
	ViewState View() const { return ViewState(At, Forward, Up, glm::dvec2(PictureWidth, PictureHeight), 2 * atan(PictureWidth / 2.0 / Focal), 2 * atan(PictureHeight / 2.0 / Focal), Ellipsoid::WGS84); }
};

/** A plain picture: sunlit ground coloured by height, sky where there is none, red where the back of a triangle shows. */
static void Draw(const std::vector<Tile::ConstPointer>& Tiles, const FCamera& Camera, const std::string& Name)
{
	std::vector<float> Depth(PictureWidth * PictureHeight, 1e30f);
	std::vector<std::uint8_t> Picture(PictureWidth * PictureHeight * 3);
	for (std::size_t I = 0; I < Picture.size(); I += 3) { Picture[I] = 150; Picture[I + 1] = 190; Picture[I + 2] = 230; }
	const glm::dvec3 Zenith = Ellipsoid::WGS84.geodeticSurfaceNormal(Camera.At), Sun = glm::normalize(Zenith * 0.6 - Camera.Right * 0.8 - glm::cross(Zenith, Camera.Right) * 0.2);
	for (const auto& Tile : Tiles)
	{
		const TileRenderContent* Content = Tile->getContent().getRenderContent();
		const auto* Part = Content ? static_cast<const FPart*>(Content->getRenderResources()) : nullptr;
		if (!Part) continue;
		std::vector<glm::dvec3> Seen; std::vector<double> High;
		for (const glm::dvec3& P : Part->Points)
		{
			const glm::dvec3 D = P - Camera.At;
			Seen.emplace_back(glm::dot(D, Camera.Right), glm::dot(D, Camera.Up), glm::dot(D, Camera.Forward));
			High.push_back(Ellipsoid::WGS84.cartesianToCartographic(P).value_or(Cartographic(0, 0, 0)).height);
		}
		for (std::size_t T = 0; T + 2 < Part->Indices.size(); T += 3)
		{
			const std::uint32_t I[3] = { Part->Indices[T], Part->Indices[T + 1], Part->Indices[T + 2] };
			if (Seen[I[0]].z < 0.2 || Seen[I[1]].z < 0.2 || Seen[I[2]].z < 0.2) continue;
			double X[3], Y[3];
			for (int K = 0; K < 3; ++K) { X[K] = PictureWidth / 2.0 + Seen[I[K]].x / Seen[I[K]].z * Camera.Focal; Y[K] = PictureHeight / 2.0 - Seen[I[K]].y / Seen[I[K]].z * Camera.Focal; }
			const double Area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
			if (std::abs(Area) < 1e-9) continue;
			const int Left = std::max(0, int(std::ceil(std::min({ X[0], X[1], X[2] }) - .5))), RightMost = std::min(PictureWidth - 1, int(std::floor(std::max({ X[0], X[1], X[2] }) - .5)));
			const int Top = std::max(0, int(std::ceil(std::min({ Y[0], Y[1], Y[2] }) - .5))), Bottom = std::min(PictureHeight - 1, int(std::floor(std::max({ Y[0], Y[1], Y[2] }) - .5)));
			for (int J = Top; J <= Bottom; ++J) for (int C = Left; C <= RightMost; ++C)
			{
				const double Px = C + .5, Py = J + .5;
				const double B1 = ((Px - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Py - Y[0])) / Area, B2 = ((X[1] - X[0]) * (Py - Y[0]) - (Px - X[0]) * (Y[1] - Y[0])) / Area, B0 = 1 - B1 - B2;
				if (B0 < 0 || B1 < 0 || B2 < 0) continue;
				const double Z = 1 / (B0 / Seen[I[0]].z + B1 / Seen[I[1]].z + B2 / Seen[I[2]].z);
				float& Nearest = Depth[J * PictureWidth + C];
				if (Z >= Nearest) continue;
				Nearest = float(Z);
				const glm::dvec3 N = Part->Normals.empty() ? Zenith : glm::normalize(Part->Normals[I[0]] * B0 + Part->Normals[I[1]] * B1 + Part->Normals[I[2]] * B2);
				const double H = High[I[0]] * B0 + High[I[1]] * B1 + High[I[2]] * B2, Light = 0.35 + 0.75 * std::max(0.0, glm::dot(N, Sun)), Fog = 1 - std::exp(-Z / 90000);
				glm::dvec3 Paint = glm::mix(glm::dvec3(96, 120, 70), glm::dvec3(150, 140, 125), std::clamp(H / 2500, 0.0, 1.0));
				Paint = glm::mix(Paint, glm::dvec3(245, 248, 252), std::clamp((H - 2700) / 500, 0.0, 1.0) * std::clamp((glm::dot(N, Zenith) - .55) * 5, 0.0, 1.0));
				Paint = Area < 0 ? glm::mix(Paint * Light, glm::dvec3(150, 190, 230), Fog) : glm::dvec3(255, 0, 0);
				for (int K = 0; K < 3; ++K) Picture[(J * PictureWidth + C) * 3 + K] = std::uint8_t(std::clamp(Paint[K], 0.0, 255.0));
			}
		}
	}
	std::ofstream File(Name, std::ios::binary);
	File << "P6\n" << PictureWidth << ' ' << PictureHeight << "\n255\n";
	File.write(reinterpret_cast<const char*>(Picture.data()), std::streamsize(Picture.size()));
}

int main(int Count, char** Args)
{
	const std::string Folder = Args[1], Cache = Folder + "/sheets/";
	std::filesystem::create_directories(Cache);
	ZoomiesTerrain::FSeas Seas;
	const auto SeaBytes = ReadFile("Content/Data/seas.bin");
	if (!Seas.Load(SeaBytes.data(), SeaBytes.size())) return 1;
	const auto Geoid = ReadFile("../ZoomiesCore/Content/Data/egm96-degree.bin");
	const auto SeaLevel = [&Geoid](double Lat, double Lon) { return Zoomies::SeaLevel(Geoid.data(), Lat, Lon); };

	std::atomic<int> Pictures = 0, Built = 0;
	std::atomic<long> Micros = 0;
	FPool Downloads(16), Workers(4);
	ZoomiesTerrain::FHelpers Helpers;
	Helpers.SeaLevel = SeaLevel;
	Helpers.Work = [&](std::function<void()> Job) { Workers.Add([&, Job = std::move(Job)] { const auto Start = std::chrono::steady_clock::now(); Job(); Micros += long(std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - Start).count()); }); };
	Helpers.Fetch = [&](const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::FPixels)> Done)
	{
		++Pictures;
		Downloads.Add([&, Key, Done]
		{
			const std::string Path = std::to_string(Key.Zoom) + "/" + std::to_string(Key.X) + "/" + std::to_string(Key.Y) + ".png", Name = Cache + std::to_string(Key.Zoom) + "-" + std::to_string(Key.X) + "-" + std::to_string(Key.Y) + ".png";
			if (!std::filesystem::exists(Name) && std::system(("curl -fsS --retry 2 -m 20 -o " + Name + ".part https://elevation-tiles-prod.s3.amazonaws.com/terrarium/" + Path + " && mv " + Name + ".part " + Name).c_str()) != 0) std::printf("no picture\n");
			const auto Bytes = ReadFile(Name);
			ZoomiesTerrain::FPixels Out;
			int W = 0, H = 0, N = 0;
			if (stbi_uc* Data = Bytes.empty() ? nullptr : stbi_load_from_memory(Bytes.data(), int(Bytes.size()), &W, &H, &N, 4)) { Out.Bytes.assign(Data, Data + W * H * 4); stbi_image_free(Data); }
			Done(std::move(Out));
		});
	};
	const auto Service = std::make_shared<ZoomiesTerrain::FTerrainService>(Helpers, Seas);
	ZoomiesTerrain::FLoopbackServer Server;
	Server.Start([&](const std::string& Path, ZoomiesTerrain::FReply Reply)
	{
		if (Path == "/t/layer.json") { const std::string Json = ZoomiesTerrain::LayerJson(); Reply({ 200, "application/json", { Json.begin(), Json.end() } }); return; }
		ZoomiesTerrain::FTile Tile;
		if (std::sscanf(Path.c_str(), "/t/%d/%d/%d.terrain", &Tile.Level, &Tile.X, &Tile.Y) != 3 || !Tile.IsOnEarth()) { std::printf("asked for %s\n", Path.c_str()); Reply({}); return; }
		++Built;
		Service->MakeTile(Tile, [Reply](std::vector<std::uint8_t> Mesh) { Reply({ 200, "application/octet-stream", std::move(Mesh) }); });
	});

	AsyncSystem Async(std::make_shared<FTasks>());
	TilesetExternals Externals{ std::make_shared<FWeb>(), std::make_shared<FPrepare>(), Async, std::make_shared<CesiumUtility::CreditSystem>() };
	const double Error = Count > 2 ? std::atof(Args[2]) : 4;
	TilesetOptions Options;
	Options.maximumScreenSpaceError = Error;
	Options.maximumCachedBytes = 1024LL * 1024 * 1024;
	int Failures = 0;
	Options.loadErrorCallback = [&](const TilesetLoadFailureDetails& Details) { ++Failures; std::printf("Cesium: %s\n", Details.message.c_str()); };
	{
		Tileset Ground(Externals, "http://127.0.0.1:" + std::to_string(Server.GetPort()) + "/t/layer.json", Options);

		struct FPlace { const char* Name; double Lat, Lon, Metres, Slack; };
		const std::vector<FPlace> Places = {
			{ "Mount Everest", 27.98806, 86.92522, 8849, 140 }, { "Matterhorn", 45.97639, 7.65861, 4478, 230 }, { "Half Dome", 37.74604, -119.53294, 2694, 25 },
			{ "Mount Fuji", 35.36083, 138.7275, 3776, 60 }, { "Kilimanjaro", -3.07583, 37.35333, 5895, 30 }, { "Mount Vinson", -78.5254, -85.6171, 4892, 2300 },
			{ "Dead Sea", 31.5, 35.48, -430, 20 }, { "Death Valley, Badwater", 36.2303, -116.7676, -85, 10 }, { "Atlantic", 30, -40, 0, 0.1 }, { "North Sea", 56, 3, 0, 0.1 },
			{ "Caspian Sea", 40, 51, -28, 2 }, { "Lake Michigan", 42.5, -87, 176, 1 }, { "Denver capitol", 39.7393, -104.9848, 1609, 10 }, { "Westminster", 51.4995, -0.1335, 5, 8 },
			{ "South Pole", -89.9999, 0, 2835, 5 }, { "North Pole", 89.9999, 0, 0, 0.1 }, { "Fiji, by the date line", -16.85, 179.98, 200, 400 } };
		std::vector<Cartographic> Spots;
		for (const FPlace& P : Places) Spots.push_back(Cartographic::fromDegrees(P.Lon, P.Lat, 0));
		auto Sampling = Ground.sampleHeightMostDetailed(Spots);
		const auto Began = std::chrono::steady_clock::now();
		const auto Seconds = [&](auto Since) { return std::chrono::duration<double>(std::chrono::steady_clock::now() - Since).count(); };
		if (Count <= 3) while (!Sampling.isReady() && Seconds(Began) < 80) { Async.dispatchMainThreadTasks(); Ground.updateViewGroup(Ground.getDefaultViewGroup(), {}); Ground.loadTiles(); std::this_thread::sleep_for(std::chrono::milliseconds(5)); }
		if (Sampling.isReady())
		{
			const SampleHeightResult Result = Sampling.wait();
			for (std::size_t I = 0; I < Places.size(); ++I)
			{
				const FPlace& P = Places[I];
				const double Altitude = Result.positions[I].height - SeaLevel(P.Lat, P.Lon);
				double Ours = -9999; std::atomic<bool> bCame = false;
				Service->FindAltitude(P.Lat, P.Lon, [&](double A) { Ours = A; bCame = true; });
				for (int K = 0; !bCame && K < 4000; ++K) std::this_thread::sleep_for(std::chrono::milliseconds(5));
				const bool bGood = Result.sampleSuccess[I] && std::abs(Altitude - P.Metres) <= P.Slack && std::abs(Altitude - Ours) < 3;
				Failures += !bGood;
				std::printf("%-26s %8.1f m on the ground Cesium built, %8.1f m by FindHeight, %6.0f m in the books %s\n", P.Name, Altitude, Ours, P.Metres, bGood ? "" : " <-- WRONG");
			}
			std::printf("%.1f s, %d tiles, %d pictures\n", Seconds(Began), int(Built), int(Pictures));
		}

		for (int A = 3; A < Count; ++A)
		{
			FView View; char Name[64];
			if (std::sscanf(Args[A], "%63[^=]=%lf,%lf,%lf,%lf,%lf", Name, &View.Lat, &View.Lon, &View.Above, &View.Heading, &View.Pitch) != 6) continue;
			double Height = 0; std::atomic<bool> bCame = false;
			Service->FindAltitude(View.Lat, View.Lon, [&](double H) { Height = H; bCame = true; });
			while (!bCame) std::this_thread::sleep_for(std::chrono::milliseconds(5));
			const FCamera Camera(View, Height + SeaLevel(View.Lat, View.Lon));
			const auto Start = std::chrono::steady_clock::now();
			const int TilesBefore = Built, PicturesBefore = Pictures; const long MicrosBefore = Micros;
			const ViewUpdateResult* Result = nullptr;
			for (int Quiet = 0; Quiet < 20 && Seconds(Start) < 60;)
			{
				Async.dispatchMainThreadTasks();
				Result = &Ground.updateViewGroup(Ground.getDefaultViewGroup(), { Camera.View() });
				Ground.loadTiles();
				Quiet = Ground.computeLoadProgress() >= 100 ? Quiet + 1 : 0;
				std::this_thread::sleep_for(std::chrono::milliseconds(5));
			}
			int Finest = 0;
			for (const auto& Tile : Result->tilesToRenderThisFrame) if (const auto* Id = std::get_if<CesiumGeometry::QuadtreeTileID>(&Tile->getTileID())) Finest = std::max(Finest, int(Id->level));
			std::printf("%-12s error %.0f: draws %zu tiles, finest level %d; loaded %d tiles and %d pictures in %.1f s, %.1f ms of work a tile\n", Name, Error, Result->tilesToRenderThisFrame.size(), Finest,
				int(Built) - TilesBefore, int(Pictures) - PicturesBefore, Seconds(Start), double(Micros - MicrosBefore) / 1000 / std::max(1, int(Built) - TilesBefore));
			Draw(Result->tilesToRenderThisFrame, Camera, Folder + "/" + Name + ".ppm");
		}
	}
	for (int I = 0; I < 50; ++I) { Async.dispatchMainThreadTasks(); std::this_thread::sleep_for(std::chrono::milliseconds(2)); }
	Service->Stop();
	std::printf(Failures ? "%d WRONG\n" : "All good\n", Failures);
	std::fflush(stdout);
	_exit(Failures != 0);
}
