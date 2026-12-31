#if defined(__APPLE__) || defined(ZOOMIES_PLACE_TEST)

#include "PlaceRemote.h"

#include <cerrno>
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <fstream>
#include <iterator>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

#if defined(__APPLE__)
#include <TargetConditionals.h>
#endif
// A phone doesn't let a game start programs.
#if !defined(__APPLE__) || TARGET_OS_OSX
#define ZOOMIES_PLACE_SPAWN 1
#include <spawn.h>
#else
#define ZOOMIES_PLACE_SPAWN 0
#endif

#ifndef MSG_NOSIGNAL
#define MSG_NOSIGNAL 0
#endif

namespace ZoomiesPlace
{
	static const uint32_t Mark = 0x5a504c57;
	// A photograph takes 64 MB. Anything far beyond that is a broken message.
	static const uint64_t MostBytes = uint64_t(1) << 30, MostParts = 64;

	struct FHead
	{
		uint32_t Mark = 0, Kind = 0;
		uint64_t Id = 0, Parts = 0;
	};

	FWire::FWire(int InSocket) : Socket(InSocket)
	{
#if defined(SO_NOSIGPIPE)
		const int On = 1;
		setsockopt(Socket, SOL_SOCKET, SO_NOSIGPIPE, &On, sizeof On);
#endif
		const int Room = 1 << 20;
		setsockopt(Socket, SOL_SOCKET, SO_SNDBUF, &Room, sizeof Room);
		setsockopt(Socket, SOL_SOCKET, SO_RCVBUF, &Room, sizeof Room);
		Writer = std::thread([this] { Run(); });
	}

	FWire::~FWire()
	{
		Close();
		Writer.join();
		close(Socket);
	}

	void FWire::Close()
	{
		{
			const std::lock_guard<std::mutex> Lock(Mutex);
			bClosed = true;
		}
		shutdown(Socket, SHUT_RDWR);
		Wake.notify_all();
	}

	void FWire::Post(FMessage Message)
	{
		{
			const std::lock_guard<std::mutex> Lock(Mutex);
			if (bClosed) return;
			Queue.push_back(std::move(Message));
		}
		Wake.notify_all();
	}

	bool FWire::Write(const void* Data, size_t Size)
	{
		const char* At = static_cast<const char*>(Data);
		while (Size)
		{
			const ssize_t Sent = send(Socket, At, Size, MSG_NOSIGNAL);
			if (Sent < 0 && errno == EINTR) continue;
			if (Sent <= 0) return false;
			At += Sent;
			Size -= static_cast<size_t>(Sent);
		}
		return true;
	}

	bool FWire::Read(void* Data, size_t Size)
	{
		char* At = static_cast<char*>(Data);
		while (Size)
		{
			const ssize_t Got = recv(Socket, At, Size, 0);
			if (Got < 0 && errno == EINTR) continue;
			if (Got <= 0) return false;
			At += Got;
			Size -= static_cast<size_t>(Got);
		}
		return true;
	}

	void FWire::Run()
	{
		std::unique_lock<std::mutex> Lock(Mutex);
		while (true)
		{
			Wake.wait(Lock, [this] { return bClosed || !Queue.empty(); });
			if (bClosed) return;
			const FMessage Message = std::move(Queue.front());
			Queue.pop_front();
			Lock.unlock();
			FHead Head;
			Head.Mark = Mark;
			Head.Kind = Message.Kind;
			Head.Id = Message.Id;
			Head.Parts = Message.Parts.size();
			std::vector<uint64_t> Sizes;
			for (const FShared& Part : Message.Parts) Sizes.push_back(Part->size());
			bool bWorked = Write(&Head, sizeof Head) && Write(Sizes.data(), Sizes.size() * sizeof(uint64_t));
			for (const FShared& Part : Message.Parts) bWorked = bWorked && Write(Part->data(), Part->size());
			Lock.lock();
			// The reader sees that the other end is gone, and says so.
			if (!bWorked) bClosed = true;
		}
	}

