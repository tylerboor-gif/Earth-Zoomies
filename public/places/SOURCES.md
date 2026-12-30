# Bundled city data

The city index contains 34,267 places from [GeoNames](https://www.geonames.org/) under the [Creative Commons Attribution 4.0 International license](https://creativecommons.org/licenses/by/4.0/). GeoNames provides this data as is. The index is bundled with Earth Zoomies and is searchable without a live geocoding service.

The December 6, 2026 export uses [cities15000.zip](https://download.geonames.org/export/dump/cities15000.zip), [admin1CodesASCII.txt](https://download.geonames.org/export/dump/admin1CodesASCII.txt), and [countryInfo.txt](https://download.geonames.org/export/dump/countryInfo.txt). See the [GeoNames data documentation](https://download.geonames.org/export/dump/readme.txt) for coverage and field definitions.

Earth Zoomies sorted the city records by population, discarded fields the game does not use, and rounded WGS84 latitude and longitude to five decimal places. It joined administrative and country names and added commonly used postal abbreviations for the United States, Canada, and Australia. The exported city records contain the GeoNames ID, name, latitude, longitude, region index, and a distinct ASCII alias when available. Region records contain a display label and search abbreviations. These coordinates identify populated places and their centers.

# Bundled US ZIP code centers

`us-zips.txt` holds the centers of US ZIP code areas from the US Census Bureau's ZIP Code Tabulation Areas, which are in the public domain, as packaged by [us-zips](https://www.npmjs.com/package/us-zips) 2022.9.1 (MIT). Each record is the step from the ZIP code before it, then latitude and longitude in hundredths of a degree. ZIP codes missing from that list, such as new ones and those with only post office boxes, come from the [GeoNames postal codes](https://download.geonames.org/export/zip/) (CC BY 4.0), as packaged by [zipcodes-us](https://www.npmjs.com/package/zipcodes-us) 1.2.0 of September 2026. The address search uses the list to know where to look.
