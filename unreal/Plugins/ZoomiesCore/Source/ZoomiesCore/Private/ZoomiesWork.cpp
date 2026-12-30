#include "ZoomiesWork.h"

#include "HAL/PlatformTime.h"

namespace
{
	TArray<FZoomiesWork::FDone> Done;
	FZoomiesWork* Now = nullptr;
}

FZoomiesWork::FZoomiesWork(const TCHAR* InName) : Name(InName)
{
	if (!IsInGameThread()) { Name = nullptr; return; }
	Around = Now;
	Now = this;
	Began = FPlatformTime::Seconds();
}

FZoomiesWork::~FZoomiesWork()
{
	if (!Name) return;
	const double Took = FPlatformTime::Seconds() - Began;
	Now = Around;
	if (Around) Around->Inside += Took;
	FDone* One = Done.FindByPredicate([this](const FDone& Each) { return Each.Name == Name || FCString::Strcmp(Each.Name, Name) == 0; });
	if (!One) { One = &Done.AddDefaulted_GetRef(); One->Name = Name; }
	One->Milliseconds += (Took - Inside) * 1000;
	++One->Times;
}

TArray<FZoomiesWork::FDone> FZoomiesWork::Take()
{
	return MoveTemp(Done);
}
