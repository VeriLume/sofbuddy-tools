# Upstream provenance

This headless SoF CLI vendors the BSP parsing and decompilation core from:

- [`wfowler1/bsp-decompiler`](https://github.com/wfowler1/bsp-decompiler), commit
  `b7e1f674365d67c8c9d4c4f3bee02ae0f39cc8`
- [`wfowler1/LibBSP`](https://github.com/wfowler1/LibBSP), pinned submodule
  commit `02c0ad0db1e27a2a11bdcadca633e9527f6e6e6e`

Both upstream repositories include CC0 1.0 licenses, retained beside the
vendored source. The upstream WPF application is intentionally not included.
`Program.cs` is a new command-line entry point that reuses the upstream SoF
format detection, BSP brush reconstruction, entity post-processing and
Radiant map writer.

`vendor/LibBSP/Source/Util/BSPReader.cs` also has a narrow format-detection
fix: SoF v46 files with a valid 22-lump directory are recognized even when no
lump begins exactly at byte 184. The original detector classified such files
as Quake III; the fix validates all 22 offset/length pairs and preserves the
Quake III 17-lump marker.

The current output is a reconstructed classic Radiant `.map`, not a recovery
of the editor's original source. See the map-lab decompilation guide for the
round-trip checks and known losses.