	bool FWire::Next(FMessage& Out)
	{
		FHead Head;
		if (!Read(&Head, sizeof Head) || Head.Mark != Mark || Head.Parts > MostParts) return false;
		std::vector<uint64_t> Sizes(Head.Parts);
		if (!Read(Sizes.data(), Sizes.size() * sizeof(uint64_t))) return false;
		Out.Kind = Head.Kind;
		Out.Id = Head.Id;
		Out.Parts.clear();
		for (const uint64_t Size : Sizes)
		{
			if (Size > MostBytes) return false;
			const auto Part = std::make_shared<FBytes>(Size);
			if (!Read(Part->data(), Size)) return false;
			Out.Parts.push_back(Part);
		}
		return true;
	}

	std::unique_ptr<FRemote> FRemote::Start(const std::string& Program, const std::string& Folder, std::shared_ptr<IServices> Services, const std::string& Script, FAnswer Answer, std::function<void()> Lost)
	{
#if ZOOMIES_PLACE_SPAWN
		if (access(Program.c_str(), X_OK)) return nullptr;
		int Ends[2];
		if (socketpair(AF_UNIX, SOCK_STREAM, 0, Ends)) return nullptr;
		for (const int End : Ends) fcntl(End, F_SETFD, FD_CLOEXEC);
		// The program finds its socket at number 3, and nothing else of the game's.
		posix_spawn_file_actions_t Files;
		posix_spawn_file_actions_init(&Files);
		posix_spawn_file_actions_adddup2(&Files, Ends[1], 3);
		for (int i = 0; i < 3; i++) posix_spawn_file_actions_addopen(&Files, i, "/dev/null", O_RDWR, 0);
		posix_spawnattr_t How;
		posix_spawnattr_init(&How);
#if defined(__APPLE__)
		posix_spawnattr_setflags(&How, POSIX_SPAWN_CLOEXEC_DEFAULT);
#endif
		std::vector<std::string> Words = { Program, "--serve", Folder, Script };
		std::vector<char*> Pointers;
		for (std::string& Word : Words) Pointers.push_back(Word.data());
		Pointers.push_back(nullptr);
		// It needs nothing of the game's surroundings.
		char* Nothing[] = { nullptr };
		pid_t Process = 0;
		// Number 3 may be one of ours already, and copying a socket onto itself would leave it closed.
		int Given = Ends[1];
		if (Given == 3)
		{
			Given = fcntl(3, F_DUPFD_CLOEXEC, 10);
			posix_spawn_file_actions_destroy(&Files);
			posix_spawn_file_actions_init(&Files);
			posix_spawn_file_actions_adddup2(&Files, Given, 3);
			for (int i = 0; i < 3; i++) posix_spawn_file_actions_addopen(&Files, i, "/dev/null", O_RDWR, 0);
		}
		const int Failed = posix_spawn(&Process, Program.c_str(), &Files, &How, Pointers.data(), Nothing);
		posix_spawn_file_actions_destroy(&Files);
		posix_spawnattr_destroy(&How);
		close(Ends[1]);
		if (Given != Ends[1]) close(Given);
		if (Failed)
		{
			close(Ends[0]);
			return nullptr;
		}
		std::unique_ptr<FRemote> Self(new FRemote);
		Self->Process = Process;
		Self->Wire = std::make_shared<FWire>(Ends[0]);
		Self->Reader = std::thread([Raw = Self.get(), Wire = Self->Wire, Services = std::move(Services), Answer = std::move(Answer), Lost = std::move(Lost)]
		{
			FWire::FMessage Message;
			while (Wire->Next(Message))
			{
				const uint64_t Id = Message.Id;
				if (Message.Kind == FWire::Log) Services->Log(Message.Text(0));
				else if (Message.Kind == FWire::Answer && !Message.Parts.empty())
				{
					const std::string Text = Message.Text(0);
					Message.Parts.erase(Message.Parts.begin());
					Answer(Text, std::move(Message.Parts));
				}
				else if (Message.Kind == FWire::Fetch) Services->Fetch(Message.Text(0), Message.Text(1), [Wire, Id](FWebReply Reply)
				{
					Wire->Post({ FWire::FetchDone, Id, { FWire::Bytes(std::to_string(Reply.Status)), FWire::Bytes(Reply.Headers), std::make_shared<const FBytes>(std::move(Reply.Body)) } });
				});
				else if (Message.Kind == FWire::Decode && !Message.Parts.empty()) Services->Decode(FBytes(*Message.Parts[0]), [Wire, Id](FPicture Picture)
				{
					Wire->Post({ FWire::DecodeDone, Id, { FWire::Bytes(std::to_string(Picture.Width)), FWire::Bytes(std::to_string(Picture.Height)), std::make_shared<const FBytes>(std::move(Picture.Pixels)) } });
				});
				Message = {};
			}
			if (!Raw->bStopping) Lost();
		});
		return Self;
#else
		return nullptr;
#endif
	}

