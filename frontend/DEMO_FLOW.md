# Recording the drying planner

## 60–90 second mobile walkthrough

| Time | On-screen action and narration |
| --- | --- |
| 0–13 s | Start at Welcome and choose Delhi. “Two spots at the same address can get the same weather and very different sunlight.” |
| 13–26 s | Review the rooftop and balcony above-ground heights. Request shade for the balcony. “This staging location does not have automatic building coverage. We can still compare forecasts or add our own skyline.” |
| 26–45 s | Open manual SkyScan. Add and review a few directions. Explain that the skyline is an estimate and gaps in the measurements leave uncertainty. Label example angles on screen when an actual measurement is unavailable. |
| 45–60 s | Submit the profile and compare spots. Read the recommended window or the tie exactly as returned. Mention any rain warning or unavailable geometry. |
| 60–75 s | Scrub the hourly view, point out the separate fixed best-window score, and open Scientific insights to show the model and provenance. |

For a backup recording, skip the scan and run the weather-based comparison. Use the fixed publication deadline and ordinary staging request volume. Never claim automatic building shade is active when the service returns `missing_geometry`.

Use the approved HTTPS frontend with its staging API configured. Confirm that the page opens without a synthetic-data banner. For a local recording, run the integration backend and frontend as described in FRONTEND_HANDOFF.md. Identify that recording as a local integration demo. City coordinates avoid sharing a personal location.

1. Select **Delhi** from Location. Keep **Rooftop** and **Balcony** selected. Expand **Spot heights above ground (m)** and review the editable assumptions.
2. Select **Find drying window** once. Leave the loading state visible until the backend returns. Read the recommended spot and time window. If the explanation says the spots are similar, mention the tie.
3. Under **Compare spots**, switch between Rooftop and Balcony. Move the **Forecast hour** slider. Show the selected time, received radiation, temperature and rain. Missing sunlight indicates that the backend lacks evidence for that hour.
4. Select **Edit location or spots**. Open **SkyScan · Calibrate a horizon**, then **Calibrate Balcony**. Use measured directions and elevations if available. For a reproducible illustration, explicitly label the following as manually configured example angles: north 10°, east 30°, south 20°, west 10°. Enter 0, 90, 180 and 270 in **Direction °** with the corresponding **Elevation °**, selecting **Save direction** each time. Click a saved angle, adjust it, then select **Save correction**. Enter an illustrative measurement uncertainty of 5°. Select **Apply horizon** and wait for confirmation.
5. Select **Find drying window** again. Show the returned comparison and any limitations. A change in rank depends on the current forecast.
6. Open **Method & evidence**. Show the weather source, model and validation evidence returned by the backend. Describe the recommendation as a comparison of drying conditions.

For mobile, record in portrait and scroll to the forecast-hour control. If the configured map is available, open **Choose on map**, check attribution and zoom, and place a balcony pin. City and coordinate inputs are available if tiles or WebGL fail. Avoid recording API keys or a private address.

For the reviewed frontend branch, open **AutoShadow · Check nearby obstructions** and check the selected spot. If the service reports missing geometry, show the fallback and complete the comparison using a real user-entered SkyScan. The December 20 staging probe found the building catalog disabled in both test cities. A local, configured catalog can show the directional chart, supported and unknown bearings, and the overlay for the selected pin. Label any screenshot or clip that uses a developer fixture as a synthetic example. The sun panel can show the selected hour's visibility and local horizon. The current API does not supply trajectory angles.
Record from [Amplify staging](https://staging.dqfbmvkz2zy41.amplifyapp.com). Both cities and manual SkyScan profile reuse passed from that origin. For the map segment, place a balcony pin and keep the AWS and HERE attribution visible.
