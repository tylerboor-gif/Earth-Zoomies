#if defined(__APPLE__) || defined(ZOOMIES_PLACE_TEST)

#include "PlaceHost.h"

// Apple's header drags in all of CoreServices, which has an FVector of its own. Unreal gets past it in the same way.
#pragma push_macro("FVector")
#define FVector AppleFVector
#include <JavaScriptCore/JavaScript.h>
#undef FVector
#pragma pop_macro("FVector")

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <dlfcn.h>
#include <thread>

namespace ZoomiesPlace
{
	using FClock = std::chrono::steady_clock;

	/**
	 * Throws away what a script has left behind. The engine does that by itself only in the middle of work, or from the
	 * run loop of its thread, which ours doesn't have: without this a thread at rest keeps up to a gigabyte.
	 */
	static void Tidy(JSContextRef Js)
	{
		// Apple exports this one without declaring it.
		using FCollect = void (*)(JSContextRef);
		static const FCollect Collect = reinterpret_cast<FCollect>(dlsym(RTLD_DEFAULT, "JSSynchronousGarbageCollectForDebugging"));
		(Collect ? Collect : &JSGarbageCollect)(Js);
	}

	static double Seconds(FClock::time_point From) { return std::chrono::duration<double>(FClock::now() - From).count(); }

	static std::string TextOf(JSContextRef Js, JSValueRef Value)
	{
		JSStringRef Text = JSValueToStringCopy(Js, Value, nullptr);
		if (!Text) return std::string();
		std::vector<char> Room(JSStringGetMaximumUTF8CStringSize(Text));
		const size_t Size = JSStringGetUTF8CString(Text, Room.data(), Room.size());
		JSStringRelease(Text);
		return Size ? std::string(Room.data(), Size - 1) : std::string();
	}

	struct FJsName
	{
		JSStringRef Ref;
		explicit FJsName(const char* Text) : Ref(JSStringCreateWithUTF8CString(Text)) {}
		~FJsName() { JSStringRelease(Ref); }
		FJsName(const FJsName&) = delete;
		FJsName& operator=(const FJsName&) = delete;
	};

	static JSValueRef StringValue(JSContextRef Js, const std::string& Text)
	{
		const FJsName Name(Text.c_str());
		return JSValueMakeString(Js, Name.Ref);
	}

	/** A copy that the script owns from here on. */
	static JSValueRef BufferValue(JSContextRef Js, const uint8_t* Data, size_t Size)
	{
		void* Copy = std::malloc(Size ? Size : 1);
		if (Size) std::memcpy(Copy, Data, Size);
		JSValueRef Error = nullptr;
		JSObjectRef Buffer = JSObjectMakeArrayBufferWithBytesNoCopy(Js, Copy, Size, [](void* Bytes, void*) { std::free(Bytes); }, nullptr, &Error);
		return Buffer ? static_cast<JSValueRef>(Buffer) : JSValueMakeUndefined(Js);
	}

	static FBytes BytesOf(JSContextRef Js, JSValueRef Value)
	{
		FBytes Out;
		if (!JSValueIsObject(Js, Value)) return Out;
		JSObjectRef Object = JSValueToObject(Js, Value, nullptr);
		const size_t Size = JSObjectGetArrayBufferByteLength(Js, Object, nullptr);
		const void* Data = JSObjectGetArrayBufferBytesPtr(Js, Object, nullptr);
		if (Data && Size) Out.assign(static_cast<const uint8_t*>(Data), static_cast<const uint8_t*>(Data) + Size);
		return Out;
	}

	/** Values on the heap are out of the collector's sight, so they are held until the call is over. */
	class FValues
	{
	public:
		explicit FValues(JSContextRef InJs) : Js(InJs) {}
		~FValues() { for (JSValueRef Value : List) JSValueUnprotect(Js, Value); }
		FValues(const FValues&) = delete;
		FValues& operator=(const FValues&) = delete;
		void Add(JSValueRef Value) { JSValueProtect(Js, Value); List.push_back(Value); }
		std::vector<JSValueRef> List;

	private:
		JSContextRef Js;
	};

	/** One script context with its own thread and its own list of things to do. */
	class FContext : public std::enable_shared_from_this<FContext>
	{
	public:
		FContext(std::shared_ptr<IServices> InServices, std::string InScript, FAnswer InAnswer)
			: Services(std::move(InServices)), Script(std::move(InScript)), Answer(std::move(InAnswer)) {}

