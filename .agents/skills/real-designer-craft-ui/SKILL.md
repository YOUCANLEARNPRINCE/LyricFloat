---
name: real-designer-craft-ui
description: >-
  Enforces authentic human graphic-designer and product-designer UI/UX craft across
  the LyricFloat desktop widget, Settings Studio, Welcome Wizard, Extension Popup,
  Website, and visual previews. Use for any UI, CSS, HTML, layout, or preview task.
---

# Real Designer Craft (Zero AI-Template UI/UX)

Design every interface, preview, and webpage with the restraint, optical precision, and structural discipline of a senior product designer (Apple, Linear, Raycast, Swiss editorial systems) — never an AI SaaS template.

## Visual & Layout Discipline

1. **Zero AI-UI Clichés:**
   - Never use neon purple/cyan aurora blobs, rainbow gradient headlines, emoji-as-UI-icons (`✦`, `🚀`, `🔥`, `🔊`), or pulsing "AI status" pills.
   - Use crisp monoline inline SVGs (`1.5px`–`1.8px` stroke), restrained obsidian/alabaster surfaces, `1px` uniform hairline borders, and intentional typography (`Inter` / `SF Pro Display` / `Segoe UI Variable` + `JetBrains Mono` for timestamps/specs).
2. **Mathematical High-DPI Layout Contract (100%–175% DPI):**
   - Calculate exact pixel budgets for every fixed-size container (e.g., `452px` expanded card, `44px` collapsed pill, `660px` wizard) before writing CSS.
   - Enforce strict flex containment (`min-width: 0`, `max-width: 100%`, `flex-shrink: 0` on controls) and clean overflow handling (`overflow-y: auto` on scrollable modals, right-edge `mask-image` fade on flex lyric rows).
   - Mutually exclusive views (`#compact-view` vs `#expanded-view`) MUST use `display: none` / `hidden` when inactive so ghost bleed-through is impossible.
3. **Realistic Visual Previews & References:**
   - Every visual preview artifact must render realistic edge cases: long 70+ character song titles, multi-word chorus lines, paused/offline states, and exact target pixel dimensions — never idealized 2-word placeholder text.
4. **Purposeful Motion Only:**
   - Animate only compositor-friendly properties (`transform`, `opacity`), debounce `ResizeObserver` geometry work, cache generated canvas/SVG maps, and honor `@media (prefers-reduced-motion: reduce)`.
