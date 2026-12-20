# Stitch implementation matrix

## Android reconstruction

The release worktree starts at integration commit `683f320`. The supplied
`stitch_git_integration_setup (1).zip` contains all 15 `code.html` references
and the example SkyScan photo. Use the HTML as the visual baseline. The older
captures and status table below describe the previous implementation.

The earlier mobile build used hash links to scroll between panels that stayed
visible on one page. The currently tested local Capacitor assets matched the
production bundle. The APK from the phone report was unavailable for a
direct byte comparison.

| Stitch reference | Layout and visual fidelity | Functional integration and navigation | Remaining discrepancy |
| --- | --- | --- | --- |
| Branded splash | Exported motif, brand, and centred opening layout | Android cold entry links to onboarding | Shared header and explicit Continue action differ from the full-screen tappable reference. Phone launch pending. |
| Product onboarding | Exported cross-section above the headline, Inter copy, and bottom CTA | Continue opens Location | Example duration is a qualitative sunlit label. Only the supplied slide is displayed. |
| GPS and map location | Map-first layout above the location sheet on narrow screens | City, coordinates, native-aware GPS, and real MapLibre when configured | Reference uses standalone search and an edge-to-edge city map. Credentialed Android rendering and GPS precision checks remain open. |
| Configure drying spot | Spot chips, compass card, building elevation and floor presets | Each selected spot sends its own height, facing, and shelter. Exact height entry stays available. | The forecast can compare multiple spots, so a selector is needed to switch the active geometry card. |
| Analysis processing | Exported solar motif and centred status with Cancel | Pending forecast status and native Back cancel the active request | No percentage or server stages are shown because the API does not expose progress. |
| Main drying dashboard | Summary card, compact hourly bars, two weather tiles, and stacked alternative spots | All scores and weather come from the result. Card links lead to Details, Hourly, and Compare. | Weather is omitted if the comparison has no eligible window. Sample marketing badges and secondary per-spot time ranges are omitted. |
| Detailed recommendation | Separate summary, physical factors, evidence, and actions | Uses the same immutable forecast and returns to the dashboard or comparison | The API supplies a suitability score and evidence, so the UI omits invented per-factor scores. |
| Drying spot comparison | Exported cross-section, synchronized exposure ribbons, and legible unknown and obstruction states | Spot selection carries to hourly and sunlight views | The illustration is labelled as an example. Its sample exposure durations were removed. |
| Hourly drying forecast | Solar and suitability curves, selected-hour marker, and weather tiles | Scrubbing changes displayed measurements while preserving the original best-window score | Per-series scales are labelled. Missing values produce gaps. |
| Sunlight explorer | Dedicated solar trajectory, forecast values, and horizon evidence | Uses modelled angles and timestamps when supplied, otherwise marks trajectory unavailable | The dark architectural viewport in the reference is represented by real charts. Staging returned no trajectory in the live check. |
| SkyScan camera | Dedicated camera or manual-measurement view | Reuses camera lifecycle, sensor calibration, review, and recovery. Leaving the view removes the preview. | Matching Android camera chrome, device orientation and physical calibration remain open. |
| Horizon profile review | Separate profile view with existing compass and raw bearing detail | Opens the applied profile for the selected spot and returns to Shade | Physical sensor accuracy and final visual matching remain open. |
| AI Drying Advisor | Separate prompt actions, evidence, and answer area | Sends an opted-in analysis reference only after intent. Supports fallback, errors and cancellation. | The approved live staging comparison returned no Advisor reference. Browser verification uses fixtures. |
| Saved drying spots | Stacked spot cards with use and remove actions | Stores settings locally and restores them at the current location without a saved horizon | No coordinates, map pins, or horizon profiles are saved. One saved preset per spot type. |
| Scientific insights | Dark method overview and separate source and model information | Uses backend validation and exposes persisted sound and haptic preferences plus the build reference | The reference uses separate concept cards. Device feedback and final theme comparisons remain open. |

The visual comparison pairs each original HTML export with its production
Chromium capture at 360, 390 and 412 CSS pixels. The original renders use the
export’s Tailwind configuration with local Manrope, Inter, Fira Code, and
Material Symbols files. The app bundles the three text fonts and uses its
existing Lucide icon library. All 15 routes fit the three test widths without
horizontal overflow. Camera, comparison and Advisor values in the visual
captures are synthetic. The separate staging check below used live forecasts.

The approved live staging comparison used the public Bhubaneswar city centre
and two synthetic spots. The endpoint returned 24 Open-Meteo forecast hours,
two spot results, weather-only geometry and no clear winner. It supplied no
solar trajectory or Advisor reference. Those features are also exercised
with clearly labelled local fixtures. No historical audio files were found
in Git. Android uses the existing system click and Capacitor haptics. Browser
sound is an opt-in Web Audio cue with an independent vibration preference.

Build from `frontend` with Node 22. Use the approved Android map environment
described in the [functional handoff](../docs/handoff/SOUMIK_SAGNIK_FUNCTIONAL_CONTRACT.md)
if the build should include tiles. The build uses city and coordinate entry
when the map is unavailable.

```powershell
npm ci
$env:VITE_BUILD_REF = (git rev-parse --short HEAD).Trim()
if (git status --porcelain) { $env:VITE_BUILD_REF += "-dirty" }
npm run android:sync
Set-Location android
.\gradlew.bat assembleDebug
```

On Soumik's machine, set `JAVA_HOME` to JDK 21 and `ANDROID_HOME` to the
Android SDK with Platform and Build Tools 36 installed before running these
commands. With a device attached, run from `frontend/android`:

