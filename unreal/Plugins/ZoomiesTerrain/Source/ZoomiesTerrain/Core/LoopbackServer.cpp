#include "LoopbackServer.h"

#include <algorithm>
#include <arpa/inet.h>
#include <cerrno>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

namespace ZoomiesTerrain
{
	namespace
	{
		constexpr std::size_t LongestRequest = 16384;

		void Prepare(int Socket)
		{
			fcntl(Socket, F_SETFL, fcntl(Socket, F_GETFL, 0) | O_NONBLOCK);
			fcntl(Socket, F_SETFD, FD_CLOEXEC);
		}

		bool Again() { return errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR; }

		std::string Lower(std::string Text)
		{
			for (char& C : Text) if (C >= 'A' && C <= 'Z') C = char(C - 'A' + 'a');
			return Text;
		}
	}

	/** Where finished answers wait for the server's thread. Outlives the server, for answers that come too late. */
	struct FLoopbackServer::FMail
	{
		std::mutex Lock;
		std::map<std::uint64_t, FAnswer> Answers;
		bool bStop = false;
		int Bell[2] = { -1, -1 };

		~FMail() { for (const int End : Bell) if (End >= 0) close(End); }
		void Ring() const { const char One = 1; [[maybe_unused]] const auto Sent = write(Bell[1], &One, 1); }
	};

	struct FLoopbackServer::FCaller
	{
		std::string In;
		std::string Head;
		std::vector<std::uint8_t> Body;
		std::size_t Sent = 0;
		/** The request that is being answered, or 0. */
		std::uint64_t Id = 0;
		bool bWriting = false;
		bool bStay = true;
	};

	FLoopbackServer::FLoopbackServer() = default;

	FLoopbackServer::~FLoopbackServer()
	{
		if (Thread.joinable())
		{
			{
				std::lock_guard<std::mutex> Hold(Mail->Lock);
				Mail->bStop = true;
			}
			Mail->Ring();
			Thread.join();
		}
		for (const auto& [Socket, Caller] : Callers) close(Socket);
		if (Listener >= 0) close(Listener);
	}

	bool FLoopbackServer::Start(FHandler InHandler)
	{
		Mail = std::make_shared<FMail>();
		if (pipe(Mail->Bell) != 0) return false;
		Prepare(Mail->Bell[0]);
		Prepare(Mail->Bell[1]);

		Listener = socket(AF_INET, SOCK_STREAM, 0);
		if (Listener < 0) return false;
		Prepare(Listener);
		sockaddr_in Address{};
		Address.sin_family = AF_INET;
		Address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
		socklen_t Size = sizeof(Address);
		if (bind(Listener, reinterpret_cast<sockaddr*>(&Address), Size) != 0 || listen(Listener, 64) != 0
			|| getsockname(Listener, reinterpret_cast<sockaddr*>(&Address), &Size) != 0) return false;
		Port = ntohs(Address.sin_port);
		Handler = std::move(InHandler);
		Thread = std::thread([this] { Run(); });
		return true;
	}

