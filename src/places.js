import { findAddress, parseAddress } from './addresses.js'

// The first coordinates identify the landmark. The optional second pair is
// a nearby open area for drops, useful for landmarks on summits or over water.
const landmarks = [
  ["raleigh", "Raleigh", "North Carolina, United States", 35.77959, -78.63818, 35.77272, -78.66302, "Raleigh NC", "Raleigh North Carolina"],
  ["chicago", "Chicago", "Illinois, United States", 41.87811, -87.62980, 41.88324, -87.62275, "Chicago IL", "Chicago Illinois"],
  ["cloud-gate", "Cloud Gate", "Millennium Park, Chicago, United States", 41.88265, -87.62330, 41.88260, -87.62274, "The Bean", "Chicago Bean", "Millennium Park", "Grainger Plaza", "AT&T Plaza"],
  ["chicago-river", "Chicago River", "Riverwalk, bridges and Marina City, Chicago, United States", 41.88748, -87.62952, 41.88888, -87.62436, "Chicago Riverwalk", "Riverwalk", "Marina City", "Corncob Towers", "Wacker Drive", "DuSable Bridge", "Merchandise Mart", "Wrigley Building", "Tribune Tower", "Wolf Point"],
  ["statue-of-liberty", "Statue of Liberty", "New York, United States", 40.68925, -74.04450, 40.69007, -74.04455, "Liberty Island"],
  ["empire-state", "Empire State Building", "New York, United States", 40.74844, -73.98566, 40.75361, -73.98325],
  ["rockefeller-center", "Rockefeller Center", "Midtown Manhattan, New York, United States", 40.75872, -73.97864, 40.75881, -73.97827, "Top of the Rock", "30 Rockefeller Plaza", "Midtown Manhattan"],
  ["golden-gate", "Golden Gate Bridge", "San Francisco, United States", 37.81993, -122.47826, 37.82937, -122.48350, "Golden Gate", "San Francisco Bay"],
  ["grand-canyon", "Grand Canyon", "Arizona, United States", 36.10697, -112.11295, 36.06191, -112.10913, "Mather Point"],
  ["yosemite", "Yosemite Valley", "California, United States", 37.74594, -119.59360, 37.72305, -119.63373, "Yosemite National Park", "Half Dome", "El Capitan"],
  ["niagara", "Niagara Falls", "Ontario, Canada", 43.07729, -79.07564, 43.08374, -79.07890],
  ["chichen-itza", "Chichén Itzá", "Yucatán, Mexico", 20.68292, -88.56865, 20.68334, -88.56739, "El Castillo"],
  ["machu-picchu", "Machu Picchu", "Cusco, Peru", -13.16314, -72.54496, -13.16495, -72.54593],
  ["christ-redeemer", "Christ the Redeemer", "Rio de Janeiro, Brazil", -22.95191, -43.21049, -22.95204, -43.21025, "Corcovado"],
  ["iguazu", "Iguazú Falls", "Argentina and Brazil", -25.69527, -54.43674, -25.67952, -54.45038, "Iguassu Falls", "Iguaçu Falls"],
  ["fitz-roy", "Mount Fitz Roy", "Santa Cruz, Argentina", -49.27119, -73.04323, -49.32778, -72.88613, "El Chaltén", "Patagonia"],
  ["eiffel-tower", "Eiffel Tower", "Paris, France", 48.85837, 2.29448, 48.85658, 2.29755, "Tour Eiffel"],
  ["big-ben", "Big Ben", "London, United Kingdom", 51.50073, -0.12463, 51.50072, -0.12622, "Elizabeth Tower", "Westminster"],
  ["helsinki-cathedral", "Helsinki Cathedral", "Senate Square, Helsinki, Finland", 60.17036, 24.95274, 60.16976, 24.95255, "Helsinki", "Senate Square", "Senaatintori", "Helsingin tuomiokirkko"],
  ["colosseum", "Colosseum", "Rome, Italy", 41.89021, 12.49223, 41.88843, 12.49191, "Colosseum of Rome", "Colosseo"],
  ["acropolis", "Acropolis of Athens", "Athens, Greece", 37.97153, 23.72575, 37.97106, 23.72541, "Parthenon", "Acropolis"],
  ["sagrada-familia", "Sagrada Família", "Barcelona, Spain", 41.40363, 2.17435, 41.40436, 2.17491, "Basílica de la Sagrada Família"],
  ["matterhorn", "Matterhorn", "Valais, Switzerland", 45.97630, 7.65862, 46.01461, 7.74054, "Zermatt"],
  ["great-pyramid", "Great Pyramid of Giza", "Ancient Wonder · Giza, Egypt", 29.9792, 31.1342, 29.97974, 31.13760, "Pyramids of Giza", "Great Sphinx", "Khufu", "Seven Wonders", "Ancient Egypt", "Giza Pyramids"],
  ["table-mountain", "Table Mountain", "Cape Town, South Africa", -33.96276, 18.40984, -33.95909, 18.40547],
  ["kilimanjaro", "Mount Kilimanjaro", "Kilimanjaro, Tanzania", -3.06743, 37.35557, -3.09793, 37.37832, "Kilimanjaro", "Uhuru Peak"],
  ["victoria-falls", "Victoria Falls", "Zambia and Zimbabwe", -17.92430, 25.85667, -17.92970, 25.84315, "Mosi-oa-Tunya"],
  ["burj-khalifa", "Burj Khalifa", "Dubai, United Arab Emirates", 25.19720, 55.27438, 25.19465, 55.27306],
  ["petra", "Petra Treasury", "Ma’an, Jordan", 30.32213, 35.45176, 30.32522, 35.45455, "Petra", "Al-Khazneh"],
  ["hanging-gardens", "Hanging Gardens of Babylon", "Ancient Wonder · Babylon, Iraq", 32.5421, 44.4210, 32.5410, 44.4210, "Babylon", "Seven Wonders", "Hanging Gardens", "Ancient Babylon"],
  ["colossus-of-rhodes", "Colossus of Rhodes", "Ancient Wonder · Rhodes, Greece", 36.4510, 28.2278, 36.4522, 28.2278, "Rhodes", "Mandraki Harbor", "Helios", "Seven Wonders", "Ancient Rhodes"],
  ["lighthouse-of-alexandria", "Lighthouse of Alexandria", "Ancient Wonder · Alexandria, Egypt", 31.2140, 29.8856, 31.2154, 29.8856, "Pharos", "Alexandria", "Pharos of Alexandria", "Citadel of Qaitbay", "Seven Wonders", "Ancient Egypt"],
  ["statue-of-zeus", "Statue of Zeus at Olympia", "Ancient Wonder · Olympia, Greece", 37.6379, 21.6300, 37.6392, 21.6300, "Zeus", "Olympia", "Temple of Zeus", "Olympics", "Seven Wonders", "Ancient Greece"],
  ["mausoleum-at-halicarnassus", "Mausoleum at Halicarnassus", "Ancient Wonder · Bodrum, Turkey", 37.0379, 27.4241, 37.0392, 27.4241, "Halicarnassus", "Bodrum", "Mausolus", "Tomb of Mausolus", "Artemisia", "Seven Wonders", "Ancient Greece"],
  ["temple-of-artemis", "Temple of Artemis at Ephesus", "Ancient Wonder · Selçuk, Turkey", 37.9497, 27.3639, 37.9510, 27.3639, "Artemision", "Temple of Diana", "Ephesus", "Selcuk", "Artemis", "Seven Wonders", "Ancient Greece"],
  ["taj-mahal", "Taj Mahal", "Agra, India", 27.17514, 78.04214, 27.17258, 78.04200],
  ["everest", "Mount Everest", "Nepal and China", 27.98812, 86.92498, 28.00248, 86.85282, "Everest", "Sagarmatha", "Chomolungma", "Everest Base Camp"],
  ["great-wall", "Great Wall of China", "Badaling, Beijing, China", 40.35965, 116.02009, 40.35994, 116.01361, "Great Wall", "Badaling"],
  ["mt-fuji", "Mount Fuji", "Honshu, Japan", 35.36062, 138.72736, 35.39422, 138.73264, "Fuji", "Fujisan"],
  ["tokyo-station", "Tokyo Station", "Marunouchi, Chiyoda, Japan", 35.68123, 139.76712, 35.68141, 139.76547, "Marunouchi"],
  ["shinjuku", "Shinjuku Government District", "Tokyo, Japan", 35.68963, 139.69210, 35.68977, 139.69019, "Tokyo Metropolitan Government Building", "Tocho", "Nishi-Shinjuku"],
  ["angkor-wat", "Angkor Wat", "Siem Reap, Cambodia", 13.41248, 103.86699, 13.41189, 103.86380],
  ["marina-bay", "Marina Bay Sands", "Singapore", 1.28343, 103.86072, 1.28236, 103.86154, "Gardens by the Bay"],
  ["sydney-opera", "Sydney Opera House", "Sydney, Australia", -33.85678, 151.21530, -33.85903, 151.21566, "Opera House"],
  ["uluru", "Uluṟu", "Northern Territory, Australia", -25.34443, 131.03688, -25.34662, 131.04882, "Ayers Rock"],
  ["milford-sound", "Milford Sound", "Southland, New Zealand", -44.64117, 167.89750, -44.67070, 167.92590, "Piopiotahi"],
  ["moai", "Ahu Tongariki", "Rapa Nui, Chile", -27.12694, -109.27772, -27.12899, -109.27758, "Easter Island", "Rapa Nui", "Moai"],
  ["mcmurdo", "McMurdo Station", "Ross Island, Antarctica", -77.84613, 166.66823, -77.84701, 166.67562, "McMurdo", "Antarctica"],
];

