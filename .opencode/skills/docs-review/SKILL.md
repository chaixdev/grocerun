---
name: docs-review
description: Independent, evidence-verified adversarial review of documentation diffs before committing to docs/, external wiki/, or coding-standards. Dispatches fresh-context docs-reviewer to verify factual accuracy, completeness, cross-links, glossary consistency, and boundary discipline.
---

# Docs Review

An independent adversarial review of proposed documentation changes. The session that drafted the docs never reviews them — the same blind-spot rule that governs `plan-review` and `impl-review`.

## The Non-Negotiable Rule

**The session that produced the documentation drafts never reviews them.** Dispatch a fresh-context, read-only reviewer:

- **`subagent` tool:** dispatch `docs-reviewer` (`.opencode/agents/docs-reviewer.md`) — or `oracle` fallback if custom reviewer agents are restricted by global plugin configuration.
- **No subagent available:** run an explicit fresh-eyes pass from zero, verifying every behavioral claim and `file:line` citation directly against source files.

## The Protocol

1. **Frame the question.** "Are these documentation changes accurate, complete, and consistent with the code and taxonomy?"
   - **Blocking:** factual errors (doc says X, code does Y at cited `file:line`); missing source citations for behavioral claims; broken Markdown links; glossary term drift; speculative/planned behaviour presented as implemented; internal engineering records placed in `wiki/`.
   - **Acceptable deferral:** formatting preferences, prose style, minor diagram aesthetics.
2. **Required reading = sources, not trust.** Changed docs, every cited source file, task artefacts (`spec.md`, `plan.md`, `code-review.md`), `docs/glossary.md`, and related `docs/`/`wiki/` pages.
3. **Candidate angles are candidates.** Mark first-pass hypotheses *verify, don't assume*.
4. **Fixed output contract:**
   1. **Verdict** (2–4 paragraphs): direct answer, blocking vs. deferral, gate outcome (`pass` / `pass with named amendments` / `fail`).
   2. **Findings**, severity-ranked `CRITICAL`/`HIGH`/`MEDIUM`/`LOW`, each with `file:line` evidence, consequence, and paste-ready amendment.
   3. **Verification notes**: claims classified `confirmed` / `corrected` / `unverifiable`.
   4. **Coverage matrix**: promotion candidates → addressed?
5. **No laundry lists.** Tie every finding to a concrete consequence in Grocerun.

## Verification Scope

- **Factual accuracy:** `file:line` citations match implemented code.
- **Completeness:** Confirmed promotion candidates from the task are covered.
- **Consistency:** Relative links resolve; terms match `docs/glossary.md`; no silent contradictions with ADRs/constraints/FRs.
- **Boundary discipline:** Engineering truth stays in `docs/`; external end-user/self-hosting guides stay in `wiki/`; coding standards stay in `.opencode/skills/coding-standards/`; `docs/external/` carries provenance headers and index rows; diagrams in `docs/` use PlantUML (`0` Mermaid in `docs/`).

## Dispatch Prompt Template

```text
You are doing a DEEP, READ-ONLY review of documentation changes in Grocerun.
Do not write or modify any files — return your entire review as your final message.

## What you're reviewing
Documentation diffs produced by docs-promote for task {{SLUG}}. Verify accuracy, completeness, link integrity, and boundary discipline before the docs: commit.

## Required reading (verify claims against sources — don't trust the doc)
{{CHANGED_DOC_FILES}}
{{SOURCE_FILES}}
- specs/{{SLUG}}/spec.md, plan.md, code-review.md
- docs/README.md, docs/glossary.md
- {{EXISTING_RELATED_DOCS}}

## Probe AT MINIMUM
{{CANDIDATE_ANGLES}}

## Output format
1. Verdict (2–4 paragraphs) — blocking vs acceptable deferral, gate outcome.
2. Findings severity-ranked CRITICAL/HIGH/MEDIUM/LOW — file:line evidence, why it matters, paste-ready amendment.
3. Verification notes — claims confirmed / corrected / unverifiable.
4. Coverage matrix — promotion candidates → addressed?
```

## Reconciliation

- Spot-check the 2–3 most load-bearing claims surfaced.
- After folding in fixes, re-read amended docs and re-state the gate verdict before proposing the `docs:` commit.
