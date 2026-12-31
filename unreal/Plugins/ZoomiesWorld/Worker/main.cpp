// The place builder as a program of its own, which the game starts. Built by build.sh beside this file.
#include "../Source/ZoomiesWorld/Private/Core/PlaceRemote.h"

#include <chrono>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iterator>

using namespace ZoomiesPlace;

/** Only for the test: a script that reads its own folder and nothing else. */
class FTestServices : public IServices
{
public:
	explicit FTestServices(std::string InFolder) : Folder(std::move(InFolder)) {}
	virtual void Fetch(const std::string&, const std::string&, std::function<void(FWebReply)> Done) override { Done({}); }
	virtual void Decode(FBytes, std::function<void(FPicture)> Done) override { Done({}); }
	virtual bool Read(const std::string& Name, FBytes& Out) override
	{
		std::ifstream File(Folder + "/" + Name, std::ios::binary);
		if (!File) return false;
		Out.assign(std::istreambuf_iterator<char>(File), {});
		return true;
	}
	virtual void Log(const std::string& Line) override
	{
		std::puts(Line.c_str());
		std::fflush(stdout);
		const std::lock_guard<std::mutex> Lock(Mutex);
		bSpoke = bSpoke || Line.find("the engine test took") != std::string::npos;
		Wake.notify_all();
	}
	bool Wait()
	{
		std::unique_lock<std::mutex> Lock(Mutex);
		return Wake.wait_for(Lock, std::chrono::seconds(20), [this] { return bSpoke; });
	}

private:
	const std::string Folder;
	std::mutex Mutex;
	std::condition_variable Wake;
	bool bSpoke = false;
};

int main(int Count, char** Words)
{
	if (Count == 4 && !std::strcmp(Words[1], "--serve")) Serve(3, Words[2], Words[3]);
	if (Count == 3 && !std::strcmp(Words[1], "--test"))
	{
		const auto Services = std::make_shared<FTestServices>(Words[2]);
		bool bWorked;
		{
			const FHost Host(Services, "builder.js", [](const std::string&, std::vector<FShared>) {});
			bWorked = Services->Wait();
		}
		return bWorked ? 0 : 1;
	}
	std::fputs("The game starts this by itself.\n", stderr);
	return 2;
}
