# Package READMEs, Agent Skill & Skill Evaluation

> Linked from [AGENTS.md](../../AGENTS.md). Read before editing shared README blocks, `packages/skills/skill/`, or `eval/skill/`.

## Package READMEs

Each `packages/*/README.md` is a real, hand-written, committed file that is
published to npm **as-is**. What you read in the repo is what ships — there is
no generated README.

Regions wrapped in `<!-- polycss:shared:<name>:start -->` /
`<!-- polycss:shared:<name>:end -->` are the exception: they are owned by the
root `README.md` and mirrored into every package README that contains the
matching markers. Current blocks are `links`, `packages`, `showcase`, and
`license`.

- **Edit a shared block in the root `README.md`, never in a package README.**
  Then run `pnpm sync:readmes`.
- Everything outside the markers is package-specific. Write it in the root
  README's voice, but say what that package actually does — `core` documents
  core, `vue` shows Vue code.
- `.github/scripts/sync-package-readmes.mjs` runs as `prepack` in every
  publishable package, so a stale shared block cannot reach npm.
- CI runs `pnpm check:readmes`, which fails on drift instead of writing.
- A package opts in per block simply by containing the markers. `fonts` and
  `morph` carry none today and are left entirely alone.

## The agent skill

`packages/skills/skill/` is the **single source of truth** for what coding
agents are told about PolyCSS: `SKILL.md` is the entry point (conventions, the
silent-failure invariants, minimal scenes, and the docs index) and
`skill/docs/*.md` holds the per-topic reference. `@layoutit/polycss-skills`
publishes that tree with a zero-dependency `npx` installer.

- **Edit `packages/skills/skill/`, never the website copy.** Then run
  `pnpm sync:skill`. CI runs `pnpm check:skill`, which fails on drift.
- `.github/scripts/sync-skill-docs.mjs` mirrors the tree to
  `website/public/skill/` verbatim and to `website/public/skill.md` with doc
  links rewritten site-absolute (that file is served one level above the tree).
  It also deletes website copies of docs the skill has dropped.
- Adding or removing a doc means updating the index table in `SKILL.md`; the
  package's tests fail on an unindexed doc, a link to a file that does not
  ship, and a broken cross-doc relative link.
- The skill documents the *current* behaviour, including the renderer
  divergences recorded in [rendering-and-shadows.md](./rendering-and-shadows.md) (vanilla's missing ground-shadow fallback,
  the baked-light rebake asymmetry, `seamBleed`). When one of those is
  reconciled, the skill changes in the same PR.
- The package is plain ESM with no build step. Its `bin` runs under `npx` in
  someone else's project, so it must stay dependency-free.

### Measuring the skill

`eval/skill/` answers whether an agent holding only the skill actually writes
correct PolyCSS. It hands a real coding-agent CLI a throwaway workspace
containing the installed skill and one task, then grades **what the scene
paints in Chromium** — never the agent's prose.

- `pnpm eval:skill --agent oracle --track all` — reference solutions, must be
  100%. Anything less is a harness bug, not an agent result.
- `pnpm eval:selftest` — mutates each reference solution with one mistake the
  skill warns about and asserts the matching check catches it. A grader that
  cannot fail measures nothing.
- `pnpm eval:skill --agent claude,codex,grok --track all` — the real matrix.
  Costs real agent invocations; `--reuse` re-grades existing workspaces free.

Two design rules that are load-bearing:

- **Workspaces live outside the repository** (`$TMPDIR`). Inside it, an agent
  walks up out of its workspace and reads this monorepo — measured, on a
  no-skill track.
- **Three tracks, and only one is a control.** `polycss` is the intervention;
  `polycss-noskill` is the CONTROL (same library, task, contract and prompt,
  skill withheld), so `polycss` minus `polycss-noskill` is the skill's effect;
  `three` is an EXTERNAL BASELINE, not a control — it swaps the library, API and
  authoring contract at the same time as it removes the skill, so that delta
  conflates the skill with library familiarity. It earns its place by answering
  "is this task hard for this model at all?" and by calibrating the graders, and
  it has repeatedly proved a grader wrong rather than an agent.
- **Both PolyCSS tracks get byte-identical prompts.** Whether the agent
  discovers the project-local skill IS the intervention; telling it one exists
  is not. An earlier version cued the intervention only, and measured the files
  plus the cue.
- **Track is the outer loop and skill-less tracks run first**, so no control
  executes while an installed skill exists on disk. Track order is therefore
  fixed, which confounds wall-clock comparisons — treat timing as a fixed-order
  observation, never as an effect of the skill.
- Tracks are graded independently and never diffed against each other; no
  track's output is a reference image for another.

Grade on painted pixels, not DOM boxes: every leaf except `<b>` is
`backface-visibility: hidden`, so a reversed face keeps its bounding rect while
painting nothing. Prefer tolerance bands over exact values — models frame
scenes differently and that is not a defect.
