// The place builder in a program of its own. Unreal's editor may not run compiled scripts, which makes the script
// engine five times slower. A small program that is signed for it may. See Worker/build.sh in this plugin.
// No Unreal here. Both ends are compiled from the same files: the game, and Worker/main.cpp.
#pragma once

#include "PlaceHost.h"

#include <atomic>
#include <condition_variable>
#include <deque>
#include <thread>

namespace ZoomiesPlace
{
	/** Messages over a socket between the two programs. Sending never waits. */
	class FWire
	{
	public:
		enum EKind : uint32_t { Send = 1, FetchDone, DecodeDone, Answer = 11, Fetch, Decode, Log };

		struct FMessage
		{
			uint32_t Kind = 0;
			uint64_t Id = 0;
			std::vector<FShared> Parts;
			std::string Text(size_t Part) const { return Part < Parts.size() ? std::string(Parts[Part]->begin(), Parts[Part]->end()) : std::string(); }
		};

		explicit FWire(int InSocket);
		~FWire();
		FWire(const FWire&) = delete;
		FWire& operator=(const FWire&) = delete;

		void Post(FMessage Message);
		/** Waits for the next message. False once the other end is gone. For one thread only. */
		bool Next(FMessage& Out);
		/** Nothing is sent or received from here on. */
		void Close();

		static FShared Bytes(const std::string& Text) { return std::make_shared<const FBytes>(Text.begin(), Text.end()); }

	private:
		bool Write(const void* Data, size_t Size);
		bool Read(void* Data, size_t Size);
		void Run();

		const int Socket;
		std::mutex Mutex;
		std::condition_variable Wake;
		std::deque<FMessage> Queue;
		bool bClosed = false;
		std::thread Writer;
	};

	/** The game's end. */
	class FRemote : public IBuilder
	{
	public:
		/** Null if the program doesn't start. Lost is called on a thread, once, should it stop by itself later. */
		static std::unique_ptr<FRemote> Start(const std::string& Program, const std::string& Folder, std::shared_ptr<IServices> Services, const std::string& Script, FAnswer Answer, std::function<void()> Lost);
		virtual ~FRemote() override;
		virtual void Send(const std::string& Json) override;

	private:
		FRemote() = default;

		std::shared_ptr<FWire> Wire;
		std::thread Reader;
		std::atomic<bool> bStopping = false;
		int Process = 0;
	};

	/** The other end: runs the script until the game closes the socket. */
	void Serve(int Socket, const std::string& Folder, const std::string& Script);
}
