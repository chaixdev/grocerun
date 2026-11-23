---
name: grilling
description: Shared adversarial-questioning primitive (Matt Pocock "grill me" style) — frontier-based interrogation used by other skills to resolve ambiguity before an artifact is written. Not invoked directly; loaded by a consuming skill (refine-spec, refine-plan).
---

# Grilling

A domain-agnostic technique for driving ambiguity to zero through adversarial questioning. This skill defines _how_ to grill; the skill that loads it defines _what_ to grill about (scope and acceptance criteria for a spec, solution approach for a plan) and supplies the categories or template that shape the frontier.

## The Frontier

The frontier is the current set of unresolved questions. It is not a fixed checklist walked in order — it's whatever is actually unknown right now, and it changes shape as answers come in. An answer can shrink the frontier (resolves a question), grow it (reveals a new one), or do both.

Each round:

1. Look at the frontier as it stands. Pick the highest-value unresolved questions — the ones most likely to invalidate what's already been assumed if answered differently.
2. Ask them in a small batch. Prefer the `question` tool for anything with a bounded set of answers (with custom input enabled); plain questions for open-ended ones. Don't ask everything at once — a wall of questions gets shallow answers.
3. Update the frontier from the response: remove what's resolved, add whatever the answer surfaced, and note any assumption explicitly accepted.

Keep the frontier visible to the user as you go (a running list), not just tracked internally — they should be able to see what's still open and why.

## Fact-Finding vs. Asking

Before asking the user something that's answerable by reading existing material (code, docs, prior artifacts, external docs), delegate that lookup to the appropriate subagent (`explorer` for local repo and `docs/` in Steps 2+; `librarian` for external library/framework docs). In Step 1 (`refine-spec`), `explorer` is forbidden (no code reads). Don't make the user do research a subagent can do faster, and don't guess instead of checking. Reserve direct questions for things only the user can actually answer: intent, priorities, product UX trade-offs, and decisions between genuinely different options.

## Decisions Stay With the User

When a question has more than one reasonable resolution, present the options and their trade-offs — don't pick one and move on. The one exception: the user can explicitly hand you the decision ("use your judgment," "you decide"). That's a valid resolution. When it happens, record the assumption you're making as a result, and move the item off the frontier as _resolved-by-delegation_, not silently dropped.

## Pushback Is Signal, Not Noise

If the user pushes back, disagrees, or corrects an assumption mid-grill, that's the technique working, not friction to smooth over. Don't soften the disagreement into vague agreement or retreat from a sharp follow-up because the user pushed once. If an answer is vague or non-committal, press again with a sharper, more specific version of the question — that's the adversarial part, and it's supposed to feel like resistance.

## Stopping Condition

Stop grilling only when:

- The frontier is empty, or every remaining item is explicitly deferred with a stated reason (not just unresolved).

Never stop grilling because the conversation "feels" sufficient. A frontier item left open without an explicit deferral reason means grilling isn't done.

Once the frontier is empty (or all remaining items carry explicit deferral reasons):
- **If the consuming skill produces a file (`spec.md`, `plan.md`, etc.):** do **not** add a separate chat-only "may I write the file?" stop. Write the draft artefact to disk immediately, run any requested pre-gate check, and present a compact recap alongside the written file and the gate/commit confirmation in a single handoff turn. Do not infer gate or commit approval from the absence of objection.
- **If no file is being written:** recap the resolved state and ask for an explicit go-ahead before proceeding.

## Consuming Skills Provide

A skill loading `grilling` must define:

- **Categories or a template** that shape the initial frontier.
- **Where fact-finding should look** for this domain (e.g. nowhere for a what/why-only spec; `docs/` and the codebase for a plan).
- **What's out of bounds** for this grill (e.g. a spec-focused grill rejects "how" leaking in).
