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

| Stitch reference | Reconstruction status |
| --- | --- |
| Branded splash | Dedicated Android entry view with the exported illustration. Physical launch and layout review pending. |
| Product onboarding | Dedicated mobile view with the exported illustration, composition and Continue action. A qualitative sunlit label replaces the example duration. Full visual comparison pending. |
| GPS and map location | Dedicated mobile view reusing native-aware GPS and configured MapLibre. Export-specific map layout and a credentialed device test are pending. |
| Configure drying spot | Dedicated mobile view with the existing spot fields and validation. Export-specific controls and visual comparison are pending. |
| Analysis processing | Dedicated mobile presentation with the exported illustration, live status and Cancel. Physical Back behavior is pending. |
| Main drying dashboard | Dedicated mobile result view. Original dashboard layout remains pending. |
| Detailed recommendation | Shares the dashboard recommendation content. Dedicated export layout remains pending. |
| Drying spot comparison | Dedicated mobile comparison view. Original card layout and visual comparison are pending. |
| Hourly drying forecast | Dedicated mobile forecast view that retains the selected hour. Original layout and visual comparison are pending. |
| Sunlight explorer | Dedicated view using modelled solar elevation and the supplied hourly evidence. Export layout and visual comparison are pending. |
| SkyScan camera | Existing camera and sensor flow inside Shade. A dedicated camera layout and physical verification are pending. |
| Horizon profile review | Existing raw-bearing review. Dedicated view and visual comparison are pending. |
| AI Drying Advisor | Dedicated view connected to the typed Advisor API, including explicit opt-in and deterministic response handling. Full visual comparison and live provider verification are pending. |
| Saved drying spots | Deferred. Precise-location persistence still needs a consent and deletion flow. |
| Scientific insights | Existing dedicated evidence view with independent feedback preferences and an optional build reference. The Android bridge uses the system click and Capacitor haptics. Export visual comparison and device feedback checks are pending. |

Build from `frontend` with Node 22. Use the approved Android map environment
described in the [functional handoff](../docs/handoff/SOUMIK_SAGNIK_FUNCTIONAL_CONTRACT.md)
if the build should include tiles. The build uses city and coordinate entry
when the map is unavailable.

```powershell
npm ci
$env:VITE_BUILD_REF = (git rev-parse --short HEAD).Trim()
if (git status --porcelain) { $env:VITE_BUILD_REF += "-dirty" }
npm run android:sync
```

Confirm **Method & evidence** displays the build reference. The
[Android build and device checklist](../docs/ANDROID_DEMO.md) covers local
debug packaging and physical verification.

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
