# Mobile performance

The baseline is `430b97786aa1673e9754ec039f1b5aad1ee37823`. Both revisions were built with `npm run build:staging` and served on local loopback. Chromium 161.0.8219.4 ran five cold page loads per revision at 390 × 844 CSS pixels and device scale 2. Caching was disabled. The emulated network used 150 ms latency, 1.6 Mbps download and 0.75 Mbps upload, with 4× CPU slowdown. Each run observed page metrics for 2.2 seconds after load, without interaction.

| Measure | Before | Candidate |
| --- | ---: | ---: |
| Median largest contentful paint | 1.076 s | 1.132 s |
| Median cumulative layout shift | 0 | 0.00005 |
| Median initial requests, including navigation | 4 | 4 |
| Initial JavaScript, gzip | 82.20 kB | 85.31 kB |
| Deferred MapLibre JavaScript, gzip | 287.08 kB | 287.18 kB |
| Deferred SkyScan JavaScript, gzip | 3.97 kB | 5.12 kB |

The candidate meets the specified 2.5 s LCP, 0.1 CLS and approximately 110 kB initial JavaScript targets in this lab configuration. It added 3.11 kB to initial JavaScript and the measured median LCP was 56 ms higher. These runs measure the local production welcome screen under emulation. Field performance, real camera cost, map tile latency and backend response time require separate measurements.

With the baseline build kept in `node_modules/.dhoopdry-baseline` and the staging candidate in `dist`, run `node tests/measure-mobile.mjs node_modules/.dhoopdry-baseline dist <screenshot-folder>` from `frontend/`. The optional folder receives before-and-after planner screenshots at 360, 390, 430, 768 and 1440 px.
