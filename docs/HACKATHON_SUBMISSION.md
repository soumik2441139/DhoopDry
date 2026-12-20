# Winter Hacks submission

The official WeMakeDevs rulebook requires one submission per team through the event form, with a public code repository, a short write-up covering the problem, build and AWS role, and a public or unlisted YouTube demo under three minutes. Student verification through AWS Builder Center is mandatory. The event announcement gives the deadline as midnight IST at the end of Sunday, December 20, 2026. Judges use the submitted materials, including the recorded demo. [Event overview](https://www.wemakedevs.org/aws/winter) · [Official rules](https://www.wemakedevs.org/aws/winter/rules) · [Organizer announcement](https://www.wemakedevs.org/blogs/announcing-winter-hacks)

## Short write-up

**DhoopDry helps households choose where and when to hang laundry in winter.** Two spots at the same home can have different sunlight even when they share the same forecast. The planner compares drying windows for rooftop, balcony and courtyard spots using forecast temperature, humidity, wind, rain and sunlight. SkyScan records a manual horizon when the user can estimate nearby obstructions.

We built a React planner on AWS Amplify and a FastAPI scientific backend on Lambda behind API Gateway. DynamoDB saves reusable SkyScan profiles and caches weather calls. Amazon ECR stores the backend image, and CloudWatch gives us traces and request evidence. Open-Meteo supplies forecast weather and pvlib gives solar position. In the separately reproducible terrain quickstart, the backend reads verified Copernicus GeoTIFFs and uses directional horizon samples to reduce estimated radiation in shaded conditions.

The score compares suitability on a fixed heuristic scale. It does not predict how long a garment will take to dry. Copernicus estimates a surface at raster scale and does not measure balcony shadows. The public staging planner demonstrates forecast and manual SkyScan today. The real DEM workflow is available in the local terrain image, and its independent field validation is pending.

## Demo outline, 2 minutes 40 seconds

| Time | Show |
|---|---|
| 0:00–0:20 | Introduce a winter laundry decision and visit the public planner |
| 0:20–1:05 | Use the city selector, compare spots, and inspect humidity, wind, rain and unknown sunlight |
| 1:05–1:35 | Apply a manual SkyScan profile and explain why the recommendation can change |
| 1:35–2:10 | Show the local real-tile demo, its terrain radiation comparison, and the explicit unavailable response |
| 2:10–2:40 | Explain Amplify, API Gateway, Lambda and DynamoDB. Close with the score and dataset limits |

## Before submitting

Keep the hosted demonstration and local science rehearsal clearly identified. The hosted planner can show real forecast weather and an actual user-entered SkyScan. For the local segment, the [rehearsal commands and measured run](handoff/AUTOSHADOW_BACKEND_HANDOFF.md#local-science-rehearsal) show how two controlled Copernicus surface offsets produce different hourly suitability while the overall comparison stays tied. Use the dataset credits for the real Overture footprints and Copernicus tiles. A field demo claiming automatic building-shadow agreement needs measured roof heights, compatible observer and base elevations, and observed sunlight at the demonstration spots.

The hosted demo serves the city and coordinate flow. Job #5 rendered Amazon Location map tiles in Chromium. Lead with the household decision and a real comparison. A strong extended demo can apply a reviewed skyline profile to one spot and show how the hourly estimate changes with the same forecast. Keep the physical Android demo and optional Bedrock feature out of the public claims until verified. [Science rehearsal](SCIENCE_RELEASE_REHEARSAL.md)

**Write-up disclosure**

We used OpenAI Codex for implementation and verification and Google Stitch for mobile design references. Soumik led the backend, model, AWS integration and release. Sagnik owns the frontend and mobile design, geospatial visualization and its integration tests. Atanu owns provider collaboration and scientific field validation. [Team responsibilities](../TEAM_RESPONSIBILITIES.md)

### Judge's review

| Official criterion | Assessment and demo priority |
| --- | --- |
| Idea and impact | A concrete winter household decision. Lead with rooftop versus balcony on the same morning. Show one score change attributable to shade and explain what the user can act on. |
| Built on AWS | Amplify, API Gateway, Lambda, DynamoDB and Amazon Location each serve a product workflow. Show the live AWS-hosted result and keep the architecture explanation to one diagram. |
| Design and usability | City entry and two preselected spots make the hosted flow straightforward. Keep detailed provenance one interaction away. |
| Execution | The live weather and map path works. Missing geometry and a tie are correctly reported. The strongest additional evidence would be a photograph and independent skyline reading from the same site alongside the forecast result. |
| Demo video | Start with the decision, then a live run and a measured-versus-estimated explanation. One credible case makes the scientific contribution clearer than a tour of all features. |

- [ ] Confirm the public source link points at the reviewed `integration/dhoopdry` revision while `main` is held. Open the repository and revision while signed out.
- [ ] Confirm team check-in and AWS Builder Center student verification status.
- [ ] Record the demo with the [Copernicus attribution notice](../fixtures/COPERNICUS_NOTICE.txt), upload it to YouTube, and verify the public or unlisted URL while signed out.
- [ ] Copy the short write-up and coding-tool disclosure into the official team submission form and include the public repository and video links. Include the [staging planner](https://staging.dqfbmvkz2zy41.amplifyapp.com) where the form permits.
- [ ] Submit once per team before the event deadline and retain the confirmation.

The captioned hosted demo has been captured locally. Upload, signed-out playback and the submission receipt remain team actions. See the [release gate](RELEASE_GATE.md) for engineering readiness and [dataset attribution](https://registry.opendata.aws/copernicus-dem/) for the terrain demonstration.
