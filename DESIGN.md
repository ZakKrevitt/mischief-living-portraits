# DESIGN.md

## Surface brief: the review page

- Visitor mode: Operate. The visitor came to compare takes, pick one per mood and export.
- Visual direction: a game's character select screen, built as a quiet tool. A near-black stage so the art's colours carry the page, one large preview of the chosen take, and the takes in rows by mood.
- Intensity: restrained. The loops are the colour on the page.
- Signature move: the starred take of each mood wears a brass outline, the colour of a selected slot in a select screen, and the large stage plays whichever take you click.

These were chosen by the builder from the brief, not picked by the owner. Change them here first if the direction changes.

## System

| Token | Value | Use |
| --- | --- | --- |
| `--ground` | `#17181c` | Page ground |
| `--raised` | `#212328` | Tiles, notices, inputs |
| `--line` | `#34373e` | Dividers, control borders |
| `--ink` | `#edebe5` | Text |
| `--ink-2` | `#aeaba3` | Secondary text (8:1 on ground) |
| `--brass` | `#e3ad42` | Star, primary button, focus ring, selection |
| `--bad` | `#f2897a` | Errors |

- Type: Bricolage Grotesque, bundled in `assets/fonts` (400 and 600), upright only. Tabular numerals for costs and times. Monospace only for the command in the empty state.
- Spacing: 8 to 12 px inside a group, 24 to 28 px between mood rows, 40 px between stage and rows.
- Components: native HTML controls (button, select, checkbox) and one authored SVG star. The kit has no framework and no runtime dependencies by design; native elements keep their accessibility.

## Screen spec

- Goal: pick the best take of each mood and export the starred loops.
- Primary action: "Export starred loops", top right, with "PNG frames too" beside it. Disabled until one take is starred.
- Decision order: character (select, only when there are several), then mood rows top to bottom, then Export.
- States:
  - Empty: no characters yet, with the one command to make one and the offline option.
  - Generating: a notice says takes are still generating; stars and Export are disabled; the page refreshes every 3 s.
  - Not sent: a notice says how many takes were not sent and to run the command again.
  - Done: each take loops in place (only while on screen), with cost and wall time under it.
  - Failed: the tile shows the error in place of the video, and "may be billed" with the estimate when the submit got no answer.
  - Starred: brass outline and a filled star; the mood heading says which take.
  - Exported: a list of the written files with links, and the moods skipped for having no star.
  - Reduced motion: loops wait for the visitor; the stage shows controls.
