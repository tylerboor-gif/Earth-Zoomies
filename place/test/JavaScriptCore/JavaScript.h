// The part of JavaScriptCore's public C interface that PlaceHost.cpp uses. On a Mac the system's own header is taken.
// The Linux package has these functions in its library, but no header for them.
#pragma once
#include <cstddef>
// Apple's header brings in all of CoreServices, which has an FVector of its own (CarbonCore/NumberFormatting.h).
struct FVector { short start; short length; };
typedef struct FVector FVector;
extern "C" {
typedef const struct OpaqueJSContextGroup* JSContextGroupRef;
typedef const struct OpaqueJSContext* JSContextRef;
typedef struct OpaqueJSContext* JSGlobalContextRef;
typedef struct OpaqueJSString* JSStringRef;
typedef struct OpaqueJSClass* JSClassRef;
typedef const struct OpaqueJSValue* JSValueRef;
typedef struct OpaqueJSValue* JSObjectRef;
typedef unsigned JSPropertyAttributes;
enum { kJSPropertyAttributeNone = 0 };
typedef JSValueRef (*JSObjectCallAsFunctionCallback)(JSContextRef, JSObjectRef, JSObjectRef, size_t, const JSValueRef[], JSValueRef*);
typedef void (*JSTypedArrayBytesDeallocator)(void*, void*);
JSContextGroupRef JSContextGroupCreate(void);
void JSContextGroupRelease(JSContextGroupRef);
JSGlobalContextRef JSGlobalContextCreateInGroup(JSContextGroupRef, JSClassRef);
void JSGlobalContextRelease(JSGlobalContextRef);
JSObjectRef JSContextGetGlobalObject(JSContextRef);
JSGlobalContextRef JSContextGetGlobalContext(JSContextRef);
JSValueRef JSEvaluateScript(JSContextRef, JSStringRef, JSObjectRef, JSStringRef, int, JSValueRef*);
JSStringRef JSStringCreateWithUTF8CString(const char*);
void JSStringRelease(JSStringRef);
size_t JSStringGetMaximumUTF8CStringSize(JSStringRef);
size_t JSStringGetUTF8CString(JSStringRef, char*, size_t);
JSValueRef JSValueMakeUndefined(JSContextRef);
JSValueRef JSValueMakeNumber(JSContextRef, double);
JSValueRef JSValueMakeString(JSContextRef, JSStringRef);
double JSValueToNumber(JSContextRef, JSValueRef, JSValueRef*);
JSStringRef JSValueToStringCopy(JSContextRef, JSValueRef, JSValueRef*);
JSObjectRef JSValueToObject(JSContextRef, JSValueRef, JSValueRef*);
bool JSValueIsObject(JSContextRef, JSValueRef);
JSObjectRef JSObjectMake(JSContextRef, JSClassRef, void*);
JSObjectRef JSObjectMakeFunctionWithCallback(JSContextRef, JSStringRef, JSObjectCallAsFunctionCallback);
JSValueRef JSObjectGetProperty(JSContextRef, JSObjectRef, JSStringRef, JSValueRef*);
void JSObjectSetProperty(JSContextRef, JSObjectRef, JSStringRef, JSValueRef, JSPropertyAttributes, JSValueRef*);
JSValueRef JSObjectCallAsFunction(JSContextRef, JSObjectRef, JSObjectRef, size_t, const JSValueRef[], JSValueRef*);
JSObjectRef JSObjectMakeArrayBufferWithBytesNoCopy(JSContextRef, void*, size_t, JSTypedArrayBytesDeallocator, void*, JSValueRef*);
void* JSObjectGetArrayBufferBytesPtr(JSContextRef, JSObjectRef, JSValueRef*);
size_t JSObjectGetArrayBufferByteLength(JSContextRef, JSObjectRef, JSValueRef*);
void JSValueProtect(JSContextRef, JSValueRef);
void JSValueUnprotect(JSContextRef, JSValueRef);
void JSGarbageCollect(JSContextRef);
}