```powershell
adb devices -l
adb install -r .\app\build\outputs\apk\debug\app-debug.apk
```

Confirm **Method & evidence** displays the build reference. The
[Android build and device checklist](../docs/ANDROID_DEMO.md) covers local
debug packaging and physical verification.

The local debug assembly stopped when the Gradle wrapper could not resolve
its distribution host. This workstation also had no Android SDK or `adb`
available. On the installed APK, verify hardware Back from processing, camera,
and forecast views. Check safe areas with the keyboard open, location permission
and accuracy, camera lifecycle after backgrounding, map tiles on mobile data,
and actual sound and haptic feedback with each preference independently disabled.
The browser suite exercises the hardware Back listener through a simulated
Capacitor bridge and verifies that cancelling a comparison discards a late
native response. It also checks independent audio and vibration calls. These
checks cover interaction wiring. The phone check covers audible output,
physical vibration, and the actual Android system bars.

## Previous implementation

Base `430b97786aa1673e9754ec039f1b5aad1ee37823`. The 15 references are the `code.html` files within the supplied `stitch_git_integration_setup` archive. The candidate uses the export's Winter Ivory, navy, ice and amber palette, rounded panels, compact header, bottom navigation, dark measurement surfaces and Manrope headings. It reuses the locally bundled Manrope face for the body, and Lucide for controls. The static previews and their sample outputs remain design references.

The repository includes [before](docs/stitch/before-390.png) and [after](docs/stitch/after-390.png) captures at 390 CSS pixels from the staging builds. The full screenshot set and recording are in the implementation handoff.

| Stitch folder | Journey and implemented interface | Code and data | Priority and status | Matching capture |
| --- | --- | --- | --- | --- |
| `m01_branded_splash` | Brand and theme control in the app header, immediately ready to use | `MobileShell.tsx`, local theme state | P0 · A · supported as the live shell | `390-welcome.png` |
| `m02_product_onboarding` | Illustrated welcome and direct entry to the planner | `main.tsx`, existing local winter illustration, no API | P0 · A · implemented inline | `390-welcome.png` |
| `m03_gps_map_location` | City, explicit GPS, coordinate entry, map and pin selection | `main.tsx`, `Map.tsx`, browser geolocation, Amazon Location | P0 · B · address search deferred pending a supported service | `390-location.png`, `390-map.png` |
| `m04_configure_drying_spot` | Select spots and configure names, pins, above-ground heights, rain shelter and deadline | `main.tsx`, generated `DryingSpot` | P0 · B · facing and floor inputs pending geometry semantics | `390-spots.png` |
| `m06_analysis_processing` | Indeterminate progress, status text, cancellation and retry | `main.tsx`, abortable `/compare` | P0 · A · implemented | `390-processing.png` |
| `06_main_drying_dashboard_mobile` | Top recommendation, forecast and spot navigation | `Results.tsx`, `MobileShell.tsx`, `/compare` | P0 · A · implemented | `390-recommendation-synthetic.png` |
| `m07_detailed_recommendation` | Best window, tie and no-window cases, rain risk and backend explanation | `Results.tsx`, `SpotComparison` | P0 · A · implemented | `390-recommendation-synthetic.png` |
| `m08_drying_spot_comparison` | Side-by-side best-window cards with selection and hourly entry | `Results.tsx`, `ComparisonSpotResult` | P0 · A · implemented | `390-comparison-synthetic.png` |
| `m09_hourly_drying_forecast` | Selectable hour, received-radiation chart, weather cards and evidence details | `Results.tsx`, timestamped weather and hourly conditions | P0 · A · implemented | `390-hourly-synthetic.png` |
| `m10_sunlight_explorer_mobile` | Sunlight visibility, received radiation, directional evidence and explicit unavailable trajectory | `Results.tsx`, `Geometry.tsx`, `Map.tsx`, `/compare`, `/horizon/evidence` | P2 · B · verified solar angles and building geometry needed | `390-hourly-synthetic.png`, `390-shade-unavailable-synthetic.png` |
| `09_skyscan_camera_mobile` | Camera reticle, readiness, approximate reading review, manual entry, undo and clear | `Scan.tsx`, camera and orientation events, sparse `/skyscan/profile` | P0 · A · implemented, physical verification pending | `390-skyscan-manual.png`, `390-skyscan-camera-synthetic.png` |
| `m12_horizon_profile_review` | Compass, saved raw bearing inspection, uncertainty and correction | `Scan.tsx` `HorizonReview`, saved sparse profile | P1 · A · implemented | `390-horizon-review-synthetic.png` |
| `m13_ai_drying_advisor` | Deferred; deterministic recommendation explanations remain available | Approved AI contract and provider needed | C · deferred | — |
| `m14_saved_drying_spots` | Deferred; current spot setup remains available during navigation | Persistence, retention, consent and privacy decisions needed | C · deferred | — |
| `m15_scientific_insights` | Method, model provenance, limitations and validation evidence | `Results.tsx` `Method`, `/validation/summary`, comparison sources | P0 · A · implemented | `390-insights-synthetic.png` |

The location and shade controls live in the continuous planner. Section navigation works with browser back and retains the current session's inputs. The dark theme is explicit and session-only. The demo uses real forecast responses where available. Captures marked synthetic use test fixtures and scripted sensor readings. Dark camera previews show the user's stream when granted. The supplied example camera photo is excluded from the real camera experience.
