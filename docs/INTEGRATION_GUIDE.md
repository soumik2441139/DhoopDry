# Integration

Personal branches start at the same Phase 0 baseline. Pull requests target `integration/dhoopdry`; Soumik resolves shared changes and tests the combined application. Promote a tested integration commit to `main` by reviewed pull request. Main protection requires repository permissions and team approval. No remote exists yet; replace `https://github.com/soumik2441139/DhoopDry.git` only after Soumik creates/links the actual GitHub repository.

Run `python scripts/export_schemas.py`, `cd frontend && npm run contract:generate`, backend pytest, and frontend build after any contract edit. Scientific endpoints remain unavailable until real providers and validated computation are integrated.
