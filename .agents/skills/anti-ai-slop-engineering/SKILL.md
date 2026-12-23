---
name: anti-ai-slop-engineering
description: >-
  Eliminates AI slop, vibe-coding shortcuts, duplicate/conflicting CSS or logic,
  hollow marketing filler, and unverified patches. Use during all coding, refactoring,
  planning, documentation, and code review tasks in LyricFloat.
---

# Anti-AI-Slop Engineering Standard

Reject quick hacks, bloated boilerplate, and "looks okay on my machine" shortcuts. Write lean, maintainable, deterministic engineering work.

## What Is Strictly Forbidden

1. **No Vibe-Coding & Band-Aid Patches:**
   - Never stack `!important` overrides on top of duplicate CSS rules — find and **deduplicate** the conflicting selector into a single source of truth.
   - Never leave dead code, unused variables, stale comments, or redundant workflow files behind.
   - Never leave animation libraries (`Motion.animate`, inline `style.opacity`/`transform`) leaking inline styles onto inactive views.
2. **No Fake Verification or Optimistic Claims:**
   - Never claim a fix works without running `node --check`, `npm --prefix desktop test`, and (for UI/window changes) checking actual computed bounds/Win32 flags or live output.
   - Always distinguish clearly between *code-verified*, *test-verified*, and *device/runtime-verified*.
3. **No Generic AI Filler in Docs, Commits, or UI Copy:**
   - Avoid hollow buzzwords (*"revolutionary"*, *"crafted for perfection"*, *"seamless synergy"*, *"elevate your experience"*).
   - Use crisp, direct, factual engineering prose and exact technical terms.
4. **Single Source of Truth:**
   - Reconcile uncommitted working-tree changes and branch drift (`v2-beta` vs `main`) before cutting any build or release tag.
   - Every fixed bug gets a targeted regression test in `tests/` so it cannot silently return.
