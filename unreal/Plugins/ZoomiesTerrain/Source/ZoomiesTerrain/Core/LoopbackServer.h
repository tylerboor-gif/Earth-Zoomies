// A very small web server that only this computer can reach. Cesium wants its ground from a web address, and Unreal's own
// server works on the game's thread, where it waits for each open connection in every frame. Plain C++ without Unreal.
#pragma once

#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace ZoomiesTerrain
{
	struct FAnswer
	{
		int Status = 404;
		std::string Type = "text/plain";
		std::vector<std::uint8_t> Body;
	};
	using FReply = std::function<void(FAnswer)>;
	/** Called on the server's thread with the path of a GET. The reply may come later, from any thread, or never. */
	using FHandler = std::function<void(const std::string& Path, FReply Reply)>;

	class FLoopbackServer
	{
	public:
		FLoopbackServer();
		~FLoopbackServer();
		FLoopbackServer(const FLoopbackServer&) = delete;
		FLoopbackServer& operator=(const FLoopbackServer&) = delete;

		/** On 127.0.0.1, at a port that the system picks. */
		bool Start(FHandler InHandler);
		int GetPort() const { return Port; }

	private:
		struct FMail;
		struct FCaller;
		void Run();
		bool Read(int Socket, FCaller& Caller);
		bool Write(int Socket, FCaller& Caller);

		FHandler Handler;
		std::shared_ptr<FMail> Mail;
		std::map<int, std::unique_ptr<FCaller>> Callers;
		std::uint64_t LastId = 0;
		std::thread Thread;
		int Listener = -1;
		int Port = 0;
	};
}
