"""Says which compiled files would fail to link, without the engine's own binaries. Run after compiling on Linux.
usage: link_check.py <engine folder> <project folder>
For every name that a module takes from elsewhere, finds the module that owns it and checks two things: that our Build.cs
lists that module (compiling works without it, linking doesn't), and that the name is exported (it carries SOMETHING_API)."""
import collections, ctypes, os, re, subprocess, sys

engine, project = map(os.path.abspath, sys.argv[1:3])
run = lambda *a, **k: subprocess.run(a, capture_output=True, text=True, **k).stdout


def modules(root):
    for folder, sub, files in os.walk(root):
        sub[:] = [s for s in sub if s not in ('Intermediate', 'Binaries', 'Content', 'Programs', 'NotForLicensees')]
        for f in files:
            if f.lower().endswith('.build.cs'): yield f[:-9], folder


where = dict(m for r in ('Engine/Source/Runtime', 'Engine/Source/Developer', 'Engine/Source/Editor', 'Engine/Plugins') for m in modules(f'{engine}/{r}'))
ours = {n: d for n, d in modules(project) if '/CesiumForUnreal/' not in d}
where |= dict(modules(project))
api = {n.upper() + '_API': n for n in where}

# Which module declares each class, and which names in it are exported.
classes, exported, whole = collections.defaultdict(set), collections.defaultdict(set), {}
declares = re.compile(r'^\s*(?:template\s*<.*>\s*)?(?:class|struct|enum class|namespace)\s+(?:alignas\([^)]*\)\s*|UE_\w+(?:\([^)]*\))?\s+)*(?:(\w+_API)\s+)?(\w+)\b(?!.*;\s*$)', re.M)
says = re.compile(r'\b(\w+_API)\b([^;{]*)')
made = f'{engine}/Engine/Intermediate/Build/Linux/UnrealEditor/Inc'
places = list(where.items()) + [(n, f'{made}/{n}') for n in os.listdir(made) if n in where]
for name, folder in places:
    for at, sub, files in os.walk(folder):
        sub[:] = [s for s in sub if s not in ('Private', 'ThirdParty') or name in ours or name.startswith('Cesium')]
        for f in files:
            if not f.endswith(('.h', '.inl')) or '/ThirdParty/' in at: continue
            text = open(f'{at}/{f}', encoding='utf8', errors='replace').read()
            short = re.search(r'#define UE_API (\w+_API)', text)
            if short: text = re.sub(r'\bUE_API\b', short[1], text)
            exported_logs = re.findall(r'(\w+_API)\s+DECLARE_LOG_CATEGORY_EXTERN\(\s*(\w+)', text) + re.findall(r'DECLARE_LOG_CATEGORY_EXTERN\(\s*(\w+)[^)]*?,\s*\w+\s*,\s*\w+\s*,\s*(\w+_API)', text)
            for a, b in exported_logs:
                if api.get(a) == name: exported[b].add(name)
            for m in declares.finditer(text):
                classes[m[2]].add(name)
                if m[1] and api.get(m[1]) == name: whole[m[2]] = name
            for m in says.finditer(text):
                if api.get(m[1]) == name:
                    for word in re.findall(r'(~?\w+)\s*(?:\(|$|=|\[)', m[2].strip()) + re.findall(r'(operator[^\s(]*)', m[2]) + re.findall(r'(\w+)\s*$', m[2].strip()): exported[word].add(name)

