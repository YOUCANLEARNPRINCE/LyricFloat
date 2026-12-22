---
name: research-before-code
description: >-
  Enforces deep perception, codebase study, environment audit, and root-cause analysis
  before making any architectural decision or editing any file. Use before starting
  any new feature, bug fix, optimization, or roadmap part in LyricFloat.
---

# Research Before Code (Study & Audit First)

Never jump straight to editing files or proposing fixes from assumptions. Always perceive, inspect, and prove the current state first.

## Mandatory Pre-Decision Procedure

1. **Check Git & Environment Truth First:**
   - Run `git status --short` and `git log -n 5 --oneline` to verify branch alignment (`v2-beta` vs `main`) and detect uncommitted drift before touching code.
   - Verify toolchains and runtime state (Node version, Electron build, Gradle/ADB if touching `mobile/`).
2. **Read Real Files & Trace Call Paths:**
   - Inspect the exact files, selectors, IPC channels, and state transitions involved — never guess line behavior from memory.
   - Map all upstream callers and downstream consumers (Desktop Main ↔ Preload ↔ Renderer ↔ Extension ↔ Native Host ↔ Android).
3. **Prove Root Cause Before Patching:**
   - For bugs: reproduce or isolate the exact mechanism (e.g., Win32 `ExStyle`, inline CSS override, race condition, or network timeout) and cite the exact file/line causing it.
   - For new work: list every edge case (fresh-PC install with no `settings.json`, 100%–175% Windows DPI scaling, offline/429 API responses, sleep/wake, multi-monitor) before designing.
4. **Output a Concise Pre-Work Brief:**
   - State: *(a) Observed facts*, *(b) Root cause or constraint*, *(c) Exact files to touch*, and *(d) Verification plan*. Only then begin implementation (or pause for user approval if in a planning/preview phase).
