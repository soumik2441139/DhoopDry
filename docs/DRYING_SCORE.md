# Drying suitability score

## Staging evidence

The same 48-hour API requests used Rooftop, Balcony and Courtyard at identical coordinates within each city. Both versions reported unknown horizons for all three spots.

| Location | `opportunity-heuristic-1` scores | `opportunity-heuristic-2` scores |
|---|---|---|
| Delhi | `1.0, 1.0, 1.0` | `0.4927934470848235, 0.4927934470848235, 0.4927934470848235` |
| Bhubaneswar | `1.0, 1.0, 1.0` | `0.6811137080374521, 0.6811137080374521, 0.6811137080374521` |

In the hosted 24-hour Bhubaneswar planner flow, the rooftop with a saved manual horizon scored `0.6792187511431588` and the balcony with an unknown horizon scored `0.6811137080374521`. Replaying the analysis with the stored rooftop profile ID passed.

## Method

`opportunity-heuristic-2` uses the existing OpenAPI v1.0.0 field `relative_opportunity_score`. Open-Meteo supplies hourly weather and horizontal radiation at the request location. pvlib evaluates solar position at the midpoint of each preceding forecast hour using each spot's coordinates. The horizon angle at the solar azimuth blocks the direct component when it meets or exceeds the solar elevation. The sky-view factor scales diffuse radiation using an isotropic sky approximation.

For each daylight hour with sufficient weather, the raw index is:

```text
VPD = 0.6108 × exp(17.27 × T / (T + 237.3)) × (1 − RH / 100)
I   = VPD × (1 + min(wind_mps, 10) / 2) × (1 + received_Wm² / 400) × rain_factor
X   = highest mean I among complete contiguous three-hour windows with daylight
S   = X / (X + 4)
```

Use the full available period for forecasts shorter than three hours. Night hours contribute zero. The routine chooses the best window in the forecast, which can span more than one day. A tie between windows selects the earlier one. The fixed half-score reference of 4 corresponds to 1 kPa VPD, 2 m/s wind, 400 W/m² received radiation and dry weather. Scores approach 1 smoothly, and zero means no opportunity on this index given a supported window. A missing supported window yields an unavailable score or the existing insufficient-data error when every spot is unavailable.

For exposed spots, `rain_factor` multiplies the dry probability by 0.1 when precipitation is forecast to accumulate, or by 1 otherwise. Explicit shelter uses 0.75 when precipitation accumulates and 1 otherwise. Missing rain evidence is flagged and the missing input contributes no penalty. The VPD relationship follows [FAO Irrigation and Drainage Paper 56](https://www.fao.org/4/x0490e/x0490e07.htm). The wind, radiation, rain and reference terms are heuristic choices. They have no textile calibration, measured drying-time interpretation or confidence-probability interpretation.

## Planner comparisons

`POST /api/v1/compare` uses the existing `AnalysisRequest` and returns `ComparisonResult`. Spot scores use the open-sky forecast for unsupported direct or diffuse sunlight components. For ranking, the engine also computes a lower estimate by setting only those unsupported components to zero and retaining the weather terms and supported sunlight. It finds the best complete window at each end of that range. A spot remains a contender if its higher estimate reaches 95% of the strongest lower estimate. A single contender can be recommended. With multiple contenders, `no_clear_winner` has a null winner ID. This range isolates missing shade in the existing model. Forecast errors and uncertainty in supplied horizon measurements are outside the range.

A shared time is reported only when every contender has that same window among its best estimated windows. With several common windows, the earliest is shown. When shade evidence is incomplete, the suggested time is provisional. A comparison can also return `no_suitable_window` with neither a winner nor a time. Existing synchronous and queued clients can continue to use `/api/v1/analyze` and its required single-spot response.

`desired_deadline` is an optional timestamp with a time zone. The comparison API ranks complete, contiguous windows that start at or after the comparison time and end at or before the deadline when supplied. An hour already under way can still appear in the timeline. A three-hour window needs three hourly records. Shorter requested forecast horizons use their full requested length. Open-Meteo's hourly records timestamp the end of each scoring hour. The displayed rain chance is the maximum available hourly chance in the selected window, with separate complete, partial or unavailable coverage. The chance describes an individual hour.

The previous equation was `score = best_window_mean / max(best_window_mean across request spots)`. The denominator made the winner equal 1.0 and all tied winners equal 1.0. The engine also previously allowed shortened trailing windows and assigned a 0.5 rain multiplier when either rain field was missing.

Missing directional geometry leaves daylight sunlight status unknown and estimates radiation using an open sky. The API flags missing inputs separately from suitability. A manual or SkyScan profile stores angles measured at the observer's position, so changing the spot height requires a new profile. The adapter in PR #2 takes `observer_height_m` as an offset above the sampled Copernicus surface. Future wiring must reconcile that reference with the planner's height above ground, because the surface can already include roofs. Height alone does not determine obstruction, and the application shares the forecast wind across spots.
