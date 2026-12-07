import {
  Credit,
  ImageryLayer,
  Rectangle,
  RequestScheduler,
  SingleTileImageryProvider,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
} from 'cesium'

const CITY_LIMITS = Rectangle.fromDegrees(-74.28, 40.48, -73.68, 40.94)
const MIDTOWN = Rectangle.fromDegrees(-73.9846802, 40.7493391, -73.9682024, 40.7659815)
const endpoint = 'https://tiles.arcgis.com/tiles/yG5s3afENB5iO9fj/arcgis/rest/services/NYC_Orthos_2024/MapServer/tile/{z}/{y}/{x}'
const credit = new Credit(
  '<a href="https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_AerialImagery.md" target="_blank" rel="noopener">2024 aerial imagery © City of New York / NYC OTI</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>',
  true,
)

export class YorkAerial {
  constructor(layers) {
    const atlas = new SingleTileImageryProvider({
      url: `${import.meta.env.BASE_URL}world/midtown/nyc-2024.jpg`,
      rectangle: MIDTOWN,
      tileWidth: 1536,
      tileHeight: 2048,
      credit,
    })
    this.atlas = new ImageryLayer(atlas, { show: false })
    layers.add(this.atlas)

    const live = new UrlTemplateImageryProvider({
      url: endpoint,
      rectangle: CITY_LIMITS,
      tilingScheme: new WebMercatorTilingScheme(),
      maximumLevel: 19,
      credit,
    })
    RequestScheduler.requestsByServer['tiles.arcgis.com:443'] = 4
    const requestImage = live.requestImage.bind(live)
    const transparent = document.createElement('canvas')
    transparent.width = transparent.height = 1
    live.requestImage = (x, y, level, request) => level < 13
      ? Promise.resolve(transparent)
      : requestImage(x, y, level, request)
    live.errorEvent.addEventListener(error => { error.retry = false })
    this.live = new ImageryLayer(live, { show: false })
    layers.add(this.live)
  }

  update(lat, lon, altitude) {
    const inRange = altitude < 5700 && lat > 40.48 && lat < 40.94 && lon > -74.28 && lon < -73.68
    this.live.show = inRange
    this.atlas.show = inRange && lat > 40.72 && lat < 40.79 && lon > -74.01 && lon < -73.94
  }
}
