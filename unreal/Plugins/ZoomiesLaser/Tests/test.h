#pragma once
#include <cstdio>
inline int failed = 0, passed = 0;
#define CHECK(x) ((x) ? void(passed++) : void((failed++, printf("FAILED %s:%d  %s\n", __FILE__, __LINE__, #x))))
inline int done(const char* name)
{
	printf("%s: %d passed, %d failed\n", name, passed, failed);
	return failed ? 1 : 0;
}
