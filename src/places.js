// The first coordinates identify the landmark. The optional second pair is
// a nearby open area for drops, useful for landmarks on summits or over water.
const landmarks = [
  ["raleigh", "Raleigh", "North Carolina, United States", 35.77959, -78.63818, 35.77272, -78.66302, "Raleigh NC", "Raleigh North Carolina"],
  ["chicago", "Chicago", "Illinois, United States", 41.87811, -87.62980, 41.88324, -87.62275, "Chicago IL", "Chicago Illinois"],
  ["statue-of-liberty", "Statue of Liberty", "New York, United States", 40.68925, -74.04450, 40.69007, -74.04455, "Liberty Island"],
  ["empire-state", "Empire State Building", "New York, United States", 40.74844, -73.98566, 40.75361, -73.98325],
  ["golden-gate", "Golden Gate Bridge", "San Francisco, United States", 37.81993, -122.47826, 37.82937, -122.48350, "Golden Gate", "San Francisco Bay"],
  ["grand-canyon", "Grand Canyon", "Arizona, United States", 36.10697, -112.11295, 36.05972, -112.10817, "Mather Point"],
  ["yosemite", "Yosemite Valley", "California, United States", 37.74594, -119.59360, 37.74343, -119.58862, "Yosemite National Park", "Half Dome", "El Capitan"],
  ["niagara", "Niagara Falls", "Ontario, Canada", 43.07729, -79.07564, 43.08374, -79.07890],
  ["chichen-itza", "Chichén Itzá", "Yucatán, Mexico", 20.68292, -88.56865, 20.68334, -88.56739, "El Castillo"],
  ["machu-picchu", "Machu Picchu", "Cusco, Peru", -13.16314, -72.54496, -13.16495, -72.54593],
  ["christ-redeemer", "Christ the Redeemer", "Rio de Janeiro, Brazil", -22.95191, -43.21049, -22.96928, -43.18893, "Corcovado"],
  ["iguazu", "Iguazú Falls", "Argentina and Brazil", -25.69527, -54.43674, -25.67952, -54.45038, "Iguassu Falls", "Iguaçu Falls"],
  ["fitz-roy", "Mount Fitz Roy", "Santa Cruz, Argentina", -49.27119, -73.04323, -49.32778, -72.88613, "El Chaltén", "Patagonia"],
  ["eiffel-tower", "Eiffel Tower", "Paris, France", 48.85837, 2.29448, 48.85565, 2.29825, "Tour Eiffel"],
  ["big-ben", "Big Ben", "London, United Kingdom", 51.50073, -0.12463, 51.50110, -0.12840, "Elizabeth Tower", "Westminster"],
  ["colosseum", "Colosseum", "Rome, Italy", 41.89021, 12.49223, 41.89033, 12.49580, "Colosseum of Rome", "Colosseo"],
  ["acropolis", "Acropolis of Athens", "Athens, Greece", 37.97153, 23.72575, 37.97047, 23.72270, "Parthenon", "Acropolis"],
  ["sagrada-familia", "Sagrada Família", "Barcelona, Spain", 41.40363, 2.17435, 41.40298, 2.17555, "Basílica de la Sagrada Família"],
  ["matterhorn", "Matterhorn", "Valais, Switzerland", 45.97630, 7.65862, 46.01445, 7.74142, "Zermatt"],
  ["giza", "Pyramids of Giza", "Giza, Egypt", 29.97917, 31.13420, 29.97634, 31.13589, "Great Pyramid of Giza", "Giza Pyramids", "Great Sphinx of Giza"],
  ["table-mountain", "Table Mountain", "Cape Town, South Africa", -33.96276, 18.40984, -33.95909, 18.40547],
  ["kilimanjaro", "Mount Kilimanjaro", "Kilimanjaro, Tanzania", -3.06743, 37.35557, -3.09793, 37.37832, "Kilimanjaro", "Uhuru Peak"],
  ["victoria-falls", "Victoria Falls", "Zambia and Zimbabwe", -17.92430, 25.85667, -17.92913, 25.84255, "Mosi-oa-Tunya"],
  ["burj-khalifa", "Burj Khalifa", "Dubai, United Arab Emirates", 25.19720, 55.27438, 25.19465, 55.27306],
  ["petra", "Petra Treasury", "Ma’an, Jordan", 30.32213, 35.45176, 30.32522, 35.45455, "Petra", "Al-Khazneh"],
  ["taj-mahal", "Taj Mahal", "Agra, India", 27.17514, 78.04214, 27.17258, 78.04210],
  ["everest", "Mount Everest", "Nepal and China", 27.98812, 86.92498, 28.00248, 86.85282, "Everest", "Sagarmatha", "Chomolungma", "Everest Base Camp"],
  ["great-wall", "Great Wall of China", "Badaling, Beijing, China", 40.35965, 116.02009, 40.35994, 116.01361, "Great Wall", "Badaling"],
  ["mt-fuji", "Mount Fuji", "Honshu, Japan", 35.36062, 138.72736, 35.39422, 138.73264, "Fuji", "Fujisan"],
  ["angkor-wat", "Angkor Wat", "Siem Reap, Cambodia", 13.41248, 103.86699, 13.41189, 103.86380],
  ["marina-bay", "Marina Bay Sands", "Singapore", 1.28343, 103.86072, 1.28062, 103.86630, "Gardens by the Bay"],
  ["sydney-opera", "Sydney Opera House", "Sydney, Australia", -33.85678, 151.21530, -33.86128, 151.21744, "Opera House"],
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

const index = PLACES.map((place) => {
  const names = [place.name, ...place.aliases].map(normalize);
  return {
    place, names,
    words: [...new Set([...names, normalize(place.region)].join(" ").split(" "))],
  };
});

function rankLocalPlaces(query) {
  const text = normalize(query);
  if (!text) return [];

  const terms = text.split(" ");
  return index.map(({ place, names, words }) => {
    if (names.includes(text)) return { place, score: 3 };
    if (names.some((name) => name.startsWith(text))) return { place, score: 2 };
    if (terms.every((term) => words.some((word) => word.startsWith(term)))) return { place, score: 1 };
    return { place, score: 0 };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
}

export function searchLocalPlaces(query, limit = 6) {
  return rankLocalPlaces(query).slice(0, limit).map(({ place }) => place);
}

// The project permits reasonable demo traffic. The default server suits
// occasional lookups. Set VITE_PHOTON_ENDPOINT to the /api/ URL of another
// Photon installation for deployments that need dedicated capacity.
// https://github.com/komoot/photon#demo-server
const photonEndpoint = import.meta.env?.VITE_PHOTON_ENDPOINT || "https://photon.komoot.io/api/";
const requestIntervalMs = 1000;
const requestTimeoutMs = 5500;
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
      aliases: [], source: "photon",
    });
  }
  return places;
}

