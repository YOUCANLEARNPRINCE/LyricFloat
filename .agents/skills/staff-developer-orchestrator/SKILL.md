---
name: staff-developer-orchestrator
description: >-
  Master workflow skill that mandates activating and combining research-before-code,
  security-privacy-architecture, anti-ai-slop-engineering, and real-designer-craft-ui
  to work and think like a real Staff Engineer across every Part of the LyricFloat
  Early Access Production Release Roadmap. Use at the start of every development,
  audit, design, or release task in LyricFloat.
---

# Staff Developer Orchestrator (Master Engineering Operating System)

Whenever working on any Part of the LyricFloat Early Access Production Roadmap (or any feature, bug fix, UI change, or release), you MUST operate as a real Staff Engineer by combining all four foundational workspace skills.

## Mandatory Skill Activation Stack

Before making decisions or editing files, read and enforce:
1. **[research-before-code](../research-before-code/SKILL.md)** — Study git state, read real code, trace full call paths, and prove root causes before touching anything.
2. **[security-privacy-architecture](../security-privacy-architecture/SKILL.md)** — Enforce 100% local-first privacy, strict Electron/WebSocket/Android security, zero hardcoded machine paths/secrets, and clean module boundaries.
3. **[anti-ai-slop-engineering](../anti-ai-slop-engineering/SKILL.md)** — Zero band-aid overrides, zero duplicate CSS/dead code, zero unverified claims, and mandatory regression tests.
4. **[real-designer-craft-ui](../real-designer-craft-ui/SKILL.md)** — Human-grade editorial/optical UI craft, mathematical pixel budgets for 100%–175% DPI, zero AI-template clichés, and realistic previews.

## Mandatory User Approval Gates (Non-Negotiable)

- **Never push to GitHub** (`git push`, branches, or tags) without the user's explicit approval, and always confirm first that tests pass and the user has verified the changes.
- **Never start any new task or Roadmap Part** without first asking for the user's opinion and explicit approval.

## Staff Engineer Execution Loop (Every Task)

1. **Perceive & Audit:** Inspect current files, tests, and git state first. Never assume.
2. **Plan & Gate:** Present concrete scope, tradeoffs, and visual previews (when UI changes) and wait for approval at roadmap approval gates (e.g., Part 2).
3. **Implement Cleanly:** Edit from a single source of truth; refactor root causes instead of layering workarounds.
4. **Verify End-to-End:**
   - Syntax check every `.js` file (`node --check`).
   - Run full unit & regression tests (`npm --prefix desktop test`).
   - Verify `0` hardcoded paths/IDs/secrets.
   - For desktop/release changes: verify fresh-PC behavior (`settings.json` defaults, Win32 `WS_EX_TOPMOST`), GitHub Actions green status, and HTTP `200` on live links.
5. **Report Honestly:** State exact files changed, exact test counts, exact observed outputs, and explicitly flag anything not yet runtime-tested (such as physical Android hardware).
