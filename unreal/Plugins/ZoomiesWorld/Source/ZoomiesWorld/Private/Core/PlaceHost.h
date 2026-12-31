// Runs the place builder, which is JavaScript, inside the game. No Unreal here: this file and PlaceHost.cpp are
// compiled and tested on their own, see place/test.
#pragma once

#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace ZoomiesPlace
{
	using FBytes = std::vector<uint8_t>;
	using FShared = std::shared_ptr<const FBytes>;

	struct FWebReply
	{
		// 0 means that nothing came back.
		int Status = 0;
		FBytes Body;
		// "Name: value" on each line.
		std::string Headers;
	};

	struct FPicture
	{
		int Width = 0;
		int Height = 0;
		// Red, green, blue, alpha. Not multiplied by alpha.
		FBytes Pixels;
	};

	/** What the game does for the builder. Every call comes from a thread of the builder, and may be answered from any thread. */
	class IServices
	{
	public:
		virtual ~IServices() = default;
		/** Range is empty or "bytes=0-99". */
		virtual void Fetch(const std::string& Url, const std::string& Range, std::function<void(FWebReply)> Done) = 0;
		virtual void Decode(FBytes Data, std::function<void(FPicture)> Done) = 0;
		/** The text of a script in the plugin's own folder, or of a data file. */
		virtual bool Read(const std::string& Name, FBytes& Out) = 0;
		virtual void Log(const std::string& Line) = 0;
	};

	/** Called on a thread of the builder. */
	using FAnswer = std::function<void(const std::string& Text, std::vector<FShared> Buffers)>;

	/** The builder, wherever it runs: in this program (below), or in one of its own (PlaceRemote.h). */
	class IBuilder
	{
	public:
		/** Waits until every thread has stopped. */
		virtual ~IBuilder() = default;
		/** Plain JSON for the script's onmessage. */
		virtual void Send(const std::string& Json) = 0;
	};

	class FContext;

	/** The builder with its workers, each on a thread of its own. */
	class FHost : public IBuilder
	{
	public:
		FHost(std::shared_ptr<IServices> Services, const std::string& Script, FAnswer Answer);
		virtual ~FHost() override;
		virtual void Send(const std::string& Json) override;

	private:
		std::shared_ptr<FContext> Root;
	};
}
