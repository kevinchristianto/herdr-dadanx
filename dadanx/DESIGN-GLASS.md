# Dadanx Glass: layout design

Date: 2026-12-28. The user asked for a new layout with a better, modern glass look that follows Apple's glass principles, and allowed a full relayout to fit their needs: many projects at once, one orchestrator chat, and reminders of where each project stands.

`herdr-glass` stays as it is. This is a new layout file, `layouts/dadanx-glass.json`, title "Dadanx Glass".

## Structure

```
┌ bar ─────────────────────────────────────────────────────────┐
│ ◈ Dadanx ◐ │ [ tab ] [ tab ] +   5h 20% · wk 7%  ▤ ⎇ ◨ _ □ × │
└──────────────────────────────────────────────────────────────┘
┌ sidebar ────┐ ┌ main ────────────────────────┐ ┌ summary ────┐
│ Projects  + │ │ terminal                     │ │ Needs you   │
│ ACME      ● │ │                              │ │ Projects    │
│   └ agent   │ │                              │ │ Now         │
│ Settings …  │ │                 (panel)      │ │ Cost        │
└─────────────┘ └──────────────────────────────┘ └─────────────┘
```

- **Bar**, full width, on top: Dadanx button with status and switch, tabs of the shown space, new tab, limits (session and weekly, with resets in the tooltip and a color change from 70% and 90%), Files, Changes, Summary toggle, window buttons. Empty parts drag the window. On a narrow window tabs shrink and scroll first, then limit labels go; Dadanx and the window buttons always stay.
- **Sidebar**, one list: each space is a project row with its live agents and their helpers under it. It replaces the separate Spaces and Agents lists without losing what they do: select, drag to reorder, right-click menu, rename, worktree nesting, git tail when unusual, machine groups, pinning, fold, needs-you marks, agent order for `alt-up/down`, compact rail. Spaces without agents stay one line. A small mark shows agents Dadanx runs. Dadanx itself is not listed. Footer: Settings, Appearance, Add machine, as icons with labels or tooltips.
- **Main**: the shown tab. **Panel**: Files and Changes, as today.
- **Summary**, led by what the user forgets: 1. Needs you (only when something does: project, question, click to go there). 2. Projects: milestone, next step, age, git; expandable. 3. Now: counts in one line. 4. Cost, small. Limits show here only as reset times, since the bar has the bars.
- No status bar. What it held is in the bar or sidebar; the command palette gets an icon in the bar.

When Dadanx is off, the layout still works in full: Summary can be shown on its own, and the bar shows a quiet Dadanx button with the switch.

## Material

Herdr cannot blur what is behind a block inside its window, so the frost comes from an already soft wallpaper. Everything else is real: translucency, light and depth.

- **Glass is for the controls layer only:** bar, sidebar, panel, summary. The terminal is content: darker, calmer, at least 80% opaque, so text and program colors stay readable.
- **Never glass on glass.** No translucent cards inside Summary or the sidebar. Group with spacing, headings and hairlines. Only the selected or hovered row gets a fill.
- **Light comes from above:** a brighter top edge fading down (gradient fill and hairline border), and a soft shadow under each panel. Larger panels read thicker: a slightly deeper shadow and fill.
- **Concentric corners:** outer panels about 18, and inner elements the panel radius minus their inset. One spacing scale: 4, 8, 12, 16. One gap between panels, equal to the window margin.
- **One accent.** Status colors only for status. No decorative color, glow or badge.
- **Wallpaper:** one new original, softly blurred dark image with enough variation for glass to show, dithered so it has no bands, generated locally. The user's own pictures stay selectable in Appearance.

## Type, motion, access

- UI font Geist. Few sizes: 11 for details, 12 to 13 for text, 15 for headings. Hierarchy from weight and color first. Muted text must still read clearly.
- Contrast at least 4.5:1 for text and 3:1 for icons and status marks, measured on the brightest part of the wallpaper, not guessed.
- Press and hover respond at once. Transitions about 150 to 250 ms, no bounce, only for state changes (switch knob, limits bar, expand). Native transitions only; nothing loops except the working spinner.
- Status is never color alone: shape or words too. Hit targets at least 26 px. Tooltips on every icon-only button. Labels and roles on switches.
- Plain words. No text cut off mid-word where a shorter wording fits.

## Reuse

Share code with the existing mods rather than copying it where Herdr allows that; the data still comes from `dadanx summary`. Node ids `sidebar`, `summary`, `panel`, `panel-body`, `main` keep their names, because the switch, keys, tabs and Appearance rely on them. Appearance (glass level, picture) must keep working for this layout, or its unsupported parts must be hidden here.

## Done when

1. `herdr-app check` passes for each mod and `herdr-app status` shows no errors, in the new layout and in `herdr-glass`.
2. Everything listed for the sidebar still works; anything dropped is reported.
3. Keys work in this layout as in `herdr-glass`: `ctrl-shift-d`, `ctrl-shift-u`, `ctrl-shift-b`.
4. Screenshots looked at and corrected at least twice: normal, Summary hidden, panel open with Summary, rail, split panes, Dadanx off, an agent needing the user, a narrower window.
5. Measured contrast meets the numbers above.
6. Switching to `herdr-glass` and back leaves both intact.