		void Start() { Thread = std::thread([this] { Run(); }); }

		void Stop()
		{
			{
				const std::lock_guard<std::mutex> Lock(Mutex);
				bStopping = true;
			}
			Wake.notify_all();
			if (Thread.joinable()) Thread.join();
		}

		void Later(std::function<void()> Work, double Wait = 0)
		{
			{
				const std::lock_guard<std::mutex> Lock(Mutex);
				if (bStopping) return;
				Due.emplace(FClock::now() + std::chrono::duration_cast<FClock::duration>(std::chrono::duration<double>(Wait)), std::move(Work));
			}
			Wake.notify_all();
		}

		void Receive(int From, std::string Text, std::vector<FShared> Buffers)
		{
			Later([this, From, Text = std::move(Text), Buffers = std::move(Buffers)]
			{
				FValues Values(Js);
				Values.Add(JSValueMakeNumber(Js, From));
				Values.Add(StringValue(Js, Text));
				for (const FShared& Buffer : Buffers)
				{
					Values.Add(BufferValue(Js, Buffer->data(), Buffer->size()));
					Passed += Buffer->size();
				}
				Call("message", Values.List);
			});
		}

	private:
		void Run()
		{
			JSContextGroupRef Group = JSContextGroupCreate();
			JSGlobalContextRef Global = JSGlobalContextCreateInGroup(Group, nullptr);
			Js = Global;
			{
				const std::lock_guard<std::mutex> Lock(RegistryMutex());
				Registry()[Global] = this;
			}
			Host = JSObjectMake(Js, nullptr, nullptr);
			const FJsName HostName("host");
			JSObjectSetProperty(Js, JSContextGetGlobalObject(Js), HostName.Ref, Host, kJSPropertyAttributeNone, nullptr);
			Offer("log", [](FContext& Self, size_t, const JSValueRef* Values) { Self.Services->Log(TextOf(Self.Js, Values[0])); return 0.0; });
			Offer("now", [](FContext& Self, size_t, const JSValueRef*) { return Seconds(Self.Began) * 1000; });
			Offer("timer", [](FContext& Self, size_t, const JSValueRef* Values)
			{
				const double Id = Self.Number(Values[0]), Wait = Self.Number(Values[1]);
				Self.Later([&Self, Id] { Self.Done(Id, 1, nullptr, std::string()); }, (Wait > 0 ? Wait : 0) / 1000);
				return 0.0;
			});
			// In the middle of long work, where nothing is tidied otherwise.
			Offer("tidy", [](FContext& Self, size_t, const JSValueRef*)
			{
				if (Seconds(Self.Tidied) < 0.7) return 0.0;
				Tidy(Self.Js);
				Self.Tidied = FClock::now();
				return 1.0;
			});
			// An answer that nobody waits for any more is dropped by the script itself.
			Offer("cancel", [](FContext&, size_t, const JSValueRef*) { return 0.0; });
			Offer("fetch", [](FContext& Self, size_t, const JSValueRef* Values)
			{
				const double Id = Self.Number(Values[0]);
				const std::string Url = TextOf(Self.Js, Values[1]);
				if (Url.rfind("game://", 0) == 0)
				{
					// A file that came with the game.
					const auto File = std::make_shared<FBytes>();
					const int Status = Self.Services->Read(Url.substr(7), *File) ? 200 : 404;
					Self.Later([&Self, Id, File, Status] { Self.Done(Id, Status, File.get(), std::string()); });
					return 0.0;
				}
				const std::weak_ptr<FContext> Weak = Self.shared_from_this();
				Self.Services->Fetch(Url, TextOf(Self.Js, Values[2]), [Weak, Id](FWebReply Reply)
				{
					const std::shared_ptr<FContext> Alive = Weak.lock();
					if (!Alive) return;
					FContext* const Raw = Alive.get();
					const auto Kept = std::make_shared<FWebReply>(std::move(Reply));
					Alive->Later([Raw, Id, Kept] { Raw->Done(Id, Kept->Status, &Kept->Body, Kept->Headers); });
				});
				return 0.0;
			});
			Offer("decode", [](FContext& Self, size_t, const JSValueRef* Values)
			{
				const double Id = Self.Number(Values[0]);
				const std::weak_ptr<FContext> Weak = Self.shared_from_this();
				Self.Services->Decode(BytesOf(Self.Js, Values[1]), [Weak, Id](FPicture Picture)
				{
					const std::shared_ptr<FContext> Alive = Weak.lock();
					if (!Alive) return;
					FContext* const Raw = Alive.get();
					const auto Kept = std::make_shared<FPicture>(std::move(Picture));
					Alive->Later([Raw, Id, Kept] { Raw->Done(Id, Kept->Width > 0 ? 1 : 0, &Kept->Pixels, std::to_string(Kept->Width) + "," + std::to_string(Kept->Height)); });
				});
				return 0.0;
			});
			Offer("spawn", [](FContext& Self, size_t, const JSValueRef* Values)
			{
				const int Id = ++Self.LastChild;
				const std::weak_ptr<FContext> Weak = Self.shared_from_this();
				const auto Child = std::make_shared<FContext>(Self.Services, TextOf(Self.Js, Values[0]), [Weak, Id](const std::string& Text, std::vector<FShared> Buffers)
				{
					if (const std::shared_ptr<FContext> Alive = Weak.lock()) Alive->Receive(Id, Text, std::move(Buffers));
				});
				Self.Children[Id] = Child;
				Child->Start();
				return static_cast<double>(Id);
			});
			Offer("end", [](FContext& Self, size_t, const JSValueRef* Values)
			{
				const auto Found = Self.Children.find(static_cast<int>(Self.Number(Values[0])));
				if (Found == Self.Children.end()) return 0.0;
				Found->second->Stop();
				Self.Children.erase(Found);
				return 0.0;
			});
			Offer("post", [](FContext& Self, size_t Count, const JSValueRef* Values)
			{
				const int To = static_cast<int>(Self.Number(Values[0]));
				std::vector<FShared> Buffers;
				for (size_t i = 2; i < Count; i++) Buffers.push_back(std::make_shared<const FBytes>(BytesOf(Self.Js, Values[i])));
				if (!To) Self.Answer(TextOf(Self.Js, Values[1]), std::move(Buffers));
				else if (Self.Children.count(To)) Self.Children[To]->Receive(0, TextOf(Self.Js, Values[1]), std::move(Buffers));
				return 0.0;
			});

			FBytes Source;
			if (Services->Read(Script, Source))
			{
				Source.push_back(0);
				const FJsName Text(reinterpret_cast<const char*>(Source.data())), Name(Script.c_str());
				JSValueRef Error = nullptr;
				JSEvaluateScript(Js, Text.Ref, nullptr, Name.Ref, 1, &Error);
				Report(Error);
			}
			else Services->Log("The script " + Script + " is missing.");

			std::unique_lock<std::mutex> Lock(Mutex);
			bool bUntidy = false;
			double Worked = 0; // seconds since it was last tidy
			const auto Rested = [this] { return bStopping || (!Due.empty() && Due.begin()->first <= FClock::now()); };
			while (!bStopping)
			{
				if (bUntidy && !Rested())
				{
					// A moment of rest. Timers that are far away don't count as work.
					if (Wake.wait_for(Lock, std::chrono::milliseconds(700), Rested)) continue;
					bUntidy = false;
					Lock.unlock();
					Tidy(Js);
					Lock.lock();
				}
				else if (Due.empty()) Wake.wait(Lock);
				else if (Due.begin()->first > FClock::now()) Wake.wait_until(Lock, Due.begin()->first);
				else
				{
					std::function<void()> Work = std::move(Due.begin()->second);
					Due.erase(Due.begin());
					Lock.unlock();
					const FClock::time_point Before = FClock::now();
					Tidied = Before;
					Work();
					Work = nullptr;
					bUntidy = true;
					// On a trip no thread rests for long, and each would pile up as much again as it needs. A tile leaves half a gigabyte.
					Worked += Seconds(std::max(Before, Tidied));
					// Whoever only hands things on works for a moment, and the engine sees too late that each of them weighs fifty megabytes.
					if (Worked > 1.0 || Passed > 150000000)
					{
						Tidy(Js);
						Worked = 0;
						Passed = 0;
						bUntidy = false;
					}
					Lock.lock();
				}
			}
			Lock.unlock();
			for (auto& [Id, Child] : Children) Child->Stop();
			Children.clear();
			{
				const std::lock_guard<std::mutex> Guard(RegistryMutex());
				Registry().erase(Global);
			}
			JSGlobalContextRelease(Global);
			JSContextGroupRelease(Group);
		}

