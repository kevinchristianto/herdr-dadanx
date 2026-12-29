# Liquid Dock: a layout after Apple's Liquid Glass

Date: 2026-12-29. The user asked for "another layout/theme that truly inspired by Apple's Liquid Glass design", saw two mockups, and picked **A (Dock)**. New layout `layouts/liquid-dock.json`, title "Liquid Dock". `liquid-glass`, `dadanx-glass`, `herdr-glass` and all others stay exactly as they are.

Mockups and the test lens program: `~/.dadanx/dock-mockup/` (`dock-night.png`, `dock-day.png`, `lens.cs`, `mock.mjs`). **The mockup is what the user approved: match it.**

## Why

The old Liquid Glass only blurs. Apple's rules (HIG Materials, Adopting Liquid Glass, WWDC25 session 219):

- Glass **bends** light at its edge (lensing). That is its main sign.
- Glass is only for controls that float over content. Content (the terminal) is never glass.
- No glass on glass. What sits on glass is a fill or a hairline.
- The edge comes from light and refraction, with a slightly darkened band inside, not from an even outline.
- Small glass flips between light and dark text with what is behind it. Large glass doesn't flip.
- Bigger glass bends more and has a deeper shadow. Color is for the main action and for icons.

## Approaches

1. Baked lens pictures, one per surface, made by a small native program. **Picked:** true refraction and smooth round corners, cheap to draw.
2. Many thin shifted strips of wallpaper in the mod. Rough at corners, dear to draw.
3. Frost only, as now. Not what was asked.

## Layout

```
( ◈ Dadanx Ready ◐ ) ( tab | tab | + )              ( ▤ ⎇ ◨ ) ( _ □ × )
┌──────────────────────────────────────────────┐ ┌───────────────┐
│                                              │ │ Summary       │
│   terminal: calm, near-black, not glass      │ │ limits, cost  │
│                                              │ │ ───────────── │
│                                              │ │ ACME          │
└──────────────────────────────────────────────┘ └───────────────┘
              ( ◈ | M C R K B | + ⌕ ◐ ⚙ )
```

- No sidebar. Capsules at the top, Summary as **one** glass panel at the right with hairlines between projects, the Dock at the bottom centre. Empty wallpaper drags the window.
- Sizes from the mockup: capsules 44 high; terminal radius 22; Summary 348 wide, radius 30; Dock 84 high, radius 30, tiles 56, radius 17; edge 16.
- **Terminal:** about 95% dark, native background and radius, so split panes need no tab tree. Every split pane is its own dark card.

## Dock

- Dadanx first, then projects in the user's order, then new, search, Appearance, settings.
- **Tile:** colored squircle with the project's initial. The color comes from the project's name, so it stays the same. When two share an initial, both use two letters. A small dot below marks the project on screen.
- **Badge:** working, needs you ("!"), finished. By shape as well as color.
- **Hover:** the name appears above; the tile lifts about 4 px. **Click:** goes to the project and opens a list above its tile with its agents and helpers (status, time), as the Projects list has now, with new agent and tab. Clicking an agent goes to it. **Right-click:** the present project menu. **Drag:** reorders.
- Whatever the Projects list can do now stays reachable: machines, branch and changes, pinned agents, "started by Dadanx" marks, updates.
- **Many projects or a narrow window:** tiles shrink to about 40, then the project part scrolls.
- Dadanx tile: goes to the chat, starts it if off, and shows its status. The switch stays in the capsule at the top.
- Accessible: tooltips and labels, visible keyboard focus where Herdr allows it.

## Lens

