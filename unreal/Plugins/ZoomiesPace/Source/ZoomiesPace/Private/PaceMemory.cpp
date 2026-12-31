#include "PaceMemory.h"

#if PLATFORM_MAC
#include <libproc.h>
#include <unistd.h>
#endif

double PaceMemory::Helpers()
{
	double Bytes = 0;
#if PLATFORM_MAC
	pid_t Children[64] = {};
	const int Count = FMath::Min(proc_listchildpids(getpid(), Children, sizeof(Children)), static_cast<int>(UE_ARRAY_COUNT(Children)));
	for (int I = 0; I < Count; ++I)
	{
		rusage_info_v2 Used = {};
		if (Children[I] > 0 && proc_pid_rusage(Children[I], RUSAGE_INFO_V2, reinterpret_cast<rusage_info_t*>(&Used)) == 0) Bytes += static_cast<double>(Used.ri_phys_footprint);
	}
#endif
	return Bytes / (1 << 30);
}