	FRemote::~FRemote()
	{
		bStopping = true;
		Wire->Close();
		if (Reader.joinable()) Reader.join();
		// It ends by itself once its socket is closed.
		for (int i = 0; Process > 0 && i < 200; i++)
		{
			if (waitpid(Process, nullptr, WNOHANG)) return;
			if (i == 100) kill(Process, SIGKILL);
			std::this_thread::sleep_for(std::chrono::milliseconds(5));
		}
	}

	void FRemote::Send(const std::string& Json) { Wire->Post({ FWire::Send, 0, { FWire::Bytes(Json) } }); }

	namespace
	{
		/** What the script asks for, passed on to the game. Files it reads by itself. */
		class FFarServices : public IServices
		{
		public:
			FFarServices(FWire& InWire, std::string InFolder) : Wire(InWire), Folder(std::move(InFolder)) {}

			virtual void Fetch(const std::string& Url, const std::string& Range, std::function<void(FWebReply)> Done) override
			{
				uint64_t Id;
				{
					const std::lock_guard<std::mutex> Lock(Mutex);
					Id = ++Last;
					Fetches[Id] = std::move(Done);
				}
				Wire.Post({ FWire::Fetch, Id, { FWire::Bytes(Url), FWire::Bytes(Range) } });
			}

			virtual void Decode(FBytes Data, std::function<void(FPicture)> Done) override
			{
				uint64_t Id;
				{
					const std::lock_guard<std::mutex> Lock(Mutex);
					Id = ++Last;
					Pictures[Id] = std::move(Done);
				}
				Wire.Post({ FWire::Decode, Id, { std::make_shared<const FBytes>(std::move(Data)) } });
			}

			virtual bool Read(const std::string& Name, FBytes& Out) override
			{
				std::ifstream File(Folder + "/" + Name, std::ios::binary);
				if (!File) return false;
				Out.assign(std::istreambuf_iterator<char>(File), {});
				return true;
			}

			virtual void Log(const std::string& Line) override { Wire.Post({ FWire::Log, 0, { FWire::Bytes(Line) } }); }

			void Done(const FWire::FMessage& Message)
			{
				if (Message.Parts.size() < 3) return;
				if (Message.Kind == FWire::FetchDone)
				{
					if (const auto Work = Take(Fetches, Message.Id)) Work({ std::atoi(Message.Text(0).c_str()), FBytes(*Message.Parts[2]), Message.Text(1) });
				}
				else if (const auto Work = Take(Pictures, Message.Id)) Work({ std::atoi(Message.Text(0).c_str()), std::atoi(Message.Text(1).c_str()), FBytes(*Message.Parts[2]) });
			}

		private:
			template <typename T> T Take(std::map<uint64_t, T>& From, uint64_t Id)
			{
				const std::lock_guard<std::mutex> Lock(Mutex);
				const auto Found = From.find(Id);
				if (Found == From.end()) return nullptr;
				T Work = std::move(Found->second);
				From.erase(Found);
				return Work;
			}

			FWire& Wire;
			const std::string Folder;
			std::mutex Mutex;
			uint64_t Last = 0;
			std::map<uint64_t, std::function<void(FWebReply)>> Fetches;
			std::map<uint64_t, std::function<void(FPicture)>> Pictures;
		};
	}

	void Serve(int Socket, const std::string& Folder, const std::string& Script)
	{
		FWire Wire(Socket);
		const auto Services = std::make_shared<FFarServices>(Wire, Folder);
		FHost Host(Services, Script, [&Wire](const std::string& Text, std::vector<FShared> Buffers)
		{
			Buffers.insert(Buffers.begin(), FWire::Bytes(Text));
			Wire.Post({ FWire::Answer, 0, std::move(Buffers) });
		});
		FWire::FMessage Message;
		while (Wire.Next(Message))
		{
			if (Message.Kind == FWire::Send) Host.Send(Message.Text(0));
			else Services->Done(Message);
			Message = {};
		}
		// The game is gone, or wants no more. A script in the middle of a tile isn't waited for.
		std::_Exit(0);
	}
}

#endif
