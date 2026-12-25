# PrintCraft Studio

An easy-to-use, offline 3D print design studio powered by Three.js and the watertight Manifold-3D solid geometry engine.

## Features
- **47 Parametric Watertight Shapes** across Basic, Curved & Contoured, Holders/Bins, Hardware/Mechanical, and Creative categories.
- **5 Re-Editable Quick-Start Builders:** Box & Lid, Drawer/Organizer Tray, Tool Holder/Bracket, Electronics Enclosure (ESP32, Raspberry Pi 3/4/5, Arduino, Custom), and Nameplate/Keychain — click **Edit Builder Settings** anytime to adjust dimensions or fit.
- **2D Sketch Studio → 3D:** Direct vertex dragging & exact mm coordinate editing, edge splitting, bendable curve handles, Mirror Left/Right symmetry, 2D cutout holes (M2–M8 screw presets, rounded slots, rectangles, custom polygons), **Solid / Hollow Wall / Spin 360°** modes, zoom/pan with live mm dimensions & rounded-corner preview, 2-click photo tracing + ruler calibration, and re-editing existing sketches from the Inspector. Plus `.SVG` and `.STL` import/remix.
- **CAD & Print-Prep Tools:** Join/Apply Holes, Cut, Overlap, Concave-Safe Hollow, Split for Printer (live 3D cut-plane preview + Alignment Pins & Dovetails), Pattern/Array, Wrap/Hull, Smooth Edges, Wall/Desk Mounting Flange, Exact Fit Resize, Measure & Gap Ruler, Auto-Arrange, **1-Click Overhangs Support Highlight**, live Cross-Section Cutaway view, autosave draft recovery, Save As, and 1-click **Open in Slicer** after export.
- **Bambu Lab A1 Mini Ready:** Default `180 × 180 × 180 mm` build volume (plus A1/P1S/X1C, Ender 3, Prusa, and Custom sizes), live printability checks, PLA weight/time estimator, and watertight `.3MF` / `.STL` export.

## Automatic Windows & Mac Installers (GitHub Actions)
Push this repository to GitHub, then open the **Actions** tab → **Build Windows & Mac Installers** → **Run workflow** (or push a tag like `v1.4.0` to publish a GitHub Release with direct download links):
- `PrintCraft-Studio-Setup-1.4.0.exe` — Windows installer
- `PrintCraft-Studio-1.4.0-win-x64.zip` — Windows portable (unmodified Electron binary)
- `PrintCraft-Studio-1.4.0-mac-arm64.dmg` — macOS Apple Silicon (M1–M4) installer
- `PrintCraft-Studio-1.4.0-mac-x64.dmg` — macOS Intel installer
