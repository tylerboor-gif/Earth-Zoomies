// Photographs that states take for their maps in winter or early spring, when the trees are bare: in them one sees the drives of homes that summer's photographs
// hide. They are free to use and ask for no key. Arkansas and Cook County have some too, but allow them for OpenStreetMap only. The list follows the public index of the OpenStreetMap editors (osmlab.github.io/editor-layer-index).
// Each: west, south, east, north of the state, the credit, and an address of a tile {z}/{y}/{x} or of any square {bbox} in web mercator, {size} pixels wide.
const WMS = '&VERSION=1.3.0&SERVICE=WMS&REQUEST=GetMap&STYLES=&CRS=EPSG:3857&FORMAT=image/jpeg&WIDTH={size}&HEIGHT={size}&BBOX={bbox}', EXPORT = 'f=image&format=jpg&bboxSR=3857&imageSR=3857&size={size},{size}&bbox={bbox}'
const SOURCES = [
  [-84.33, 33.84, -75.44, 36.6, 'NC OneMap', 'https://services.nconemap.gov/secure/rest/services/Imagery/Orthoimagery_Latest_cached/ImageServer/tile/{z}/{y}/{x}'],
  [-89.58, 36.49, -81.96, 39.15, 'KyFromAbove', 'https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile/{z}/{y}/{x}'],
  [-90.32, 34.98, -81.64, 36.68, 'TNMap', 'https://tnmap.tn.gov/arcgis/rest/services/BASEMAPS/IMAGERY_WEB_MERCATOR/MapServer/tile/{z}/{y}/{x}'],
  [-83.68, 36.54, -75.23, 39.47, 'Virginia Geographic Information Network', 'https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VBMP_Imagery/MostRecentImagery_WGS/MapServer/tile/{z}/{y}/{x}'],
  [-82.65, 37.2, -77.72, 40.64, 'WV GIS Technical Center', `https://services.wvgis.wvu.edu/arcgis/rest/services/Imagery_BaseMaps_EarthCover/wv_imagery_WVGISTC_leaf_off_mosaic/MapServer/export?${EXPORT}`],
  [-77.12, 38.79, -76.9, 39, 'DC GIS', `https://imagery.dcgis.dc.gov/dcgis/rest/services/Ortho/Ortho_2025/ImageServer/exportImage?${EXPORT}`],
  [-79.49, 37.91, -75.05, 39.73, 'MD iMAP', `https://mdgeodata.md.gov/imagery/rest/services/SixInch/SixInchImagery/ImageServer/exportImage?${EXPORT}`],
  [-75.8, 38.45, -75.04, 39.85, 'Delaware FirstMap', 'https://imagery.firstmap.delaware.gov/imagery/rest/services/DE_Imagery/DE_Imagery_2024/ImageServer/tile/{z}/{y}/{x}'],
  [-75.58, 38.88, -73.89, 41.36, 'NJ Office of GIS', `https://img.nj.gov/imagerywms/Natural2020?LAYERS=Natural2020${WMS.replace('1.3.0', '1.1.1').replace('CRS', 'SRS')}`],
  [-80.53, 39.71, -74.69, 42.37, 'PEMA and PASDA', 'https://apps.pasda.psu.edu/arcgis/rest/services/PEMAImagery2021_2023cache/MapServer/tile/{z}/{y}/{x}'],
  [-79.77, 40.5, -71.85, 45.02, 'NYS ITS Geospatial Services', `https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer/export?${EXPORT}`],
  [-73.73, 40.98, -71.78, 42.06, 'CT ECO', 'https://cteco.uconn.edu/ctraster/rest/services/images/Ortho_2023_tiled/ImageServer/tile/{z}/{y}/{x}'],
  [-71.91, 41.14, -71.11, 42.02, 'RIGIS', `https://maps.edc.uri.edu/rigis/rest/services/IMG/RI_202603_RGB_3in_web/ImageServer/exportImage?${EXPORT}`],
  [-73.51, 41.22, -69.89, 42.89, 'MassGIS', 'https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}'],
  [-73.44, 42.72, -71.46, 45.02, 'VCGI', 'https://maps.vcgi.vermont.gov/arcgis/rest/services/EGC_services/IMG_VCGI_CLR_WM_CACHE/ImageServer/WMTS/tile/1.0.0/EGC_services_IMG_VCGI_CLR_WM_CACHE/default/default028mm/{z}/{y}/{x}'],
  [-72.58, 42.69, -70.6, 45.31, 'NH GRANIT', `https://nhgeodata.unh.edu/image/rest/services/ImageServices/NH_2021_2022_6in_RGB/ImageServer/exportImage?${EXPORT}`],
  [-84.84, 38.4, -80.5, 42, 'Ohio OSIP', 'https://maps.ohio.gov/image/rest/services/osip_most_current_cache/MapServer/tile/{z}/{y}/{x}'],
  [-88.1, 37.77, -84.78, 41.77, 'IndianaMap', `https://di-ingov.img.arcgis.com/arcgis/rest/services/DynamicWebMercator/Indiana_Current_Imagery/ImageServer/exportImage?${EXPORT}`],
  [-92.89, 42.49, -86.8, 47.1, 'Wisconsin DNR', `https://dnrmaps.wi.gov/arcgis_image/rest/services/DW_Imagery/EN_Image_Basemap_Latest_Leaf_Off/ImageServer/exportImage?${EXPORT}`],
  [-97.23, 43.5, -89.49, 49.38, 'MnGeo', `https://imageserver.gisdata.mn.gov/cgi-bin/mncomp?LAYERS=mncomp${WMS}`],
]

