# Dadanx for Herdr

One chat that hands your work to a separate agent in each project, and a set of glass
layouts for the [Herdr](https://herdr.dev) app on Windows.

![Liquid Dock: a terminal window on a wallpaper, a Dock with projects and the Summary widgets](docs/screenshots/dock.png)

## What's inside

- **Dadanx, The Orchestrator.** You talk to one chat. It writes a clear brief and hands it
  to an agent in the right project, so contexts never mix. Short reports come back to the
  chat; the full detail stays in the project's own tab.
- **Summary.** Your limits, estimated costs, projects that need you, and each project's
  last milestone and next step.
- **Three layouts:** Liquid Dock, Liquid Glass and Dadanx Glass.
- **Full screen** with F11, in every layout.

## Screenshots

### Liquid Dock

Projects in a Dock or in a sidebar, with Summary as separate widgets.

| Sidebar | Bright wallpaper |
|---|---|
| ![Liquid Dock with the project sidebar](docs/screenshots/sidebar.png) | ![Liquid Dock on the Silk Dunes wallpaper](docs/screenshots/bright.png) |

| Summary widgets | Appearance |
|---|---|
| ![Limits, costs, a project that needs you, and one unfolded project](docs/screenshots/widgets.png) | ![Glass opacity, Dock, spacing, corner and Summary settings](docs/screenshots/appearance.png) |

### Dadanx

![The Dadanx chat hands a task to each of two projects and gets a report back](docs/screenshots/dadanx.png)

### Liquid Glass and Dadanx Glass

| Liquid Glass | Dadanx Glass |
|---|---|
| ![The Liquid Glass layout](docs/screenshots/liquid-glass.png) | ![The Dadanx Glass layout](docs/screenshots/dadanx-glass.png) |

All names, texts and numbers in the screenshots are made up.

## Requirements

- Windows 11 and the Herdr app (made and tested with 0.1.20), started at least once so that
  its folder `~/.config/herdr-app` exists
- [Node.js](https://nodejs.org) (tested with version 24)
- [Claude Code](https://claude.com/claude-code), signed in. Dadanx doesn't support other agents.
- Git Bash for the commands below
- Optional: the MesloLGM Nerd Font Mono font for the terminal
- Optional: [ccstatusline](https://github.com/sirmalloc/ccstatusline). Summary reads the
  5-hour and weekly limits from its cache; without it, they aren't shown.
- Optional: WSL, for projects that live there. Claude Code must be installed and signed in
  there too.

## Install

Look at the files before you install them: the mods run programs on your computer (Node,
Git, PowerShell and a small `lens.exe`, built from `lens.cs`, that draws the glass).

1. Get the files.

   ```bash
   git clone https://github.com/kevinchristianto/herdr-dadanx.git
   cd herdr-dadanx
   ```

2. Back up your Herdr folder if you have changed it. The next step replaces files with the
   same names, including the Herdr Glass mods if you already use them.

   ```bash
   cp -r ~/.config/herdr-app ~/herdr-app-backup
   ```

3. Copy the layouts and mods.

   ```bash
   cp -r herdr-app/{backgrounds,layouts,mods,themes} ~/.config/herdr-app/
   ```

4. Copy Dadanx and make its command.

   ```bash
   mkdir -p ~/.dadanx ~/.local/bin
   cp -r dadanx/. ~/.dadanx/
   printf '#!/bin/sh\nMSYS_NO_PATHCONV=1 exec node.exe "%s/.dadanx/dadanx.mjs" "$@"\n' "$(cygpath -m ~)" > ~/.local/bin/dadanx
   MSYS_NO_PATHCONV=1 /c/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe /nologo "/out:$(cygpath -w ~/.local/bin/dadanx.exe)" "$(cygpath -w ~/.dadanx/dadanx.cs)"
   ```

   `~/.local/bin` must be on your Windows `PATH`: the agents run `dadanx` to send their reports.
   If you had to add it, sign out of Windows and in again, so that Herdr sees it too.

5. Tell Dadanx where your projects are, in `~/.dadanx/config.json`:

   ```json
   {
     "model": "sonnet",
     "roots": [
       { "folder": "D:\\Projects" },
       { "folder": "/home/me/Projects", "wsl": "Ubuntu" }
     ],
     "projects": {}
   }
   ```

   Put your own folders here, and leave out the second one if you don't use WSL. `projects`
   fills itself as you use Dadanx.

6. Add the shortcuts you want from [`herdr-app/keys.json`](herdr-app/keys.json) to your own
   `~/.config/herdr-app/keys.json`: the `layout:` sections of the three layouts, and `f11`
   under `global`. Don't copy the whole file over yours.

7. In Herdr, press `Ctrl+Shift+L` and pick a layout.

## Use

### Shortcuts

| Key | What it does |
|---|---|
| `Ctrl+Shift+D` | Opens Dadanx, and switches it on if it's off |
| `Ctrl+Shift+U` | Shows or hides Summary |
| `Ctrl+Shift+B` | Shows or hides the sidebar, or the Dock in Liquid Dock |
| `F11` | Full screen on or off |

In Liquid Dock, the green window button also turns full screen on and off. `Alt`-click it, or
double-click the toolbar, to maximize.

### Dadanx

Switch Dadanx on: click its icon in the Dock, or use the switch in the sidebar (in Dadanx Glass,
in the top bar). To switch it off, right-click the icon or use the same switch. Then just say
what you want and for which project. If it can't find a project, or finds more than one, it asks.

The same command works in a terminal:

```bash
dadanx find shop            # look for a project folder
dadanx add "D:\Work\shop"   # remember it
dadanx status               # open tasks, agents and reports
dadanx on                   # start Dadanx, or go on with its chat
dadanx off                  # stop it; project agents keep running
```

### Layout settings

Open **Appearance** to change the glass opacity and the wallpaper:

- Liquid Dock: the half-filled circle in the Dock, or **Appearance** at the bottom of the sidebar
- Liquid Glass and Dadanx Glass: the palette at the bottom of the sidebar

In Liquid Dock it also sets Dock or sidebar, Dock position and size, project names, spacing,
corners, terminal background, and what Summary shows and on which side. Summary starts on the
left; the screenshots show it on the right. **Reset Layout** keeps your opacity and wallpaper.

## Good to know

- Costs are estimates at API list prices from [`pricing.json`](dadanx/pricing.json). They are
  not your bill.
- Summary reads Claude Code's logs on your computer. It sends nothing anywhere.
- The glass bends the wallpaper only. Herdr's mods can't see the terminal behind them.
- Tested on one display. Displays with different scaling and remote machines are not tested.
- In Liquid Glass and Dadanx Glass, the font lists in Herdr's Settings are see-through.

## Folders

| Folder | What it holds |
|---|---|
| `dadanx/` | The command, its prompts, prices, tests and design notes. Goes to `~/.dadanx`. |
| `herdr-app/` | Layouts, mods, themes, wallpapers and shortcuts. Goes to `~/.config/herdr-app`. |
| `docs/` | Screenshots |
| `licenses/` | Licenses of the work this builds on |

To run the tests after installing: `node --test ~/.dadanx/dadanx.test.mjs`

`dadanx/dock-install.mjs` updates an existing Liquid Dock and keeps its settings. You don't
need it for a first install.

## Credits

- [Herdr Glass](https://github.com/noah4520/herdr-glass) by Noah Chen (MIT). The `herdr-glass-*`
  mods here come from it, most of them changed, and the layouts started from it.
- [Herdr](https://github.com/herdrdev/herdr-app) (Apache 2.0)
- [Lucide](https://lucide.dev) icons (ISC) and the [Inter](https://github.com/rsms/inter) font (OFL)

See [NOTICE](NOTICE) for details. This is a community project, not affiliated with or endorsed
by Herdr, Anthropic or Apple.

## License

[MIT](LICENSE), except for the work of others listed in [NOTICE](NOTICE), which keeps its own license.
