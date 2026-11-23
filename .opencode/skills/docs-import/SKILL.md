---
name: docs-import
description: Bring external or upstream contract material into docs/external/ classified by kind with provenance headers and index rows, audited by docs-review before commit. Use when adopting external/upstream specs or cross-project contracts (e.g. OIDC provider contracts or companion architecture specs).
---

# Docs Import

Bring external material into the canonical set under `docs/external/`. Inbound counterpart to `docs-promote`. Read `docs/README.md`'s docs-import section first.

Load `orchestrator`, `docs-aware`, `doc-writer`, and `commit-style`. Dispatch independent review via `docs-review` (`docs-reviewer` agent, or `oracle` fallback).

## When This Applies

When adopting upstream architecture/protocol contracts or companion boundary specs into `docs/external/`. Never use for Grocerun's own decisions or designs (`docs-promote` owns those).

## Phase 1 — Locate and Classify

1. Inspect the external source and capture its version (commit hash, release tag, or consulted date).
2. Apply the T-shape: keep broad external context as a line and link; copy in full only the stem that binds Grocerun (interfaces, schemas, contracts).
3. Classify each candidate by kind (`adr/`, `constraints/`, `diagrams/`, `technical-design/`).

## Phase 2 — Propose

Present the import table for approval before writing:

| Local path | Upstream source | Upstream key | Version | Treatment |
|---|---|---|---|---|
| `docs/external/<kind>/<file>` | `<source>` | `<key>` | `<rev or date>` | `verbatim` / `adapted` |

- `verbatim`: upstream ADRs/specs adopted under upstream key, never edited below the provenance header.
- `adapted`: diagrams or constraints scoped/named for Grocerun.

## Phase 3 — Unattended Write & Docs Review

1. Write all approved rows in-session via `doc-writer` (provenance header + `docs/external/README.md` index row; record any local divergence in `docs/adr/README.md` instead of editing `verbatim` files).
2. Dispatch `docs-review` (`docs-reviewer`, or `oracle` fallback) immediately to verify provenance, treatment fidelity, links, and boundary discipline, folding in fixes before returning.

## Phase 4 — Audited Diff Review & Commit Confirmation

Present the written files/diffs, `docs-reviewer` verdict, and proposed `docs:` commit message in one handoff, then commit on confirmation.