/** Those that may have a photograph of this spot, the smallest area first, since states overlap as boxes. */
export const winterSources = (lat, lon) => SOURCES.filter(([west, south, east, north]) => lon > west && lon < east && lat > south && lat < north)
  .sort((a, b) => (a[2] - a[0]) * (a[3] - a[1]) - (b[2] - b[0]) * (b[3] - b[1])).map(([,,,, credit, url]) => ({ credit, url, whole: url.includes('{bbox}') }))

// A server that fails gets its rest: it is asked again after ten minutes at the earliest.
const REST = 600000, resting = new Map()
export const isAwake = ({ credit }, now) => !(resting.get(credit) > now)
export const letRest = ({ credit }, now) => void resting.set(credit, now + REST)

/** Which of parts by parts squares of a tile hold a home or the garden around it: the others aren't asked for. rings: count, then corners from 0 to 1, as in yards.js. wide: metres. */
export function squaresWithHomes(rings, parts, wide) {
  const wanted = new Set(), more = 42 / wide
  for (let at = 0; at < rings.length;) {
    const count = rings[at++]
    let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity
    for (let k = 0; k < count; k++, at += 2) { west = Math.min(west, rings[at]); east = Math.max(east, rings[at]); north = Math.min(north, rings[at + 1]); south = Math.max(south, rings[at + 1]) }
    // Too small for a home, or too large.
    if ((east - west) * (south - north) * wide * wide < 50 || Math.max(east - west, south - north) * wide > 60) continue
    const range = (low, high) => [Math.max(0, Math.floor((low - more) * parts)), Math.min(parts - 1, Math.floor((high + more) * parts))], [i0, i1] = range(west, east), [j0, j1] = range(north, south)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) wanted.add(j * parts + i)
  }
  return [...wanted]
}

const HALF = 20037508.342789244
/** The address of one square piece of the world at this zoom. A server that draws on demand is asked for 1,024 pixels at once. */
export function winterUrl({ url, whole }, z, x, y, size) {
  if (!whole) return url.replace('{z}', z).replace('{y}', y).replace('{x}', x)
  const wide = HALF * 2 / 2 ** z
  return url.replaceAll('{size}', size).replace('{bbox}', [x * wide - HALF, HALF - (y + 1) * wide, (x + 1) * wide - HALF, HALF - y * wide].map(value => value.toFixed(2)).join(','))
}