		using FOffer = double (*)(FContext&, size_t, const JSValueRef*);

		/** The engine's callbacks carry no data of ours, so each name has its own small function. */
		void Offer(const char* Name, FOffer Work)
		{
			Offers[Name] = Work;
			const FJsName Text(Name);
			JSObjectSetProperty(Js, Host, Text.Ref, JSObjectMakeFunctionWithCallback(Js, Text.Ref, &FContext::Called), kJSPropertyAttributeNone, nullptr);
		}

		static JSValueRef Called(JSContextRef Context, JSObjectRef Function, JSObjectRef, size_t Count, const JSValueRef Values[], JSValueRef*)
		{
			FContext* Self = nullptr;
			{
				const std::lock_guard<std::mutex> Lock(RegistryMutex());
				const auto Found = Registry().find(JSContextGetGlobalContext(Context));
				if (Found != Registry().end()) Self = Found->second;
			}
			if (!Self) return JSValueMakeUndefined(Context);
			const FJsName Key("name");
			const auto Offered = Self->Offers.find(TextOf(Context, JSObjectGetProperty(Context, Function, Key.Ref, nullptr)));
			if (Offered == Self->Offers.end()) return JSValueMakeUndefined(Context);
			// Missing values read as undefined.
			std::vector<JSValueRef> All(Values, Values + Count);
			while (All.size() < 3) All.push_back(JSValueMakeUndefined(Context));
			return JSValueMakeNumber(Context, Offered->second(*Self, Count, All.data()));
		}

