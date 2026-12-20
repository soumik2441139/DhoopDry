# Science release rehearsal

## Observed root causes

| Symptom | Verified cause |
| --- | --- |
| Solar trajectory unavailable | The engine computed pvlib positions before shade evaluation. The deployed API serialized timestamps and shade status without the angle series, and the results screen always displayed an unavailable message. |
| Local horizon and received components unavailable | Both spots had weather-only evidence. The active Mumbai Lambda lacked the Copernicus runtime provider and AutoShadow catalog settings. A missing horizon leaves direct visibility unknown, and incomplete sky coverage leaves diffuse attenuation unknown. |
| Open-sky total shown as received | The chart used the legacy scoring input for all hours. That input substituted open sky component by component. The updated result reports a local total only when both components are known and exposes the fallback separately. |
| DNI unavailable | Open-Meteo returned DNI when requested. Parsing previously retained only global, direct-horizontal and diffuse-horizontal radiation. |

## Models and units

Open-Meteo timestamps end the preceding one-hour radiation interval. The engine evaluates apparent solar elevation and clockwise-from-true-north azimuth at the interval midpoint. Apparent zenith is 90 degrees minus elevation. Sunrise, transit and sunset use pvlib SPA and UTC output. Longitude-derived mean solar days group the events. The display can format the timestamps in the user's selected timezone. Short changes near sunrise, sunset and shadow crossings are approximated by a single midpoint for the hour. [Open-Meteo hourly variables](https://open-meteo.com/en/docs) · [SPA reference](https://docs.nlr.gov/docs/fy08osti/34302.pdf)

When the sun is above the local horizon, the direct-horizontal estimate retains forecast direct-horizontal irradiance. A blocking angle sets it to zero. Diffuse-horizontal irradiance is multiplied by the horizontal isotropic sky-view estimate, approximated by the uniform-bearing mean of cos² of the nonnegative obstruction angle. The model reports no horizontal total if either adjusted component is unknown and labels the open-sky substitution used for scoring. At night it reports zero local solar input under the midpoint criterion. For a defined vertical facing direction, the optional diagnostic uses DNI times max(0, cos(solar elevation) × cos(solar azimuth − bearing)) when the direction is visible. It excludes reflected and vertical diffuse irradiance and stays outside the horizontal drying index. Incidence and isotropic diffuse assumptions are approximations.

The index uses VPD in kPa, calculated as `0.6108 × exp(17.27 × T / (T + 237.3)) × (1 − RH/100)`. It multiplies this by capped wind, horizontal solar and rain factors. The score maps the best complete eligible window using `X/(X+4)`. Incomplete shade produces uncertainty bounds for ranking. The rain, wind and normalizing coefficients are heuristic. The service estimates relative opportunity and cannot predict garment drying duration.

## Live input and controlled horizon

Raw responses were captured from the deployed Lambda and the local candidate, using a live Open-Meteo Bhubaneswar forecast. At 04:00 UTC on December 21, the first matching daylight example showed:

| Input or output | Deployed API | Local candidate, same forecast | Local controlled 75° profile |
| --- | ---: | ---: | ---: |
| Direct horizontal / diffuse horizontal, W/m² | 234 / 178 | 234 / 178 | 234 / 178 |
| Forecast DNI, W/m² | absent | 460.2 | 460.2 |
| 03:30 UTC solar elevation / azimuth | absent | 30.69° / 135.42° | 30.69° / 135.42° |
| Local horizon | unknown | unknown | 75° |
| Local received direct / diffuse, W/m² | unknown / unknown | unknown / unknown | 0 / 11.92 |
| Open-sky scoring estimate, W/m² | 412 in legacy field | 412, explicitly typed | unavailable because local components are known |
| Best-window balcony score | 0.6534 | 0.6534 | 0.4367 |

Eight synthetic user-confirmed bearings exercise the save-and-reuse path. They provide test input for obstruction and isotropic sky view, with live weather held fixed. They are not measurements of the Bhubaneswar site. See [geospatial rehearsal and source licences](handoff/AUTOSHADOW_BACKEND_HANDOFF.md), [Copernicus attribution](../fixtures/COPERNICUS_NOTICE.txt), and the [window model](DRYING_SCORE.md).

## Dataset packaging and bounded coverage

The standard container runs with weather-only geometry. Optional `terrain`, `buildings` and `combined` image targets reuse the same Lambda. Terrain needs the verified manifest plus licensed tiles. Buildings need an approved bounded catalog at `backend/building-assets/catalog.json`, an attribution file at `backend/building-assets/ATTRIBUTION.txt` and a pinned SHA-256 passed as `BUILDING_CATALOG_SHA256`. The build validates the digest, dataset type and catalog parser. CDK takes `DHOOPDRY_ENABLE_BUILDINGS=true` and the same `DHOOPDRY_BUILDING_CATALOG_SHA256`. Do not configure an unverified estimate as a measured height. Independent ground elevations and matching vertical datums are required for terrain alignment with the building model. A terrain-only compare requires an explicit observer offset above the DSM surface. The above-ground spot height is distinct.

A fresh Bhubaneswar Overture `2026-12-16.0` extract contained 685 footprints in the bounded area and no source heights among 98 candidates in the 150 m test. The building-only query supported 10 of 72 bearings, with insufficient coverage for a sky-view factor. The combined local image validated the pinned catalog and the two Copernicus GLO-30 tiles and passed the Lambda runtime's live forecast and analysis smoke. Site observations are still needed to establish actual local shade.

## Verification and outstanding evidence

Controlled API and provider tests cover unobstructed, shaded, east/west incidence, limited diffuse sky, terrain, building, combined evidence, sparse SkyScan, applied full-profile control, missing geometry and night. The NREL SPA reference case checks azimuth and apparent zenith independently of the application's expected fixture values. Existing window, rain, tie and cache tests continue to exercise the deterministic ranking. These tests verify model behavior and API semantics. Site field tests, calibrated angles and measured laundry experiments are separate release evidence.
