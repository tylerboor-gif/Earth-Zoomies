// Runs the bundled place builder in WebKit's own script engine, the one a Mac has, with downloads by curl.
// usage: host <folder of scripts> <script> <json to send>... ; answers go to answer-N.bin and to the screen.
#include "../../unreal/Plugins/ZoomiesWorld/Source/ZoomiesWorld/Private/Core/PlaceRemote.h"

#include <curl/curl.h>
#include <csetjmp>
#include <cstdio>
#include <jpeglib.h>
#include <png.h>
#include <webp/decode.h>

#include <chrono>
#include <condition_variable>
#include <cstring>
#include <fstream>
#include <iostream>
#include <thread>

using namespace ZoomiesPlace;

class FCurlServices : public IServices
{
public:
	explicit FCurlServices(std::string InFolder) : Folder(std::move(InFolder)) {}

	void Fetch(const std::string& Url, const std::string& Range, std::function<void(FWebReply)> Done) override
	{
		std::thread([Url, Range, Done = std::move(Done)]
		{
			FWebReply Reply;
			CURL* Curl = curl_easy_init();
			curl_easy_setopt(Curl, CURLOPT_URL, Url.c_str());
			curl_easy_setopt(Curl, CURLOPT_FOLLOWLOCATION, 1L);
			curl_easy_setopt(Curl, CURLOPT_NOSIGNAL, 1L);
			curl_easy_setopt(Curl, CURLOPT_TIMEOUT, 30L);
			curl_easy_setopt(Curl, CURLOPT_ACCEPT_ENCODING, "");
			if (!Range.empty()) curl_easy_setopt(Curl, CURLOPT_RANGE, Range.substr(6).c_str());
			curl_easy_setopt(Curl, CURLOPT_WRITEFUNCTION, +[](char* Data, size_t Size, size_t Count, void* To) { static_cast<FBytes*>(To)->insert(static_cast<FBytes*>(To)->end(), Data, Data + Size * Count); return Size * Count; });
			curl_easy_setopt(Curl, CURLOPT_WRITEDATA, &Reply.Body);
			curl_easy_setopt(Curl, CURLOPT_HEADERFUNCTION, +[](char* Data, size_t Size, size_t Count, void* To) { if (std::memchr(Data, ':', Size * Count)) static_cast<std::string*>(To)->append(Data, Size * Count); return Size * Count; });
			curl_easy_setopt(Curl, CURLOPT_HEADERDATA, &Reply.Headers);
			const CURLcode Result = curl_easy_perform(Curl);
			long Status = 0;
			curl_easy_getinfo(Curl, CURLINFO_RESPONSE_CODE, &Status);
			if (Result == CURLE_OK) Reply.Status = static_cast<int>(Status);
			else Reply.Headers = curl_easy_strerror(Result);
			curl_easy_cleanup(Curl);
			Done(std::move(Reply));
		}).detach();
	}

	void Decode(FBytes Data, std::function<void(FPicture)> Done) override
	{
		std::thread([Data = std::move(Data), Done = std::move(Done)] { Done(Picture(Data)); }).detach();
	}

	bool Read(const std::string& Name, FBytes& Out) override
	{
		std::ifstream File(Folder + "/" + Name, std::ios::binary);
		if (!File) return false;
		Out.assign(std::istreambuf_iterator<char>(File), {});
		return true;
	}

