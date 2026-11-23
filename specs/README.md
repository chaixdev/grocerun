# specs/

Per-task SDDLC workspaces (`<YYYYMMDD>-<short-descriptive-slug>`) plus the in-repo backlog index [`BACKLOG.md`](./BACKLOG.md).

## Workspace Layout

```text
specs/<YYYYMMDD>-<slug>/
├── spec.md             # Step 1: living what/why specification
├── plan.md             # Step 2: exploration -> approach -> test design -> slices
└── code-review.md      # Step 4: findings -> batch disposition -> fix notes
```

The date prefix is the date the task started (so alphabetical sort keeps recent work at the bottom). There is no `archive/` folder; completed spec folders remain self-contained records, and durable knowledge promotes into [`docs/`](../docs/README.md) (and [`wiki/`](../wiki/README.md) for user/self-hosting updates) in Step 5.

## Workflow Skills

- Step 1: `.opencode/skills/refine-spec/`
- Step 2: `.opencode/skills/refine-plan/`
- Step 3: `.opencode/skills/implement/`
- Step 4: `.opencode/skills/impl-review/`
- Step 5: `.opencode/skills/docs-promote/`
