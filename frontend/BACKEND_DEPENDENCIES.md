# Backend dependencies

| Capability | Candidate behavior | Required for further work |
| --- | --- | --- |
| Automatic building shade | Existing `/horizon/evidence` provides supported and unknown bearings. The user can continue with manual SkyScan or a weather estimate when the catalog is unavailable. | Operator-approved catalog and evaluation of local footprint, height and vertical-datum coverage. |
| Solar trajectory | Hourly sunlight visibility, radiation, evaluation timestamp and local horizon angle are shown when returned. | Per-spot azimuth and elevation aligned to `solar_position_timestamp`, with semantics for missing values. |
| Footprints and building heights | Map shows the selected spot and directional evidence guides. | Bounded WGS84 GeoJSON with building and part IDs, host relationships, evidence classification, height and base elevation, datum, and attribution. |
| Floor and facing | Above-ground metres and rain shelter use current backend semantics. | Approved floor-to-height and facing interpretation for horizon analysis. |
| Saved spots and AI Advisor | Deferred. The existing forecast explanation and session SkyScan profile remain available. | Approved persistence, privacy and consent design, or a separately authorized backend AI contract. |

All current calls use generated v1.0.0 types. See the [backend AutoShadow handoff](../docs/handoff/AUTOSHADOW_BACKEND_HANDOFF.md) for the observer-height convention and supported provider evidence.
