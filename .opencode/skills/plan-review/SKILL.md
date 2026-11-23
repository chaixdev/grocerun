---
name: plan-review
description: Independent, evidence-verified adversarial review of a finished artefact (spec.md, plan.md, ADR, technical design), invocable at any step or gate. Complements grilling and impl-review — reviews documents after they are written.
---

# Plan Review

A review protocol, not a personality. An artefact that survived interactive grilling can still hide blocking gaps: the session that produced it shares its author's blind spots and carries sunk-cost bias. Fresh-context independence plus evidence discipline catches what grilling misses.

Not for code — Step 4's `impl-review` owns that. Not a substitute for `grilling` — grilling sharpens interactively; this reviews the finished thing.

## The Non-Negotiable Rule

**The session that produced the artefact never reviews it.** Dispatch a fresh-context, read-only reviewer:

- **`subagent` tool:** dispatch `plan-reviewer` (`.opencode/agents/plan-reviewer.md`) — or `oracle` if custom reviewer subagents are restricted by global plugin configuration.
- **No subagent available, or reviewing an artefact this session didn't produce:** run the protocol in-session with an explicit fresh-eyes pass — re-read the artefact from zero, and enumerate everything an implementer would have to invent that the artefact doesn't pin.

## The Protocol

1. **Frame the question against the gate.** Map the ask to the gate's definition (e.g., Viability gate: *implementable and aligned with architecture*). Define **blocking** (an implementer must invent semantics an `AC-*` depends on; untestable claim; misread evidence) vs. **acceptable deferral** (below the artefact's stated boundary — quote that boundary in the dispatch).
2. **Required reading = sources, not trust.** List every doc and file the artefact claims to follow. The reviewer verifies the artefact against those sources; a misread citation is itself a finding.
3. **Candidate angles are candidates.** Pass first-pass hypotheses marked *verify, don't assume*. The reviewer confirms or kills each and adds what was missed.
4. **Fixed output contract:**
   1. **Verdict** (2–4 paragraphs): direct answer, blocking separated from acceptable deferral; gate outcome (`pass` / `pass with named amendments` / `fail`).
   2. **Findings**, severity-ranked `CRITICAL`/`HIGH`/`MEDIUM`/`LOW`, each with `file:line` evidence, concrete downstream consequence, and a paste-ready amendment.
   3. **Verification notes**: artefact claims classified `confirmed` / `corrected` / `unverifiable`.
   4. **Coverage matrix**: acceptance criteria (or requirements) → delivered? testable/derivable?
5. **No laundry lists.** Every finding ties to a concrete consequence in THIS repo. Adversarial but fair: credit what the artefact resolves well.

## Dispatch Prompt Template

```text
You are doing a DEEP, READ-ONLY review of {{ARTEFACT_PATH}} in Grocerun.
Do not write or modify any files — return your entire review as your final message.

## What you're reviewing
{{WHAT_IT_IS}}

## The central question
{{QUESTION}} — evaluate against {{GATE_DEFINITION}}. Concretely: {{OPERATIONALIZED_QUESTION}}.
Distinguish carefully between:
- (a) genuinely blocking gaps — an implementer must invent semantics that downstream work depends on, or a required criterion is not testable/derivable, and
- (b) acceptable deferral per the artefact's own boundary: {{BOUNDARY_QUOTE}}.

## Required reading (verify claims against sources — don't trust the artefact)
{{SOURCES}}

## Probe AT MINIMUM (verify each independently; add anything else you find)
{{CANDIDATE_ANGLES}}

## Output format
1. Verdict (2–4 paragraphs) — direct answer, (a) separated from (b), gate outcome.
2. Findings severity-ranked CRITICAL/HIGH/MEDIUM/LOW — file:line evidence, why it matters, paste-ready amendment.
3. Verification notes — claims confirmed / corrected / unverifiable.
4. Coverage matrix — {{CRITERIA}} → delivered? testable/derivable?
```

## Reconciliation (Orchestrator's Job)

- **Spot-check before presenting.** Verify the 2–3 most load-bearing new claims surfaced.
- **After amending:** re-read the amended artefact against the findings list and re-state the gate outcome.
- **Then** propose the commit per `commit-style`.
