# Functional handoff for Stitch

Sagnik owns screen design and layout. The Stitch project is [Git Integration Setup](https://stitch.withgoogle.com/projects/8843801432314215583). The matching original ZIP contains the fifteen mobile HTML references. The API types in `frontend/src/types/api.generated.ts` are generated from the canonical contract.

| UI integration | Available interface |
| --- | --- |
| M03 Location | `locateCurrent()` and `useLocationFix()` in `services/location.ts`. A fix includes measured accuracy, timestamp and Android permission precision or browser source. Permission, disabled services, timeout and unavailable errors have user-safe messages. The existing location button calls the native-aware service. |
| M03 Map | Existing MapLibre component and separate Android credential configuration. Android requests identify the installed package and signing certificate only to the configured provider origin. Keep website and mobile-restricted keys in separate builds. |
| M09/M10 Forecast and Sunlight | Use `solar_trajectory`, `solar_at_analysis`, `solar_day_events`, `applied_horizon`, and `hourly_conditions`. Join the trajectory using `solar_position_timestamp`, and weather/radiation using the interval-ending `timestamp`. Render local and fallback totals separately. Azimuth is clockwise from true north. |
| SkyScan Camera | Existing rear preview retains manual fallback, user confirmation and lifecycle stop. Android uses local rotation-vector pose when available. The camera finder suggests high-contrast boundaries using small local frames. It cannot classify the object or verify a sightline. `projectSun` requires calibrated true heading, camera pitch, roll and field of view. `heightAboveObserver` requires independent horizontal distance. |
| M12 Review | Keep raw direction samples and angular uncertainty. Saved profile capabilities go in `horizon_profile_id`. Changes to location, pins and height should invalidate the corresponding spot profile. Unknown bearings stay unknown. |
| M13 Advisor | Request the reference with `plan(input, signal, { advisor: true })`. Use `useDryingAdvisor(result.advisor_reference)` and only call `ask` after explicit intent. Render `disabled`, `idle`, `loading`, `ready` or `error` states. Map spot numbers to the current comparison order. Show Bedrock attribution only for `generation_source === "bedrock"`. |
| Feedback | `playFeedback(event)`, `feedbackPreferences()`, and `saveFeedbackPreferences()` in `services/feedback.ts`. The system Android click follows the phone's sound settings and native haptics are opt-in. Browser users retain visible state changes. |
| Errors | Render the structured message primary. Optional request identifiers belong in diagnostic detail. Server-side geometry availability stays visible even when weather is usable. |

The Advisor screen, saved spot presentation and calibration overlays belong in Sagnik's corresponding Stitch screens. The existing results and planner only received functional wiring. Cloud camera interpretation needs a separate model, scene-consent flow and an approved quota. The current app processes frames in memory on-device. Do not point a phone or look directly at the sun to calibrate.

## Android configuration

Use an Amazon Location Maps key with the approved expiry, Mumbai provider resource, `geo-maps:GetTile`, and the Android restriction for `com.dhoopdry.app` plus the SHA-1 fingerprint of the exact signing certificate. Feed the browser-visible scoped key as `VITE_ANDROID_LOCATION_API_KEY` and give `VITE_MAP_STYLE_URL` the approved Maps v2 descriptor. Keep the web key unset for Android. The API-adapter scope is `https://maps.geo` on the configured provider origin. Treat this as a public client key with usage limits and rotation. Android restrictions do not prove device integrity. [AWS Android client identity and MapLibre transport](https://github.com/aws-geospatial/amazon-location-mobile-auth-sdk-android)
