"""Build the canonical OpenAPI contract and standalone component schemas.

The schema definitions below are the sole editable public model source. Generated
artifacts are committed so every branch starts with identical interfaces.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
S = {}

def obj(model_name, required=(), **fields):
    S[model_name] = {"type": "object", "additionalProperties": False,
               "properties": fields, "required": list(required)}

def st(**kw): return {"type": "string", **kw}
def num(**kw): return {"type": "number", **kw}
def integer(**kw): return {"type": "integer", **kw}
def boolean(**kw): return {"type": "boolean", **kw}
def ref(name): return {"$ref": f"#/components/schemas/{name}"}
def arr(item): return {"type": "array", "items": item}
def nullable(value): return {"anyOf": [value, {"type": "null"}]}
def enum(*values): return st(enum=list(values))
ts = st(format="date-time", description="ISO 8601 with explicit timezone")
geo = ref("GeoLocation")
obj("GeoLocation", ["latitude", "longitude"], latitude=num(minimum=-90, maximum=90), longitude=num(minimum=-180, maximum=180))
obj("DataProvenance", ["classification", "source", "retrieved_at"], classification=enum("observed","weather_model","dataset_estimated","manually_configured","sensor_estimated","assumed","synthetic_fixture"), source=st(), retrieved_at=ts, dataset_resolution_m=nullable(num(minimum=0)), dataset_age_hours=nullable(num(minimum=0)), details=nullable(st()))
obj("ModelMetadata", ["model_version"], model_version=st(), validation_status=enum("unvalidated","experimental","validated"))
obj("UncertaintyMetadata", ["explanation", "missing_inputs"], explanation=st(), missing_inputs=arr(st()), drying_time_status=enum("unavailable","experimental","validated"))
obj("ObstructionSample", ["azimuth_deg", "elevation_deg"], azimuth_deg=num(minimum=0, exclusiveMaximum=360), elevation_deg=num(minimum=-90, maximum=90), uncertainty_deg=nullable(num(minimum=0)))
obj("HorizonProfile", ["samples", "geometry_provenance", "model_version"], samples=arr(ref("ObstructionSample")), geometry_provenance=ref("DataProvenance"), resolution_deg=nullable(num(exclusiveMinimum=0)), sky_view_factor=nullable(num(minimum=0,maximum=1)), missing_data=arr(st()), cache_status=enum("hit","miss","bypass"), model_version=st())
obj("DryingSpot", ["spot_id", "name", "type", "observer_height_m", "geometry_assumptions"], spot_id=st(minLength=1), name=st(minLength=1), type=enum("rooftop","courtyard","balcony","custom"), location=nullable(geo), observer_height_m=num(minimum=0), orientation_deg=nullable(num(minimum=0,exclusiveMaximum=360)), overhead_obstruction=nullable(st()), horizon_profile_id=nullable(st()), horizon_profile=nullable(ref("HorizonProfile")), geometry_assumptions=arr(st()))
obj("WeatherHour", ["timestamp", "temperature_c", "relative_humidity_pct", "dew_point_c", "wind_speed_mps", "wind_direction_deg", "cloud_cover_pct", "precipitation_mm", "precipitation_probability_pct", "direct_radiation_wm2", "diffuse_radiation_wm2", "solar_irradiance_wm2"], timestamp=ts, temperature_c=nullable(num()), relative_humidity_pct=nullable(num(minimum=0,maximum=100)), dew_point_c=nullable(num()), wind_speed_mps=nullable(num(minimum=0)), wind_direction_deg=nullable(num(minimum=0,exclusiveMaximum=360)), cloud_cover_pct=nullable(num(minimum=0,maximum=100)), precipitation_mm=nullable(num(minimum=0)), precipitation_probability_pct=nullable(num(minimum=0,maximum=100)), direct_radiation_wm2=nullable(num(minimum=0)), diffuse_radiation_wm2=nullable(num(minimum=0)), solar_irradiance_wm2=nullable(num(minimum=0)))
obj("WeatherForecast", ["location","source_timestamp","retrieved_at","hours","radiation_temporal_basis","provenance","quality_notes"], location=geo, source_timestamp=ts, retrieved_at=ts, hours=arr(ref("WeatherHour")), radiation_temporal_basis=enum("instantaneous","preceding_hour_average","unknown"), provenance=ref("DataProvenance"), quality_notes=arr(st()))
obj("SolarPosition", ["timestamp","azimuth_deg","elevation_deg"], timestamp=ts, azimuth_deg=num(minimum=0,exclusiveMaximum=360), elevation_deg=num(minimum=-90,maximum=90))
obj("SolarExposure", ["timestamp","sunlit","incoming_radiation_wm2","integrated_energy_whm2"], timestamp=ts, sunlit=nullable(boolean()), incoming_radiation_wm2=nullable(num(minimum=0)), integrated_energy_whm2=nullable(num(minimum=0)))
obj("AnalysisRequest", ["location","forecast_hours","spots"], location=geo, forecast_hours=integer(minimum=1,maximum=168), spots=arr(ref("DryingSpot")), fabric_category=nullable(st()), initial_moisture_pct=nullable(num(minimum=0,maximum=100)), desired_deadline=nullable(ts), horizon_profile_ids=arr(st()))
obj("DryingSpotResult", ["spot_id","relative_opportunity_score","hourly_exposure","geometry_assumptions"], spot_id=st(), relative_opportunity_score=nullable(num(minimum=0,maximum=1)), hourly_exposure=arr(ref("SolarExposure")), geometry_assumptions=arr(st()))
obj("Recommendation", ["spot_id","window_start","window_end","explanation"], spot_id=st(), window_start=ts, window_end=ts, explanation=st())
obj("AnalysisResult", ["recommendation","spots","weather","provenance","model","uncertainty","cache_status"], recommendation=ref("Recommendation"), spots=arr(ref("DryingSpotResult")), weather=ref("WeatherForecast"), provenance=arr(ref("DataProvenance")), model=ref("ModelMetadata"), uncertainty=ref("UncertaintyMetadata"), cache_status=enum("hit","miss","bypass"))
obj("JobAccepted", ["job_id","poll_url","status"], job_id=st(), poll_url=st(), status=enum("queued"))
obj("StructuredError", ["code","message","request_id","retryable"], code=enum("invalid_coordinates","missing_weather_data","missing_geometry","unsupported_coverage","invalid_horizon_configuration","provider_timeout","rate_limited","scientific_failure","unknown_job","expired_job","infrastructure_failure","not_implemented"), message=st(), request_id=st(), retryable=boolean(), details=nullable({"type":"object","additionalProperties":True}))
obj("JobStatus", ["job_id","status"], job_id=st(), status=enum("queued","running","completed","failed"), result=nullable(ref("AnalysisResult")), error=nullable(ref("StructuredError")))
obj("ValidationEvidence", ["component","method","status","metrics","dataset_provenance","limitations"], component=st(), method=st(), status=enum("not_started","in_progress","validated","inconclusive"), metrics={"type":"object","additionalProperties":num()}, dataset_provenance=nullable(ref("DataProvenance")), limitations=arr(st()))
obj("ValidationSummary", ["evidence"], evidence=arr(ref("ValidationEvidence")))
obj("HealthStatus", ["status"], status=enum("live"))
obj("ReadyStatus", ["status","dependencies"], status=enum("ready"), dependencies={"type":"object","additionalProperties":boolean()})
obj("HorizonRequest", ["location","observer_height_m","geometry_source","azimuth_resolution_deg","terrain_radius_m"], location=geo, observer_height_m=num(minimum=0), geometry_source=enum("terrain","building","manual","combined"), obstruction_samples=arr(ref("ObstructionSample")), azimuth_resolution_deg=num(exclusiveMinimum=0,maximum=90), terrain_radius_m=num(minimum=1,maximum=50000))
obj("SkyScanRequest", ["location","samples","measurement_uncertainty_deg"], location=geo, samples=arr(ref("ObstructionSample")), measurement_uncertainty_deg=num(minimum=0), orientation_calibration=nullable(st()))
obj("SkyScanProfile", ["profile_id","horizon","warnings","geometry_provenance"], profile_id=st(), horizon=ref("HorizonProfile"), warnings=arr(st()), geometry_provenance=ref("DataProvenance"))
obj("WindowRain", ["peak_hourly_rain_chance_pct","chance_coverage","rain_possible"], peak_hourly_rain_chance_pct=nullable(num(minimum=0,maximum=100)), chance_coverage=enum("complete","partial","unavailable"), rain_possible=boolean())
obj("DryingWindow", ["start","end","rain"], start=ts, end=ts, rain=ref("WindowRain"))
obj("SpotComparison", ["status","winner_spot_id","window","shade_unknown","desired_deadline","explanation"], status=enum("clear_winner","no_clear_winner","no_suitable_window"), winner_spot_id=nullable(st()), window=nullable(ref("DryingWindow")), shade_unknown=boolean(), desired_deadline=nullable(ts), explanation=st())
obj("HourlyConditions", ["timestamp","solar_position_timestamp","solar_visibility","horizon_angle_deg","received_direct_wm2","received_diffuse_wm2","radiation_data_available","open_sky_fallback","relative_hourly_suitability"], timestamp=ts, solar_position_timestamp=ts, solar_visibility=enum("night","direct_visible","obstructed","visibility_unknown"), horizon_angle_deg=nullable(num(minimum=-90,maximum=90)), received_direct_wm2=nullable(num(minimum=0)), received_diffuse_wm2=nullable(num(minimum=0)), radiation_data_available=boolean(), open_sky_fallback=boolean(), relative_hourly_suitability=nullable(num(minimum=0,maximum=1)))
spot_fields = S["DryingSpotResult"]["properties"]
obj("ComparisonSpotResult", [*spot_fields,"hourly_conditions","geometry_evidence","geometry_provenance","daylight_hours","daylight_hours_with_horizon"], **spot_fields, hourly_conditions=arr(ref("HourlyConditions")), geometry_evidence=enum("weather_only","manual","terrain","autoshadow","synthetic","dataset","insufficient"), geometry_provenance=nullable(ref("DataProvenance")), daylight_hours=integer(minimum=0), daylight_hours_with_horizon=integer(minimum=0))
comparison_fields = {k: v for k, v in S["AnalysisResult"]["properties"].items() if k != "recommendation"}
comparison_fields["spots"] = arr(ref("ComparisonSpotResult"))
obj("ComparisonResult", ["comparison", *comparison_fields], comparison=ref("SpotComparison"), **comparison_fields)
angle = nullable(num(minimum=-90,maximum=90))
obj("HorizonRayEvidence", ["azimuth_deg","elevation_deg","building_deg","terrain_deg","skyscan_deg","used_sources","uncertainty_deg","missing","building_height_evidence"], azimuth_deg=num(minimum=0,exclusiveMaximum=360), elevation_deg=angle, building_deg=angle, terrain_deg=angle, skyscan_deg=angle, used_sources=arr(enum("buildings","terrain","skyscan")), uncertainty_deg=nullable(num(minimum=0)), missing=arr(st()), building_height_evidence=arr(st()))
obj("HorizonEvidence", ["profile","rays"], profile=ref("HorizonProfile"), rays=arr(ref("HorizonRayEvidence")))

def response(model, description="Success"):
    return {"description":description,"content":{"application/json":{"schema":ref(model)}}}
def op(method, path, operation, responses, body=None, parameters=None):
    value={"operationId":operation,"responses":responses}
    if body: value["requestBody"]={"required":True,"content":{"application/json":{"schema":ref(body)}}}
    if parameters: value["parameters"]=parameters
    return {path:{method:value}}
err={str(code):response("StructuredError","Error") for code in (400,404,409,422,429,500,502,503,504)}
paths={}
def add(item):
    for path,methods in item.items(): paths.setdefault(path,{}).update(methods)
add(op("get","/health","health",{"200":response("HealthStatus")}))
add(op("get","/ready","ready",{"200":response("ReadyStatus"),"503":err["503"]}))
add(op("get","/api/v1/weather","weather",{"200":response("WeatherForecast"),**err},parameters=[{"name":n,"in":"query","required":True,"schema":s} for n,s in [("latitude",num(minimum=-90,maximum=90)),("longitude",num(minimum=-180,maximum=180)),("forecast_hours",integer(minimum=1,maximum=168))]]))
for path,operation,body,result in [("/api/v1/horizon","horizon","HorizonRequest","HorizonProfile"),("/api/v1/skyscan/profile","skyscanProfile","SkyScanRequest","SkyScanProfile"),("/api/v1/analyze","analyze","AnalysisRequest","AnalysisResult")]:
    add(op("post",path,operation,{"200":response(result),"202":response("JobAccepted","Accepted"),**err},body=body))
paths["/api/v1/skyscan/profile"]["post"]["parameters"] = [
    {"name":"preserve_gaps","in":"query","schema":boolean(default=False)},
    {"name":"measured_at","in":"query","schema":ts},
]
add(op("post","/api/v1/compare","compareSpots",{"200":response("ComparisonResult"),**err},body="AnalysisRequest"))
add(op("post","/api/v1/horizon/evidence","horizonEvidence",{"200":response("HorizonEvidence"),**err},body="HorizonRequest"))
add(op("get","/api/v1/jobs/{job_id}","jobStatus",{"200":response("JobStatus"),**err},parameters=[{"name":"job_id","in":"path","required":True,"schema":st()}]))
add(op("get","/api/v1/validation/summary","validationSummary",{"200":response("ValidationSummary"),**err}))
spec={"openapi":"3.1.0","info":{"title":"DhoopDry API Contract","version":"1.0.0","description":"WGS84; SI units; azimuth clockwise from true north. Missing observations are null. Synthetic fixtures are development only."},"paths":paths,"components":{"schemas":S}}
out=ROOT/"contracts/v1"; out.mkdir(parents=True,exist_ok=True)
(out/"openapi.yaml").write_text(json.dumps(spec,indent=2)+"\n",encoding="utf-8")
for name in S:
    standalone={"$schema":"https://json-schema.org/draft/2020-12/schema","$id":f"https://dhoopdry.example/contracts/v1/{name}.schema.json","$defs":{k:{**v} for k,v in S.items()},"$ref":f"#/$defs/{name}"}
    def localize(x):
        if isinstance(x,dict): return {k:(v.replace("#/components/schemas/","#/$defs/") if k=="$ref" else localize(v)) for k,v in x.items()}
        if isinstance(x,list): return [localize(v) for v in x]
        return x
    target=out/"schemas"; target.mkdir(exist_ok=True)
    (target/f"{name}.schema.json").write_text(json.dumps(localize(standalone),indent=2)+"\n",encoding="utf-8")
