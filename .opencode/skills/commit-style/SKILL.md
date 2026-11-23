---
name: commit-style
description: Phase-prefixed commit message format and commit authorization protocol for Grocerun SDDLC.
---

# Commit Style

Keep commit summaries short (<=72 chars), imperative mood, describing *what changed* rather than mechanics. Add a one-paragraph body explaining *why* only when the summary doesn't make it obvious.

## Commit Authorization

Explicit user approval is required before each commit by default:
1. Show the exact commit message you intend to use.
2. Ask for go-ahead (or bundle with the Gate 1 / Gate 2 / Gate 5.2 / Gate 6 handoff).
3. Commit only after explicit confirmation.

Sole exceptions granted by `docs/methodology.md`:
- **Plan approval (Gate 2)** authorizes unattended Step 3 slice commits (`impl: ...`) for all green, in-scope slices matching `plan.md`.
- **Batch finding disposition (Gate 4.1)** authorizes sequential atomic fix commits (`review: ...`) for approved remedies after gates and focused re-review.

Neither explicit commit approval nor bounded authorization permits `git push`, remote changes, or merging (`opencode.json` enforces `git push*` and `git remote *` denial).

## Format

```text
<phase>: <imperative summary, <=72 chars>

<why, only if the summary doesn't make it obvious — one paragraph>
```

| Phase prefix | Step | Used for |
|---|---|---|
| `spec:` | 1 | `spec.md` baseline commit |
| `plan:` | 2 | `plan.md` commit |
| `impl:` | 3 | Green delivery slice (+ reconciled `spec.md`/`plan.md`) |
| `review:` | 4 | Atomic approved code-review fix (+ `code-review.md` update) |
| `docs:` | 5 | Promoted/imported `docs/` and external `wiki/` updates |
| `process:` | 6 | `.opencode/`, `docs/methodology.md`, `AGENTS.md`, `specs/README.md` improvements |

Ad-hoc chores outside the 6-step cycle use standard conventional prefixes (`fix:`, `chore:`, `docs:`).

## Examples

```text
impl: tear down local RxDB on membership revocation (GROCERUN-65B)
```

```text
review: enforce store access check before item upsert (H-1)

Prevents cross-household item creation when client-supplied storeId differs from the target list's household.
```
