# docs/external/

Imported or adapted external contracts and upstream specifications live under `docs/external/`, isolated from Grocerun's authored engineering docs.

Every imported file must start with a provenance header:

```text
Source:       <repo path | URL | upstream doc>
Version:      <commit hash | tag | consulted YYYY-MM-DD>
Upstream key: <upstream identifier, if any>
Treatment:    verbatim, do not edit | adapted
```

- `verbatim` files are never edited below the provenance header; record any Grocerun divergence in [`docs/adr/README.md`](../adr/README.md).
- External PlantUML `.puml` diagrams carry a one-line provenance comment at the top of the file.

## Index

| Local path | Upstream source | Upstream key | Version | Treatment |
|---|---|---|---|---|
| *(none imported yet)* | — | — | — | — |