- A small program (C#, compiled like `dadanx.exe`, source beside it) takes the wallpaper, the window size and a list of surfaces, and writes one transparent PNG each, shadow included. Start from `lens.cs`: rounded profile, refractive index 1.5, slight color split, light from the top left with a weaker return at the bottom right, darkened inner band.
- Names are a hash of all inputs, so the same surface is never made twice. Written to a temporary name, then renamed. The cache has a limit and only ever deletes its own files.
- One place collects the surfaces, waits until sizes settle, and makes what is missing in one run. Until a picture is ready, or if it fails, the surface shows the present frosted drawing, or plain dark. Text must be readable in every state.
- Works at any window size, `zoom` and display scale: made at real pixels, never stretched.
- **Glass opacity** (0 to 100, 30 is the default) works here too and shows live while dragged.
- **Light or dark text** on each small capsule and the Dock follows the brightness the program reports. Summary does not flip; it is darkened as needed.
- Popups and the Appearance window sit over other things, so they are nearly solid dark panels, not glass.

## Motion

180 to 240 ms or a spring without bounce. Hover brightens or lifts, press dims. A new lens fades in over the frost. Nothing loops but the working spinner.

## Done when

1. In Herdr, a baked transparent PNG draws correctly and lines up with the wallpaper to the pixel. **Checked first; if it fails, stop and report.**
2. A screenshot at 1920x1032 next to the mockup shows the same layout and glass, on Silk Dunes Night and on Silk Dunes. Also checked at half width.
3. Every function of the old sidebar is reachable. Dadanx on/off, Summary, files, changes, splits and all present shortcuts work.
4. Text contrast is at least 4.5:1 (marks 3:1) at the default on both wallpapers, measured at the brightest place behind the text.
5. Idle CPU is no higher than in Liquid Glass; no lens program runs while nothing changes; time from resize to lens is measured.
6. Tests and `herdr-app check` pass, no app errors, and older layouts render the same as before.

## As built (first version, see also "As built (Mac look and widgets)")

- Layout `layouts/liquid-dock.json` (preview `.svg`). Keys: Ctrl-Shift-D opens Dadanx, Ctrl-Shift-U shows or hides Summary, Ctrl-Shift-B the Dock.
- `mods/liquid-dock` is the glass: `glass.js` (collects, runs the lens once, draws, picks light or dark text), `lens.cs` and `lens.exe`. It is the header of the stack that holds the window, because Herdr draws a header first and doesn't cut its shadows.
- Each part tells it where its surface is through `lens.js`, copied into `dadanx`, `dadanx-summary`, `herdr-glass-spaces` and `herdr-glass-tabs`. Change all four copies together; a test compares them. Each of those mods draws its part in its own `dock.js`, behind the prop `dock: true`.
- The lens writes two pictures a surface, glass and lit edge. The dark paint goes between them, so Glass opacity needs no new pictures. Cache: `backgrounds/lens`, the newest 200.
- Changed from the plan: tile colors are a little darker, so white letters keep 3:1. Under 760 px of width the Commands button and the limit meters are hidden.
- A tile's list is as high as its rows and stands on the Dock. At its highest (560 px, or the window less 140) the rows scroll and the two actions stay. Its folds are in shared `dock.closed`, for the Dock layout only.
- The popups are short-lived copies: they show the Dock copy's git and machine data (`keeper` in `herdr-glass-spaces/main.js`) and start none themselves. "Connect" runs in the Dock copy, because between `hc machine rm` and `add` the machine is on no list.
- Projects with the same name show their folder in the hover name, and the branch where the folder is the same too.
- The lens tries a failed size once more after a minute. It asks for the screen's scale each time the window gets the focus (`lens.exe display`, about 0.2 s).
- Dadanx's "Starting" and "Stopping" are in shared `dadanx.busy`, so every copy shows them; it counts for 90 s at most.
- Learned: overlay `at` is in window pixels, so multiply by `zoom()`. A tile that opens an overlay may never report that the pointer left it.
- Backup of what was there before: `~/.dadanx/backup/5/`. Before the review fixes: `~/.dadanx/backup/6/`.

## Refined design (2026-12-29)

The user liked Liquid Dock but said it "still looks like a Liquid Glass ripoff. Refine the design and make it look better". They approved the mockup `dock-mockup/refined/refined.png` (close-up beside it; sizes, colors and lens values in `mock2.mjs` and `lens2.cs`) and asked for "a bit more flexibility to the layout settings". This changes `liquid-dock` in place. **Where this section and the ones above differ, this one counts.**

**Idea:** clear glass with Herdr's own character. Nothing that copies a Mac: no candy app icons, no green switch, no floating pills.

- **Two pieces of glass:** Summary and the Dock. One radius (20) for the outer pieces, 12 inside the Dock. Edge and gaps 12.
- **Glass:** a hairline that is lit only near the top left and barely returns at the bottom right; no dark groove; almost no color split; the edge is seen through a soft blur. Behind text, bright and dark are evened out and there is a fine grain, so no smears and no bands.
- **Terminal card:** its first row (52) holds the tabs, then the folder. Same dark surface, no glass. Split panes share the one card, divided by a thin line; each keeps its name and actions in a slim header of its own only when there is more than one.
- **Summary:** runs the full height. First row: tools at the left, window buttons at the right. Then two limits (large number, thin bar, time left), one row of costs, then projects: name, state and age on one line, milestone in at most two lines, next step after a small arrow. Space separates them, not lines. "Needs you" stays, above the projects. When Summary is hidden, tools and window buttons move to the right end of the tab row.
- **Dock (60 high, tiles 40):** Dadanx with its status in words and its switch (small, white when on); then projects; then new, search, Appearance, settings. The open project widens to show its name and its agents in words. The others are quiet tiles: letter and ground in the project's hue. Badges as in the mockup. Hover, click, list, menu and drag stay as they are.
- **Type:** Geist, figures of equal width. Weights 400, 500 and 600. Icons of one set, 1.5 px lines.
- **Dadanx mark:** the present one, dark on a white tile (the mockup's mark is only a stand-in).
- **Wallpaper:** a new file `backgrounds/Silk Dunes Night Soft.jpg` (3840x2160) from `silk-soft.py`. The old ones stay. Liquid Dock takes it only if it still shows Silk Dunes Night.

### Layout settings

In Appearance, under "Layout", each applied and saved at once, all in the layout file like Glass opacity:

| Setting | Choices (default first) |
|---|---|
| Dock position | Bottom, Top, Left |
| Dock size | Medium, Small, Large (tiles 40, 32, 48) |
| Project names in Dock | Open project, All, None |
| Summary side | Right, Left |
| Show in Summary | Limits, Costs, Next steps: each on or off |
| Spacing | slider 0 to 24, default 12 |
| Corners | slider 0 to 28, default 20 |
| Terminal background | slider 60 to 100%, default 97 |

- **Reset layout** puts all of these back (not the wallpaper or Glass opacity).
- Dock at the left: a column, tiles only, with names on hover; its lists open to the right. If Summary is at the left too, the Dock is outermost.
- When names don't fit, they give way first, then tiles shrink, then scroll.
- A missing or odd value counts as the default. Every combination must work; text contrast holds in all of them.
- Not added: presets, free placement, hiding the Dock by itself, colors.

### Done when

1. Screenshots at 1920x1032 match the mockup on the soft wallpaper; also Silk Dunes, Liquid Ribbons and half width.
2. Every setting works, survives a restart and a layout switch, and Reset works. All 3 Dock positions with both Summary sides are checked, plus the ends of each slider.
3. All functions, contrast, idle cost and older layouts as in the first list above.

## Mac look (2026-12-29): the target

After seeing the refined mockup the user said: "I want this herdr layout looks exactly like a MacOS application that implement Liquid Glass design, including the window management button (minimize, restore/maximize, and close) to use the MacOS style". So "ripoff" meant *not real enough*. **This section replaces the look in "Refined design"; its settings table is replaced by the one below.** Target pictures: `dock-mockup/mac/mac-dock.png` and `mac-sidebar.png` (sizes and colors in `mock3.mjs`, lens values in `lens3.cs`). They follow real macOS 27 screenshots in dark mode. When in doubt, do what macOS 27 does.

- **The window:** one Mac window with an edge-to-edge toolbar, tab bar, terminal and inspector (Summary). With the Dock it floats on the wallpaper (margin 10, radius 16, thin light rim, soft shadow). With the sidebar it fills everything, no wallpaper around it.
- **Window buttons:** top left, in this order: close `#ff5f57`, minimize `#febc2e`, zoom `#28c840`. 14 across, 23 from centre to centre. The signs (x, minus, two triangles; for restore, pointing inward) show on all three when the pointer is on any of them. Grey when the window is not active, colored again under the pointer. Darker while pressed. Green maximizes and restores. Double-click on empty toolbar does the same if Herdr allows it. No Windows buttons at the right.
- **Toolbar (52):** project icon, bold title, small line below with project and folder; at the right, capsules 36 high: new, tools (commands, files, changes), search (opens the present command search), and the Summary button, filled when on. This glass sits on dark, so it is a soft fill with a thin light rim, drawn natively; no lens pictures. Empty toolbar drags the window.
- **Tab bar (30):** a capsule track with tabs of equal width, close at the left on the active one and on hover, status mark beside the name. It hides when there is one tab. Many tabs scroll.
- **Terminal:** dark gray `#1c1c1e` over the strongly blurred wallpaper.
- **Summary (300):** Mac inspector. Title, then groups like System Settings (radius 12, lines between rows): needs you (only when needed), limits, cost, projects. Blue bars.
- **Sidebar (256):** window buttons and the hide button in its top row; Dadanx with its switch; Projects with colored icons, their agents and helpers below; Appearance and Settings at the bottom. The open agent's row is blue. Long names end in "…" and never wrap.
- **Dock (78, icons 58):** nearly clear lens glass as in the mockup, with equal padding left and right. App-style icons in Apple's system colors, dot below projects that have live agents, red badge with a number when someone is waiting, a small spinner when working. Name above on hover, in a small dark bubble.
- **Lists and menus:** like Mac menus: dark, blurred-looking, radius 12, blue row under the pointer.
- **Appearance:** like System Settings: grouped rows, Mac switches, sliders with a white knob and blue track, small pop-up or segmented choices.
- **Colors:** blue `#0a84ff`, green `#30d158`, orange `#ff9f0a`, red `#ff453a`. Small gray text at least 4.5:1.
- **Type:** Inter, shipped in the mod's `fonts/` folder with its license (SIL OFL). Apple's San Francisco may not be used on Windows. 13 for text, 11 to 12 for details, 14 bold for the title.
- **No Apple pictures or logos.** Everything is drawn by us.

### Layout settings (replaces the earlier table)

| Setting | Choices (default first) |
|---|---|
| Show projects in | Dock, Sidebar |
| Dock position | Bottom, Top, Left (only with the Dock) |
| Dock size | Medium, Small, Large (icons 58, 44, 72) |
| Project names in Dock | On hover, Always |
| Summary side | Right, Left |
| Show in Summary | Limits, Costs, Next steps: each on or off |
| Space around window | slider 0 to 24, default 10 (only with the Dock) |
| Corners | slider 0 to 26, default 16 (only with the Dock) |
| Terminal background | slider 60 to 100%, default 94 |

Reset layout, saving and validation as written above. Settings that don't apply are dimmed. Window buttons stay at the top left of the window in every combination.

### Done when

1. Side by side with the two target pictures at 1920x1032 there is no visible difference in structure, sizes or colors; long real names and texts don't break it.
2. Window buttons work: close, minimize, maximize, restore; hover signs, pressed and inactive looks.
3. Each setting works, survives restart and layout switch; Dock and sidebar with both Summary sides, all Dock positions, the ends of each slider, half width and 600 px height.
4. All functions, contrast, idle cost and older layouts as in the first list.

### Summary as widgets (2026-12-29, replaces the inspector)

The user: "make the right sidebar (the summary) to look like a widget, so separate it from the terminal window". Target pictures now: `dock-mockup/mac/widgets-dock.png` and `widgets-sidebar.png` (`mock4.mjs`). They replace `mac-dock.png` and `mac-sidebar.png`.

- **Place:** a column of macOS desktop widgets on the wallpaper beside the window, 340 wide, 14 from it, 12 between widgets, radius 20. The window floats in sidebar mode too (same margin and corners as with the Dock). The Dock is centred under the window.
- **Widgets:** two squares side by side for the limits (ring: green, orange from 66%, red from 86%; reset time below); cost; needs you (only when needed, above Projects); Projects with icon, name, state, age, milestone and next step on one line each. A click on a project unfolds the details Summary shows now.
- **Height:** each widget is as high as its content, no empty room below. When the column is too high, only it scrolls, and nothing is cut at a widget's edge.
- **Glass:** lens glass, as the Dock but frostier: blur strong enough (about 40) that no wallpaper edge runs behind text. Text contrast as before.
- **Settings:** "Summary side" and "Show in Summary" stay: Limits and Costs hide their widgets, Next steps hides that line. "Space around window" and "Corners" now apply in both modes.
- The toolbar's button shows and hides the column; the window takes the room.
- Narrow window: widgets keep at least 280; below about 900 px of window width the column hides itself until there is room or the button is pressed.

### As built (Mac look and widgets)

Where this differs from the first "As built", this one counts.

- **Install:** `~/.dadanx/dock-install.mjs <staging>/herdr-app`, undo with `--undo`. It backs up to `~/.dadanx/backup/7/`, keeps the user's font, wallpaper (Silk Dunes Night becomes Soft), opacity, settings, hidden blocks and panel, and may be run again. A file is saved before its first change and that first original is never replaced. A file edited by hand after an install gets a copy in `edited <time>`. Undo moves the backup to `undone <time>`, so the next install starts a new one. It waits up to 15 s while the open window holds `lens.exe` or a wallpaper. In `keys.json` it only turns Ctrl-Shift-B from `layout.toggle:dock` into `layout.toggle:projects`.
- **Colors:** white letters have 3:1 in the middle of every icon. Selected rows are `#0058d0` (`PICKED`), other blue is `#0a84ff`. Both only in `mac.js` and the layout's colors.
- **Blocks:** `desk` holds `stage` (the `window` and the Dock or sidebar, `projects`) and `summary`. `arrange()` in `settings.js` moves them in Herdr's own layout tree, so terminals keep running. A change of `layout` typed into the file by hand doesn't move them; Appearance and the installer do.
- **Settings:** the prop `layout` of block `top`, next to `opacity`. Choices, defaults and checks are only in `settings.js`. Sliders show through shared `dock.preview` and write once on release; the terminal's text settles then too.
- **Copied files, checked by a test:** `settings.js`, `mac.js` (colors, icons, switches, window buttons), `lens.js`, `liquid-glass.js`.
- **Who draws what:** `herdr-glass-tabs/dock.js` toolbar and tab bar, `herdr-glass-spaces/dock.js` Dock and sidebar (its Projects list is `projects.js`), `dadanx-summary/dock.js` widgets, `herdr-glass-bg/dock.js` Appearance, `liquid-dock/menu.js` menus, `liquid-dock/glass.js` window ground and lens glass.
- **Lens glass** is only behind the Dock and the widgets. While the column scrolls the frosted drawing stands in; the exact one is back 250 ms after.
- **Differs from macOS because of Herdr:** the new-agent window, project picker and command search are Herdr's own in these colors; its frame stays around the terminal's right-click menu; no live blur behind menus.
- **Hidden Dock:** Ctrl-Shift-B hides and shows it. Choosing "Show projects in" or Reset Layout always shows it (Herdr keeps `hidden` in `layouts/.state`, so the file alone can't).
- **Lens limits:** a surface may be taller than the window or start outside it. One the lens can't take (over 16384 px a side or 40 million pixels) stays frosted alone.
- **Appearance by keyboard:** Tab and Shift-Tab, arrows on sliders, Space or Enter, Escape. Tab is bound with `cx.bind_keys` in the context `DockAppearance`, because Herdr takes the plain key.
- **Learned:** when the wheel moves the column, only `setShared` may ask for a redraw: with `cx.notify()` too, text is drawn a frame before its glass. `layout.hide` outlives changes of the file. `herdr-app status` doesn't list a view that failed to draw; look for its red banner in a picture. Herdr stops a drawing that takes too long, so project letters are cached. An element may have one parent only.

### Fixes and full screen (2026-12-29)

- **Theme color `background` must stay solid** (`#1c1c1e`): Herdr paints its select lists (Settings, both font lists) with it. The glass doesn't need it see-through: `terminal_opacity` is 0. Split-pane headers used it too, so in this layout they are clear on their own.
- **Settings icon:** a closed gear with 8 teeth and a hole. Loose rays read as "brightness".
- **Full screen:** F11 (`mod.open:fullscreen` in "global") works in every layout. The mod `fullscreen` opens as an overlay of 1 px, switches, and closes itself. Green button: full screen; Alt-click: maximize or restore. Escape does nothing.
- **No window dragging in full screen:** Herdr's drag and double-click there leave a window of the wrong size that still counts as full screen. So Dock, toolbar, sidebar and Summary stop the press (`still` in mac.js), and `desk` has no `window_drag`: the 10 px margins no longer move the window.
