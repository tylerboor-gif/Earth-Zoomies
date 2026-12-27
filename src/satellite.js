/**
 * Worldwide satellite colour: Sentinel-2 cloudless 2025, 10 m to the pixel.
 * Its licence (CC BY-NC-SA 4.0) bars commercial use. A game that is sold has to go back to the 2016 picture
 * ("s2cloudless", CC BY 4.0) with SATELLITE_TONE at 1 and 1, or buy a licence from EOX.
 */
export const SATELLITE_URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/{z}/{y}/{x}.jpg'
export const SATELLITE_CREDIT = '<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (contains modified Copernicus Sentinel data 2025) · <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>'

/** The 2025 picture is stronger in colour and deeper in shade than the light in the game expects. */
export const SATELLITE_TONE = { saturation: .8, gamma: 1.1 }

const LIFT = Uint8ClampedArray.from({ length: 256 }, (_, value) => Math.round(255 * (value / 255) ** (1 / SATELLITE_TONE.gamma)))

/** Give a square of the satellite picture, as RGBA bytes, the tone the globe's own layer has. */
export function toneSatellite(data) {
  const { saturation } = SATELLITE_TONE
  for (let i = 0; i < data.length; i += 4) {
    const grey = (data[i] * .2125 + data[i + 1] * .7154 + data[i + 2] * .0721) * (1 - saturation)
    for (let k = 0; k < 3; k++) data[i + k] = LIFT[Math.min(255, Math.round(grey + data[i + k] * saturation))]
  }
  return data
}