export const PLACES = Object.freeze(landmarks.map(([
  id, name, region, latitude, longitude, spawnLatitude = latitude, spawnLongitude = longitude, ...aliases
]) => Object.freeze({
  id, name, region, latitude, longitude, spawnLatitude, spawnLongitude,
  aliases: Object.freeze(aliases), source: "catalog",
})));

export function randomPlace() {
  return PLACES[Math.floor(Math.random() * PLACES.length)];
}

function normalize(value) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[’']/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const landmarkIndex = PLACES.map((place) => {
  const names = [place.name, ...place.aliases].map(normalize);
  return {
    place, names,
    words: [...new Set([...names, normalize(place.region)].join(" ").split(" "))],
  };
});

const cityAsset = `${import.meta.env?.BASE_URL ?? "./"}places/cities15000.json`;
let cityIndex = [];
let cityLoad;

// Load only when the location screen is opened. A failed load can be retried.
export function loadLocalPlaces() {
  cityLoad ??= fetch(cityAsset, { signal: AbortSignal.timeout(7000) }).then(async (response) => {
    if (!response.ok) throw new Error(`The bundled city list returned HTTP ${response.status}.`);
    const { cities, regions } = await response.json();
    const areas = regions.map(([label, aliases]) => ({ label, words: normalize(`${label} ${aliases}`).split(" ") }));

    // The bundled records are already ordered by population for ties.
    cityIndex = cities.map(([id, name, latitude, longitude, area, asciiName]) => {
      const primary = normalize(name);
      const names = [primary];
      if (asciiName && normalize(asciiName) !== primary) names.push(normalize(asciiName));
      if (primary.startsWith("st ")) names.push(`saint ${primary.slice(3)}`);
      if (primary.startsWith("saint ")) names.push(`st ${primary.slice(6)}`);
      return { id, name, latitude, longitude, area: areas[area], names, asciiName };
    });
    return cityIndex.length;
  }).catch((error) => {
    cityLoad = undefined;
    throw error;
  });
  return cityLoad;
}