		double Number(JSValueRef Value) const { return JSValueToNumber(Js, Value, nullptr); }

		void Done(double Id, int Status, const FBytes* Body, const std::string& Words)
		{
			FValues Values(Js);
			Values.Add(JSValueMakeNumber(Js, Id));
			Values.Add(JSValueMakeNumber(Js, Status));
			Values.Add(Body ? BufferValue(Js, Body->data(), Body->size()) : JSValueMakeUndefined(Js));
			Values.Add(StringValue(Js, Words));
			Call("done", Values.List);
		}

		void Call(const char* Name, const std::vector<JSValueRef>& Values)
		{
			const FJsName Text(Name);
			JSValueRef Error = nullptr, Function = JSObjectGetProperty(Js, Host, Text.Ref, nullptr);
			if (!JSValueIsObject(Js, Function)) return;
			JSObjectCallAsFunction(Js, JSValueToObject(Js, Function, nullptr), Host, Values.size(), Values.data(), &Error);
			Report(Error);
		}

		void Report(JSValueRef Error)
		{
			if (!Error) return;
			std::string Line = Script + ": " + TextOf(Js, Error);
			if (JSValueIsObject(Js, Error))
			{
				const FJsName Key("stack");
				Line += "\n" + TextOf(Js, JSObjectGetProperty(Js, JSValueToObject(Js, Error, nullptr), Key.Ref, nullptr));
			}
			Services->Log(Line);
		}

		static std::map<JSGlobalContextRef, FContext*>& Registry() { static std::map<JSGlobalContextRef, FContext*> All; return All; }
		static std::mutex& RegistryMutex() { static std::mutex One; return One; }

		std::shared_ptr<IServices> Services;
		std::string Script;
		FAnswer Answer;
		std::thread Thread;
		std::mutex Mutex;
		std::condition_variable Wake;
		std::multimap<FClock::time_point, std::function<void()>> Due;
		bool bStopping = false;
		std::map<int, std::shared_ptr<FContext>> Children;
		int LastChild = 0;
		FClock::time_point Tidied; // or when the work at hand began
		size_t Passed = 0; // bytes that came in since it was last tidy
		std::map<std::string, FOffer> Offers;
		JSContextRef Js = nullptr;
		JSObjectRef Host = nullptr;
		FClock::time_point Began = FClock::now();
	};

	FHost::FHost(std::shared_ptr<IServices> Services, const std::string& Script, FAnswer Answer)
		: Root(std::make_shared<FContext>(std::move(Services), Script, std::move(Answer)))
	{
		Root->Start();
	}

	FHost::~FHost() { Root->Stop(); }

	void FHost::Send(const std::string& Json) { Root->Receive(0, Json, {}); }
}

#endif
