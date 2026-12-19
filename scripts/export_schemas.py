"""Export standalone JSON Schemas from the canonical OpenAPI specification."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
schemas = json.loads((root / "contracts/v1/openapi.yaml").read_text())["components"]["schemas"]
target = root / "contracts/v1/schemas"
target.mkdir(exist_ok=True)

def localize(value):
    if isinstance(value, dict):
        return {key: (item.replace("#/components/schemas/", "#/$defs/") if key == "$ref" else localize(item)) for key, item in value.items()}
    if isinstance(value, list):
        return [localize(item) for item in value]
    return value

for name in schemas:
    document = {"$schema": "https://json-schema.org/draft/2020-12/schema", "$defs": localize(schemas), "$ref": f"#/$defs/{name}"}
    (target / f"{name}.schema.json").write_text(json.dumps(document, indent=2) + "\n")
