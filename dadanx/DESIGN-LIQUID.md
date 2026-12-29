# Liquid Glass: second glass layout

Date: 2026-12-28. The user on Dadanx Glass: "still looking too similar with the installed herdr glass layout, and the glassmorphism is a bit weak". This is a new layout, `layouts/liquid-glass.json`, title "Liquid Glass". `dadanx-glass` and `herdr-glass` stay unchanged so the user can compare.

## Why the last one failed

- **No frost.** The wallpaper was already soft, so nothing looked blurred *by* the panel. Glass only shows when the same picture is sharp beside it and frosted through it.
- **Grey boxes.** Dark tint over dark wallpaper hides the color.
- **No edge.** A uniform 1px line at 14% white doesn't read as a rim catching light.
- **Same skeleton as herdr-glass.** One bar and three dark rounded rectangles.

## Test for success

Someone sees herdr-glass and this side by side for one second and says they are different products, and calls this one glass without being told. In a shot, the wallpaper's shapes must visibly continue behind each glass panel, blurred, and be sharp in the gaps.

## New skeleton

```
┌─────────────┐  ( tab | tab | + )          ( ⌘ ▤ ⎇ ◨ ) ( _ □ × )
│ ◈ Dadanx  ◐ │ ┌──────────────────────────────┐ ┌──────┐ ┌──────┐
│ Ready       │ │                              │ │ 5h ◔ │ │ wk ◔ │
│             │ │                              │ └──────┘ └──────┘
│ Projects    │ │                              │ ┌───────────────┐
│ ACME      ● │ │   terminal                   │ │ Needs you     │
│  └ agent    │ │                              │ └───────────────┘
│ LAB         │ │                              │ ┌───────────────┐
│ DEPOT       │ │                              │ │ ACME          │
│             │ │                              │ │ milestone     │
│ ⚙ ◐ ＋      │ │                              │ │ Next …        │
└─────────────┘ └──────────────────────────────┘ └───────────────┘
```

- **No full-width bar.** Top controls are separate floating capsules with wallpaper between them. Empty space there drags the window.
- **Sidebar runs the full height**, from the top edge. Dadanx is its hero at the top: larger, with status in words and the switch. Projects below, then the footer.
- **Summary is not a panel.** It is a column of separate glass widgets straight on the wallpaper, like Control Center: two limit rings with percent and reset time, Needs you (only when needed), one widget per project, a small cost widget. The column scrolls.
- Gaps about 14 to 16, so wallpaper shows between everything. Radii: sidebar and terminal about 26, widgets about 22, capsules full. Inner radii are concentric.
- All functions of Dadanx Glass stay, including rail, panel, keys and Dadanx off.

## Material: all four ingredients, on every glass surface

1. **Frost.** Each glass surface draws the frosted wallpaper itself, clipped to its shape and offset so it lines up with the sharp wallpaper at any window size, sidebar width or scroll position. Frosted copy: heavy blur, saturation about 160%, slightly brighter. Fine grain against bands.
2. **Translucency.** A light, white tint, about 10 to 18%, not a dark one. Color from the wallpaper must come through clearly. Where small text needs it, add a soft dark scrim inside the frosted picture, not a dark panel.
3. **Edge.** A specular rim: bright at top left, fading to nearly nothing, returning faintly at bottom right (gradient stroke). A soft inner highlight along the top and a faint shade along the bottom.
4. **Depth.** Wide, soft, low shadow; larger for the sidebar than for capsules.
5. **Lens edge**, if it is cheap and looks right: a band of about 10 px inside the rim shows the wallpaper magnified or shifted, as thick glass bends light. Leave it out if it looks like a mistake.

- **Terminal:** tinted dark glass. Frosted wallpaper under a dark tint of about 75 to 82%, so a hint of color shows while text stays calm. Same rim, dimmer.
- **Controls on glass** (selected row, active tab, buttons) are brighter fills or capsules, never a second frosted panel.
- **Wallpaper:** new and original, sharp, vivid and with structure, such as large folded ribbons of colored light with highlights and dark depth. Not a soft gradient. Dark enough at the edges for white text. Generate locally at 2560x1440 or larger. A frosted copy is made automatically for any picture the user picks in Appearance (cache it; fall back to a plain tint while it is being made). The user last picked Violet.

## Type and motion

Geist. Project names 14 semibold, milestones 12.5, details 11.5. Numbers in rings larger. White text of differing opacity, heavier on glass. Contrast 4.5:1 for text, 3:1 for marks, measured on the brightest place behind each surface.

Hover brightens the glass and its rim; press dims it slightly; 180 to 240 ms, native transitions, no bounce, nothing looping but the working spinner.

## Cost

Images are drawn, not blurred live. Idle must add no redraws. Compare the app's CPU and memory with herdr-glass, idle and while a terminal prints.

## Done when

1. The success test holds in screenshots at full and half width.
2. Frost lines up with the wallpaper on every surface, including after resizing the sidebar and scrolling the widgets.
3. Every function of Dadanx Glass works or is reported. Checks pass, no app errors.
4. Contrast and cost are measured.
5. Other layouts are unchanged.

## As built (2026-12-28)

- **Frost:** `mods/herdr-glass-chrome/frost.ps1` (Windows PowerShell and .NET only) makes two blurred copies of the wallpaper in `backgrounds/frost/`: *thick* for the sidebar, terminal and side panel, *thin* for the rest. Made once per picture. A picture it can't read (WebP) leaves plain dark glass.
- **Drawing:** `liquid-glass.js`, the same file in six mods (a test checks that). Images are clipped square, so round corners are cut in rows. No lens band: it gave every card a second outline.
- **Terminal and side panel:** a pane's header, and a stack's header, are drawn first and aren't clipped, so they paint the glass behind what follows. Split panes: `herdr-glass-pane/place.js` follows the app's saved tab tree, read with `hc connect` (`doc.get herdr-app`, not a documented format). If that fails, split panes are plain dark.
- **Text:** the layout's `muted` and `dim` are fainter, because Herdr colors the terminal scrollbar with `muted`; text on frost uses `onGlass()`.
- **Appearance:** the glass level is `solid` (0 to 1) in the props of the layout's `top` block.
- **Cost:** shadows and gradient paths are the dear part, so one shadow per surface and none on the terminal.

### Glass opacity (2026-12-29)

- **Value:** Appearance has one slider, 0 (clear) to 100 (solid), for every surface. It is `opacity` in the props of the layout's `top` block. 30 is the look it shipped with and what a missing or odd value gives. The old `solid` (0 to 1) still counts: 0 is 30, 1 is 83.
- **Drawing:** `shade()` in `liquid-glass.js` turns it into the strength of the dark paint over the frost. Below 30 the milky white fades too, and the sharp wallpaper shows a little through the frost (up to 40% at 0). The terminal keeps at least 50% dark paint, the side panel 45%. The blurred pictures are never made again for it.
- **Live preview:** while it moves, `shared("liquid.preview")` holds `{ from, to }`, and counts only while the file still says `from`. So a save, a failed save or a closed window can't leave a wrong look. The file is written on release, or 0.4 s after the last arrow key.
- **Window, not dialog:** the sidebar's button opens Appearance as a Herdr window in this layout, because a dialog dims everything behind it.
- **Split panes:** the tab bar reads the tab trees (`herdr-glass-tabs/tree.js`), since a closing pane cancels its own tasks. `shared("liquid.trees")` keeps the last 12 tabs.
- **Left out:** a second slider for tint or color.
