#pragma once

#include <atomic>
#include <functional>

#include "Containers/Ticker.h"
#include "CoreMinimal.h"

class IHttpRequest;

/**
 * Downloads that never leave their address in the log, because it says where the player is. Asks again when the network
 * stumbles, and not for long when there is none. Make it on the game thread; Get may be called on any.
 */
class FQuietDownloads : public TSharedFromThis<FQuietDownloads, ESPMode::ThreadSafe>
{
public:
	/** On the game thread, with the HTTP status, or 0 if there was no answer. */
	using FDone = TFunction<void(int32 /*Status*/, const TArray<uint8>& /*File*/)>;

	FQuietDownloads();

	void Get(const FString& Url, FDone Done);
	/** Drops everything under way. On the game thread. */
	void Stop();
	bool IsStopped() const { return bStopped; }

private:
	void Try(const FString& Url, int32 Attempt, FDone Done);

	/** Only the game thread touches these. */
	TMap<uint32, TSharedPtr<IHttpRequest, ESPMode::ThreadSafe>> UnderWay;
	uint32 LastId = 0;
	/** Until when one attempt is enough, because the last one found no internet. */
	double OfflineUntil = 0.0;
	std::atomic<bool> bStopped = false;
};
