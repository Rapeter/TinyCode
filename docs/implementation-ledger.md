# TinyCode implementation ledger

This file records decisions that affect reproducibility while TinyCode is built in stages.

- The local project lives at `D:\Desktop\resume\TinyCode`; the remote repository was empty when implementation started, so the project was bootstrapped locally.
- The repository requires Node.js `>=22.19.0`. The machine's default Node is `20.17.0`, so verification uses the bundled Node `24.19.0` runtime explicitly.
- Pi packages are pinned to `0.84.2` so the adapter has a stable SDK baseline.
- `builtinModels` is imported from `@earendil-works/pi-ai/providers/all`; the package root's runtime exports do not expose it even though the declaration surface suggests otherwise.
- Core remains independent of Pi SDK types. Pi Agent and Pi AI types are confined to the model and runtime adapters.
- The first acceptance target is an offline Mock model with real TinyCode tools, permissions, runtime events, and JSONL persistence. Real provider access remains optional.
