# Physical Fabric-Drying Experiment (Pending)

**Status:** `PENDING` — Protocol and measurement template are ready; no physical measurements have been recorded yet.

## Protocol Summary
Follow [docs/PHYSICAL_EXPERIMENT_PROTOCOL.md](../../docs/PHYSICAL_EXPERIMENT_PROTOCOL.md) using matched cotton swatches:
1. **Spots / Conditions:**
   - `direct_sunlight` (open rooftop)
   - `partial_shade` (east/west-facing edge or intermittent shadow)
   - `full_shade` (north-facing or deeply recessed courtyard)
   - `exposed_rooftop_windy` (elevated, unobstructed airflow)
   - `sheltered_balcony` (overhead cover, low airflow)
2. **Pre-hang:** Record dry mass (`dry_mass_g`) and scale resolution (`scale_resolution_g`, e.g. `0.1 g`). Wet swatches equally, drain consistently, record initial wet mass at `t = 0`, and capture DhoopDry's `/api/v1/compare` output before hanging.
3. **Weigh-ins:** Weigh every 30 minutes for at least 2 hours, recording `sun_state` (`direct_sun`, `partial_shade`, `full_shade`), `rain` (`none`, `drizzle`, `rain`), and `wind_note`.
4. **Evaluation:** Compute `water_lost_g = initial_wet_mass_g - mass_g` and compare the observed water-loss ranking against DhoopDry's predicted `relative_opportunity_score` ranking (Spearman/Kendall rank agreement) without fitting or tuning model coefficients on the evaluation trial.

Record all raw observations in [paired_drying_measurements.csv](paired_drying_measurements.csv).