	void Log(const std::string& Line) override { std::cerr << "[place] " + Line + "\n"; }

private:
	static FPicture Picture(const FBytes& Data)
	{
		FPicture Out;
		if (Data.size() > 12 && !std::memcmp(Data.data(), "\x89PNG", 4))
		{
			png_image Image{};
			Image.version = PNG_IMAGE_VERSION;
			if (png_image_begin_read_from_memory(&Image, Data.data(), Data.size()))
			{
				Image.format = PNG_FORMAT_RGBA;
				Out.Pixels.resize(PNG_IMAGE_SIZE(Image));
				if (png_image_finish_read(&Image, nullptr, Out.Pixels.data(), 0, nullptr)) Out.Width = static_cast<int>(Image.width), Out.Height = static_cast<int>(Image.height);
			}
		}
		else if (Data.size() > 12 && !std::memcmp(Data.data() + 8, "WEBP", 4))
		{
			if (uint8_t* Pixels = WebPDecodeRGBA(Data.data(), Data.size(), &Out.Width, &Out.Height))
			{
				Out.Pixels.assign(Pixels, Pixels + size_t(Out.Width) * Out.Height * 4);
				WebPFree(Pixels);
			}
		}
		else if (Data.size() > 3 && Data[0] == 0xff && Data[1] == 0xd8)
		{
			struct FTrap { jpeg_error_mgr Base; std::jmp_buf Back; } Trap;
			jpeg_decompress_struct Jpeg;
			Jpeg.err = jpeg_std_error(&Trap.Base);
			Trap.Base.error_exit = [](j_common_ptr Info) { std::longjmp(reinterpret_cast<FTrap*>(Info->err)->Back, 1); };
			if (setjmp(Trap.Back)) { jpeg_destroy_decompress(&Jpeg); return FPicture(); }
			jpeg_create_decompress(&Jpeg);
			jpeg_mem_src(&Jpeg, Data.data(), Data.size());
			jpeg_read_header(&Jpeg, TRUE);
			Jpeg.out_color_space = JCS_EXT_RGBA;
			jpeg_start_decompress(&Jpeg);
			Out.Pixels.resize(size_t(Jpeg.output_width) * Jpeg.output_height * 4);
			while (Jpeg.output_scanline < Jpeg.output_height)
			{
				uint8_t* Row = Out.Pixels.data() + size_t(Jpeg.output_scanline) * Jpeg.output_width * 4;
				jpeg_read_scanlines(&Jpeg, &Row, 1);
			}
			Out.Width = static_cast<int>(Jpeg.output_width);
			Out.Height = static_cast<int>(Jpeg.output_height);
			jpeg_finish_decompress(&Jpeg);
			jpeg_destroy_decompress(&Jpeg);
		}
		return Out;
	}

	std::string Folder;
};

int main(int Count, char** Words)
{
	curl_global_init(CURL_GLOBAL_ALL);
	std::mutex Mutex;
	std::condition_variable Wake;
	int Answers = 0, Better = 0;
	const int Asked = Count - 3;
	const auto Began = std::chrono::steady_clock::now();
	const FAnswer Take = [&](const std::string& Text, std::vector<FShared> Buffers)
	{
		const std::lock_guard<std::mutex> Lock(Mutex);
		std::cout << std::chrono::duration<double>(std::chrono::steady_clock::now() - Began).count() << " s: " << Text << "\n";
		const bool bBetter = Text.find("\"op\":\"better\"") != std::string::npos;
		bool bSecond = false;
		for (const FShared& Buffer : Buffers)
		{
			std::cout << "  " << Buffer->size() << " bytes\n";
			std::ofstream((bBetter ? "better-" : Text.find("\"op\":\"photo\"") == std::string::npos ? "answer-" : bSecond ? "lawn-" : "photo-") + std::to_string(bBetter ? Better : Answers) + ".bin", std::ios::binary).write(reinterpret_cast<const char*>(Buffer->data()), static_cast<std::streamsize>(Buffer->size()));
			bSecond = true;
		}
		// Better roofs come on their own, beside the answers.
		if (bBetter)
		{
			Better++;
			return;
		}
		Answers++;
		Wake.notify_all();
	};
	const auto Services = std::make_shared<FCurlServices>(Words[1]);
	std::unique_ptr<IBuilder> Host;
	// In a program of its own, as on a Mac, if there is one.
	if (const char* const Program = std::getenv("PLACE_WORKER")) Host = FRemote::Start(Program, Words[1], Services, Words[2], Take, [] { std::cerr << "the worker is gone\n"; });
	else Host = std::make_unique<FHost>(Services, Words[2], Take);
	if (!Host) { std::cout << "the worker didn't start\n"; return 1; }
	// One after the other, or all at once from the so-manieth on.
	const char* const Together = std::getenv("PLACE_TOGETHER");
	int Due = 0;
	for (int i = 0; i < Asked; i++)
	{
		Host->Send(Words[3 + i]);
		// Claims have no answer.
		if (std::string(Words[3 + i]).find("\"op\":\"claims\"") != std::string::npos) continue;
		Due++;
		if (Together && i + 1 >= std::atoi(Together) && i + 1 < Asked) continue;
		std::unique_lock<std::mutex> Lock(Mutex);
		if (!Wake.wait_for(Lock, std::chrono::seconds(120), [&] { return Answers >= Due; })) { std::cout << "no answer\n"; return 1; }
	}
	// To see what it keeps when it rests.
	if (const char* const Rest = std::getenv("PLACE_REST")) std::this_thread::sleep_for(std::chrono::seconds(std::atoi(Rest)));
	return 0;
}