function rankLandmarks(text, terms) {
  return landmarkIndex.map(({ place, names, words }) => {
    if (names.includes(text)) return { place, score: 8 };
    if (names.some((name) => name.startsWith(text))) return { place, score: 6 };
    if (terms.every((term) => words.some((word) => word.startsWith(term)))) return { place, score: 1 };
    return { place, score: 0 };
  }).filter(({ score }) => score > 0);
}

function cityScore(city, text, firstTerm, refinements) {
  if (!city.names.some((name) => name.startsWith(firstTerm))) return 0;
  if (city.names.includes(text)) return 5;
  if (city.names.some((name) => name.startsWith(text))) return 3;

  for (const [cityText, areaTerms] of refinements) {
    if (!areaTerms.every((term) => city.area.words.some((word) => word.startsWith(term)))) continue;
    if (city.names.includes(cityText)) return 4;
    if (city.names.some((name) => name.startsWith(cityText))) return 2;
  }
  return 0;
}

function rankCities(text, terms, limit) {
  if (text.length < 2) return [];
  const refinements = terms.slice(1).map((_, index) => [terms.slice(0, index + 1).join(" "), terms.slice(index + 1)]).reverse();
  const byScore = Array.from({ length: 6 }, () => []);

  for (const city of cityIndex) {
    const score = cityScore(city, text, terms[0], refinements);
    if (!score || byScore[score].length >= limit) continue;
    const { id, name, latitude, longitude, area, asciiName } = city;
    byScore[score].push({ score, place: {
      id: `geonames-${id}`, name, region: area.label, latitude, longitude,
      spawnLatitude: latitude, spawnLongitude: longitude,
      aliases: asciiName ? [asciiName] : [], source: "geonames",
    } });
  }
  return byScore.flat();
}

