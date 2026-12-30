#include "QuietDownloads.h"

#include "Async/Async.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"

namespace
{
	constexpr int32 Attempts = 3;
	/** Seconds for one attempt. Cesium gives up on its tile after 30, and two of these have to fit in. */
	constexpr float Patience = 10.0f;
	constexpr double OfflinePause = 10.0;

	void Later(float Seconds, TFunction<void()> Do)
	{
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Do = MoveTemp(Do)](float) { Do(); return false; }), Seconds);
	}
}

FQuietDownloads::FQuietDownloads()
{
	FHttpModule::Get();
}

void FQuietDownloads::Get(const FString& Url, FDone Done)
{
	AsyncTask(ENamedThreads::GameThread, [Self = AsShared(), Url, Done = MoveTemp(Done)] { Self->Try(Url, 1, Done); });
}

void FQuietDownloads::Try(const FString& Url, int32 Attempt, FDone Done)
{
	if (bStopped) return;
	const uint32 Id = ++LastId;
	const TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(Url);
	Request->SetVerb(TEXT("GET"));
	// Unreal writes the address of a request that times out to the log. So it gets no time limit from Unreal, and is
	// called off here instead.
	Request->SetTimeout(0.0f);
	UnderWay.Add(Id, Request);
	Later(Patience, [Weak = AsWeak(), Id]
	{
		const TSharedPtr<FQuietDownloads, ESPMode::ThreadSafe> Self = Weak.Pin();
		const TSharedPtr<IHttpRequest, ESPMode::ThreadSafe> Slow = Self ? Self->UnderWay.FindRef(Id) : nullptr;
		if (Slow) Slow->CancelRequest();
	});

	Request->OnProcessRequestComplete().BindLambda([Self = AsShared(), Id, Url, Attempt, Done = MoveTemp(Done), Began = FPlatformTime::Seconds()](FHttpRequestPtr, FHttpResponsePtr Response, bool bWorked)
	{
		Self->UnderWay.Remove(Id);
		if (Self->bStopped) return;
		const int32 Status = bWorked && Response.IsValid() ? Response->GetResponseCode() : 0;
		if (Status == 200)
		{
			Self->OfflineUntil = 0.0;
			Done(Status, Response->GetContent());
			return;
		}

		const double Now = FPlatformTime::Seconds();
		const bool bSlow = Now - Began > Patience * 0.9f;
		// Only a network that failed or a busy server gets better by asking again.
		const bool bWorthIt = (Status == 0 || Status == 429 || Status >= 500) && Now > Self->OfflineUntil;
		if (bWorthIt && Attempt < (bSlow ? 2 : Attempts))
		{
			Later(0.5f * Attempt, [Self, Url, Attempt, Done] { Self->Try(Url, Attempt + 1, Done); });
			return;
		}
		if (Status == 0) Self->OfflineUntil = Now + OfflinePause;
		Done(Status, {});
	});
	Request->ProcessRequest();
}

void FQuietDownloads::Stop()
{
	bStopped = true;
	TMap<uint32, TSharedPtr<IHttpRequest, ESPMode::ThreadSafe>> Dropped = MoveTemp(UnderWay);
	UnderWay.Reset();
	for (const auto& [Id, Request] : Dropped)
	{
		Request->OnProcessRequestComplete().Unbind();
		Request->CancelRequest();
	}
}
