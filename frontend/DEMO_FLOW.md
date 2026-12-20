# Recording the drying planner

Use the approved HTTPS frontend with its staging API configured. Confirm that the page opens without a synthetic-data banner. For a local recording, run the integration backend and frontend as described in FRONTEND_HANDOFF.md. Identify that recording as a local integration demo. City coordinates avoid sharing a personal location.

1. Select **Delhi** from Location. Keep **Rooftop** and **Balcony** selected. Expand **Spot heights above ground (m)** and review the editable assumptions.
2. Select **Find drying window** once. Leave the loading state visible until the backend returns. Read the recommended spot and time window. If the explanation says the spots are similar, mention the tie.
3. Under **Compare spots**, switch between Rooftop and Balcony. Move the **Forecast hour** slider. Show the selected time, received radiation, temperature and rain. Missing sunlight indicates that the backend lacks evidence for that hour.
4. Select **Edit location or spots**. Open **SkyScan · Calibrate a horizon**, then **Calibrate Balcony**. Use measured directions and elevations if available. For a reproducible illustration, explicitly label the following as manually configured example angles: north 10°, east 30°, south 20°, west 10°. Enter 0, 90, 180 and 270 in **Direction °** with the corresponding **Elevation °**, selecting **Save direction** each time. Click a saved angle, adjust it, then select **Save correction**. Enter an illustrative measurement uncertainty of 5°. Select **Apply horizon** and wait for confirmation.
5. Select **Find drying window** again. Show the returned comparison and any limitations. A change in rank depends on the current forecast.
6. Open **Method & evidence**. Show the weather source, model and validation evidence returned by the backend. Describe the recommendation as a comparison of drying conditions.

For mobile, record in portrait and scroll to the forecast-hour control. If the configured map is available, open **Choose on map**, check attribution and zoom, and place a balcony pin. City and coordinate inputs are available if tiles or WebGL fail. Avoid recording API keys or a private address.
Record from [Amplify staging](https://staging.dqfbmvkz2zy41.amplifyapp.com). Both cities and manual SkyScan profile reuse passed from that origin. For the map segment, place a balcony pin and keep the AWS and HERE attribution visible.