function uniquePlaces(places, limit) {
  const matches = [];
  if (limit < 1) return matches;
  for (const candidate of places) {
    const duplicate = matches.some((place) => Math.abs(place.latitude - candidate.latitude) < 0.01
      && Math.abs(place.longitude - candidate.longitude) < 0.01 && normalize(place.name) === normalize(candidate.name));
    if (duplicate) continue;
    matches.push(candidate);
    if (matches.length === limit) break;
  }
  return matches;
}

function rankLocalPlaces(query, limit) {
  const text = normalize(query);
  if (!text) return [];
  const terms = text.split(" ");
  return [...rankLandmarks(text, terms), ...rankCities(text, terms, limit)]
    .sort((a, b) => b.score - a.score);
}

export function searchLocalPlaces(query, limit = 6) {
  return uniquePlaces(rankLocalPlaces(query, limit).map(({ place }) => place), limit);
}

// The project permits reasonable demo traffic. The default server suits
// occasional lookups. Set VITE_PHOTON_ENDPOINT to the /api/ URL of another
// Photon installation for deployments that need dedicated capacity.
// https://github.com/komoot/photon#demo-server
const photonEndpoint = import.meta.env?.VITE_PHOTON_ENDPOINT || "https://photon.komoot.io/api/";
const requestIntervalMs = 1000;
const requestTimeoutMs = 9000;
const retryStatuses = new Set([500, 502, 503, 504]);
const cacheLifetimeMs = 10 * 60 * 1000;
const cacheLimit = 24;
const recentSearches = new Map();
let nextRequestAt = 0;

async function waitForRequestSlot(signal) {
  while (Date.now() < nextRequestAt) {
    await new Promise((resolve, reject) => {
      const cancel = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
      }, nextRequestAt - Date.now());
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted) cancel();
    });
  }
  signal.throwIfAborted();
  nextRequestAt = Date.now() + requestIntervalMs;
}

function photonPlaces(data) {
  if (!Array.isArray(data.features)) throw new Error("The address search returned an invalid response.");

  const seen = new Set();
  const places = [];
  for (const feature of data.features) {
    if (feature?.geometry?.type !== "Point") continue;

    const [longitude, latitude] = feature.geometry.coordinates ?? [];
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;

    const properties = feature.properties ?? {};
    const address = [properties.housenumber, properties.street].filter(Boolean).join(" ");
    const name = properties.name || address || properties.city;
    if (!name) continue;

    const area = [properties.city || properties.locality || properties.county,
      properties.state, properties.postcode, properties.country].filter(Boolean);
    const region = [...new Set([address, ...area].filter((part) => part && part !== name))].join(", ");
    const id = `photon-${properties.osm_type ?? "point"}-${properties.osm_id ?? `${latitude}-${longitude}`}`;
    const deduplicationKey = properties.housenumber && properties.street ? normalize([address, ...area].join(" ")) : id;
    if (seen.has(deduplicationKey)) continue;
    seen.add(deduplicationKey);

    places.push({
      id, name, region, latitude, longitude, spawnLatitude: latitude, spawnLongitude: longitude,
      aliases: [], source: "photon", number: properties.housenumber, country: properties.countrycode,
    });
  }
  return places;
}

async function requestPhoton(url, signal) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  try {
    await waitForRequestSlot(controller.signal);
    const response = await fetch(url, {
      signal: controller.signal, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    });
    if (response.ok) return { places: photonPlaces(await response.json()) };

    const retry = retryStatuses.has(response.status) && !response.headers.has("Retry-After");
    await response.body?.cancel();
    return { retry, status: response.status };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

async function fetchPhoton(query, signal) {
  const url = new URL(photonEndpoint, globalThis.location?.href);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "12");
  url.searchParams.set("lang", "en");

  let result = await requestPhoton(url, signal);
  if (result.retry) result = await requestPhoton(url, signal);
  if (!result.places) throw new Error(`Address search returned HTTP ${result.status}.`);
  return result.places;
}