async function fetchPhoton(query, signal) {
  const url = new URL(photonEndpoint, globalThis.location?.href);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "12");
  url.searchParams.set("lang", "en");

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
    if (!response.ok) throw new Error(`Address search returned HTTP ${response.status}.`);
    return photonPlaces(await response.json());
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

function cacheSearch(query, places) {
  recentSearches.delete(query);
  recentSearches.set(query, { places, expiresAt: Date.now() + cacheLifetimeMs });
  if (recentSearches.size > cacheLimit) recentSearches.delete(recentSearches.keys().next().value);
}

// Only call after the player explicitly submits an address or city. For
// suggestions while typing, call searchLocalPlaces, which stays on-device.
export async function searchPlaces(query, { signal, limit = 6 } = {}) {
  signal?.throwIfAborted();
  const text = query.trim().replace(/\s+/gu, " ").slice(0, 220);
  const ranked = rankLocalPlaces(text);
  const local = ranked.map(({ place }) => place);
  if (text.length < 2 || ranked.some(({ score }) => score === 3)) return local.slice(0, limit);

  try {
    const key = text.toLocaleLowerCase("en");
    const cached = recentSearches.get(key);
    const live = cached?.expiresAt > Date.now() ? cached.places : await fetchPhoton(text, signal);
    cacheSearch(key, live);
    if (!live.length) return local.slice(0, limit);

    const exactLocal = ranked.filter(({ score }) => score >= 2).map(({ place }) => place);
    const liveWithoutDuplicates = live.filter((candidate) => !exactLocal.some((place) => normalize(place.name) === normalize(candidate.name)
      && Math.abs(place.latitude - candidate.latitude) < 0.01 && Math.abs(place.longitude - candidate.longitude) < 0.01));
    const arranged = [...exactLocal, ...liveWithoutDuplicates, ...local.filter((place) => !exactLocal.includes(place))];
    return arranged.slice(0, limit);
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (local.length) return local.slice(0, limit);
    throw new Error("Live place search is unavailable. Try again or choose a featured location.", { cause: error });
  }
}