	void FLoopbackServer::Run()
	{
		std::vector<pollfd> Watched;
		for (;;)
		{
			Watched.clear();
			Watched.push_back({ Mail->Bell[0], POLLIN, 0 });
			Watched.push_back({ Listener, POLLIN, 0 });
			for (const auto& [Socket, Caller] : Callers) Watched.push_back({ Socket, short(Caller->bWriting ? POLLOUT : POLLIN), 0 });
			if (poll(Watched.data(), nfds_t(Watched.size()), -1) < 0 && errno != EINTR) return;

			if (Watched[0].revents)
			{
				char Rings[256];
				while (read(Mail->Bell[0], Rings, sizeof(Rings)) > 0) {}
			}
			std::map<std::uint64_t, FAnswer> Answers;
			{
				std::lock_guard<std::mutex> Hold(Mail->Lock);
				if (Mail->bStop) return;
				Answers.swap(Mail->Answers);
			}

			for (std::size_t I = 2; I < Watched.size(); ++I)
			{
				if (!Watched[I].revents) continue;
				FCaller& Caller = *Callers[Watched[I].fd];
				if (Caller.bWriting ? Write(Watched[I].fd, Caller) : Read(Watched[I].fd, Caller)) continue;
				close(Watched[I].fd);
				Callers.erase(Watched[I].fd);
			}

			for (auto It = Callers.begin(); It != Callers.end();)
			{
				const auto Found = It->second->Id ? Answers.find(It->second->Id) : Answers.end();
				if (Found == Answers.end()) { ++It; continue; }
				FCaller& Caller = *It->second;
				FAnswer& Answer = Found->second;
				Caller.Head = "HTTP/1.1 " + std::to_string(Answer.Status) + (Answer.Status == 200 ? " OK" : " Not Found") + "\r\nContent-Type: " + Answer.Type
					+ "\r\nContent-Length: " + std::to_string(Answer.Body.size()) + "\r\nCache-Control: no-store\r\nConnection: " + (Caller.bStay ? "keep-alive" : "close") + "\r\n\r\n";
				Caller.Body = std::move(Answer.Body);
				Caller.Sent = 0;
				Caller.bWriting = true;
				if (Write(It->first, Caller)) { ++It; continue; }
				close(It->first);
				It = Callers.erase(It);
			}

			if (Watched[1].revents)
			{
				for (int Socket; (Socket = accept(Listener, nullptr, nullptr)) >= 0;)
				{
					Prepare(Socket);
					const int On = 1;
					setsockopt(Socket, IPPROTO_TCP, TCP_NODELAY, &On, sizeof(On));
#ifdef SO_NOSIGPIPE
					setsockopt(Socket, SOL_SOCKET, SO_NOSIGPIPE, &On, sizeof(On));
#endif
					Callers[Socket] = std::make_unique<FCaller>();
				}
			}
		}
	}

	bool FLoopbackServer::Read(int Socket, FCaller& Caller)
	{
		char Part[4096];
		for (;;)
		{
			const auto Got = recv(Socket, Part, sizeof(Part), 0);
			if (Got == 0) return false;
			if (Got < 0) { if (Again()) break; return false; }
			Caller.In.append(Part, std::size_t(Got));
			if (Caller.In.size() > LongestRequest) return false;
		}
		// One at a time: the next request waits until this one is answered.
		if (Caller.Id) return true;
		const std::size_t End = Caller.In.find("\r\n\r\n");
		if (End == std::string::npos) return true;

		const std::string Head = Caller.In.substr(0, End);
		Caller.In.erase(0, End + 4);
		const std::size_t Space = Head.find(' ', 4);
		if (Head.compare(0, 4, "GET ") != 0 || Space == std::string::npos) return false;
		Caller.bStay = Lower(Head).find("\r\nconnection: close") == std::string::npos;
		Caller.Id = ++LastId;
		std::string Path = Head.substr(4, Space - 4);
		Path.erase(std::min(Path.find('?'), Path.size()));
		Handler(Path, [Box = Mail, Id = Caller.Id](FAnswer Answer)
		{
			std::lock_guard<std::mutex> Hold(Box->Lock);
			if (Box->bStop) return;
			Box->Answers[Id] = std::move(Answer);
			Box->Ring();
		});
		return true;
	}

	bool FLoopbackServer::Write(int Socket, FCaller& Caller)
	{
#ifdef MSG_NOSIGNAL
		constexpr int Quiet = MSG_NOSIGNAL;
#else
		constexpr int Quiet = 0;
#endif
		const std::size_t Total = Caller.Head.size() + Caller.Body.size();
		while (Caller.Sent < Total)
		{
			const bool bHead = Caller.Sent < Caller.Head.size();
			const char* From = bHead ? Caller.Head.data() + Caller.Sent : reinterpret_cast<const char*>(Caller.Body.data()) + (Caller.Sent - Caller.Head.size());
			const auto Gone = send(Socket, From, (bHead ? Caller.Head.size() : Total) - Caller.Sent, Quiet);
			if (Gone < 0) return Again();
			Caller.Sent += std::size_t(Gone);
		}
		Caller.bWriting = false;
		Caller.Id = 0;
		Caller.Body.clear();
		if (!Caller.bStay) return false;
		// Another request may have come in with the last one.
		return Caller.In.empty() || Read(Socket, Caller);
	}
}