# Looked up by hand: exported through a macro, from another module's header, or with a class that has no vtable of its own to check.
fine = re.compile(r'UEStrongObjectPtr_Private::ReleaseUObject|::ValidateGeneratedRepEnums\(|::PrivateRegisterAttributes\(|^FReply::FReply\(bool\)|^IsInAsyncLoadingThread$|^LLMTagDeclaration_|^vtable for (FRadialDamageEvent|FKS\w+Elem|FStaticMeshAttributes)$|^void std::')
system = [ctypes.CDLL(l) for l in ('libc.so.6', 'libm.so.6', 'libgcc_s.so.1')]
standard = lambda s, n: s.startswith(('__cxa_', '__gxx_', '__dso_', '_Unwind_', '_GLOBAL_OFFSET')) or n.startswith(('std::', 'vtable for std::', 'typeinfo for std::', 'vtable for __cxxabiv1', 'operator new', 'operator delete')) or (not s.startswith('_Z') and any(hasattr(l, s) for l in system))
wants, gives = collections.defaultdict(lambda: collections.defaultdict(set)), collections.defaultdict(dict)
for top, sub, files in os.walk(project):
    if '/CesiumForUnreal' in top or 'Development' not in top: continue
    own = next((n for n in ours if f'/Development/{n}' in top + '/' and f'/Development/{n}/' in top + '/'), None)
    for f in files:
        if not own or not f.endswith('.o') or 'PCH' in f: continue
        for line in run('readelf', '-sW', f'{top}/{f}').splitlines():
            p = line.split()
            if len(p) < 8 or p[4] not in ('GLOBAL', 'WEAK'): continue
            symbol = p[7].split('@')[0]
            if p[6] == 'UND':
                if p[4] == 'GLOBAL': wants[own][symbol].add(f[:-2])
            elif gives[own].get(symbol) != 'DEFAULT': gives[own][symbol] = p[5]

listed = {n: set(re.findall(r'"(\w+)"', open(next(f'{d}/{f}' for f in os.listdir(d) if f.lower() == n.lower() + '.build.cs')).read())) for n, d in ours.items()}
bad = unknown = checked = 0
for own in sorted(wants):
    out = [s for s in wants[own] if s not in gives[own]]
    names = run('c++filt', input='\n'.join(out)).splitlines()
    missing = collections.defaultdict(list)
    for symbol, name in zip(out, names):
        checked += 1
        if standard(symbol, name) or fine.search(name): continue
        if symbol.startswith('_ZN2UE7Logging7Private'): name = 'UE::Logging::Private::' + ('BasicLog' if 'BasicLog' in symbol else 'BasicFatalLog') + '('  # c++filt can't read these
        ourown = [n for n in ours if n != own and symbol in gives[n]]
        if ourown:
            if not any(gives[n][symbol] == 'DEFAULT' for n in ourown): missing[f'{ourown[0]}: NOT EXPORTED'].append(name)
            elif not listed[own] & set(ourown): missing[f'{ourown[0]}: not in Build.cs'].append(name)
            continue
        plain = re.sub(r'^(?:vtable for|typeinfo for|typeinfo name for|guard variable for|(?:non-)?virtual thunk to) ', '', re.sub(r'<[^<>]*>', '', re.sub(r'<[^<>]*>', '', name)))
        path = [w for w in re.split(r'::', re.split(r'[(\[]', plain.replace('(anonymous namespace)', ''))[0]) if w]
        built = re.match(r'Z_Construct_(?:UClass|UScriptStruct|UEnum|UPackage|UDelegateFunction)_(?:_Script_)?(\w+?)(?:_NoRegister|_Statics.*)?$', path[-1] if path else '')
        if built:
            word = built[1]; spots = classes.get(word, set()) | classes.get('F' + word, set()) | ({word.split('_')[0]} & set(where)); good = spots
        else:
            word = path[-1].split()[-1] if path else ''; holder = path[-2].split()[-1] if len(path) > 1 else None
            if holder in whole: spots = good = {whole[holder]}
            else:
                good = exported.get(word, set()) & (classes.get(holder, set()) if holder in classes else set(where)); spots = good or classes.get(holder, set())
        if not spots: unknown += 1; missing['(owner not found)'].append(name); continue
        if not good: missing[f'{"/".join(sorted(spots))}: maybe NOT EXPORTED'].append(name)
        elif not spots & (listed[own] | {own}): missing[f'{"/".join(sorted(spots))}: not in Build.cs'].append(name)
    for why, which in sorted(missing.items()):
        print(f'{own}: {why} ({len(which)})'); [print('   ', w[:170]) for w in sorted(which)[:12]]
        bad += not why.startswith('(')
print(f'{checked} names checked, {unknown} without a known owner, {bad} groups to look at')