function cacheSearch(query, places) {
  recentSearches.delete(query);
  recentSearches.set(query, { places, expiresAt: Date.now() + cacheLifetimeMs });
  if (recentSearches.size > cacheLimit) recentSearches.delete(recentSearches.keys().next().value);
}

// Only call after the player explicitly submits an address or city. For
// suggestions while typing, call searchLocalPlaces, which stays on-device.
// onWait gets the places known so far when a house number takes a while.
export async function searchPlaces(query, { signal, limit = 6, onWait } = {}) {
  signal?.throwIfAborted();
  const text = query.trim().replace(/\s+/gu, " ").slice(0, 220);
  if (text.length < 2) return searchLocalPlaces(text, limit);
  const addressQuery = /^\d+\p{L}?(?:[-/]\d+)?\s+\p{L}/iu.test(text);
  if (!addressQuery && !cityIndex.length) await loadLocalPlaces().catch(() => {});
  signal?.throwIfAborted();
  const ranked = rankLocalPlaces(text, limit);
  const local = ranked.map(({ place }) => place);
  if (ranked.some(({ score }) => score === 8)) return uniquePlaces(local, limit);

  const key = text.toLocaleLowerCase("en");
  const cached = recentSearches.get(key);
  const online = cached?.expiresAt > Date.now() ? Promise.resolve(cached.places) : addressQuery ? searchAddress(text, signal, onWait) : fetchPhoton(text, signal);
  try {
    const live = await online;
    // Only a found house is kept. Another press of Search looks again for one that was not.
    if (!addressQuery || live.some((place) => !place.closest)) cacheSearch(key, live);
    if (!live.length) return uniquePlaces(local, limit);

    const strongLocal = ranked.filter(({ score }) => score >= 4).map(({ place }) => place);
    const arranged = [...strongLocal, ...live, ...local.filter((place) => !strongLocal.includes(place))];
    return uniquePlaces(arranged, limit);
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (local.length) return uniquePlaces(local, limit);
    throw new Error("Online search is unavailable. Try again or search for a city or landmark.", { cause: error });
  }
}

// Asks for a house number in several lists at once. One of them being down is no reason to give up.
async function searchAddress(text, signal, onWait) {
  const wanted = parseAddress(text);
  let down = false;
  const photon = fetchPhoton(text, signal).catch(() => {
    down = true;
    return [];
  });
  if (!wanted) {
    const found = await photon;
    signal?.throwIfAborted();
    if (down && !found.length) throw new Error("The address search did not answer.");
    return found;
  }
  const abroad = (place) => place.country && place.country !== "US";
  const cities = async () => {
    if (!wanted.town) return [];
    await loadLocalPlaces().catch(() => {});
    return rankLocalPlaces([wanted.town, wanted.state].filter(Boolean).join(" "), 4)
      .map(({ place }) => place).filter((place) => /United States/u.test(place.region));
  };
  const american = Boolean(wanted.zip || wanted.state);
  const listed = await cities().then((towns) => findAddress(text, {
    signal, onWait: american ? onWait : undefined, cities: towns, streets: photon.then((places) => places.filter((place) => !abroad(place))),
  })).catch((error) => {
    if (signal?.aborted) throw error;
    return { places: [], failed: true };
  });
  // The door is found. A slow server elsewhere has nothing to add.
  if (american && listed.places.some((place) => place.exact)) return listed.places;
  const found = await photon;
  signal?.throwIfAborted();
  if (down && !listed.places.length && (listed.failed || !american)) throw new Error("No address list answered.");

  const numbered = found.filter((place) => place.number?.toLowerCase() === wanted.number);
  const others = found.filter((place) => !numbered.includes(place)).map((place) => ({ ...place, closest: true }));
  const exact = listed.places.filter((place) => place.exact), closest = listed.places.filter((place) => !place.exact);
  // The same door in two lists is one door.
  const twin = (place) => exact.some((other) => Math.abs(place.latitude - other.latitude) < 0.002 && Math.abs(place.longitude - other.longitude) < 0.002);
  const first = numbered.filter((place) => !twin(place));
  return [...(american ? [...exact, ...first] : [...first, ...exact]), ...closest, ...others];
}
