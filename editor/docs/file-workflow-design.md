# Editor File Workflow: Open, Save, Quit, Resume

**Status:** Approved 2027-01-01
**Package:** `editor/`
**Related:** [design-v2.md](design-v2.md) (§4.1 left IndexedDB persistence of the scan open)

## Why

Editing Battle for Moscow showed that the editor still behaves like a demo. "Save YAML" downloads a
new copy each time, the maps are baked into the app, and Back or a reload loses the edits, the scan
and its calibration. It should work like an ordinary editor: start, save, quit, resume. Keep it simple.

## Goals

- Save writes to the file that was opened.
- Back, reload, a closed tab or a crash never loses work.
- A conventional menu structure replaces the row of buttons and the map dropdown.

**Non-goals:** document tabs, project folders, a file tree, a backend, sync between machines,
undo history across reloads.

**Anti-goal:** editor state leaking into `.hexmap.yaml`.

## Approaches

| Approach | Trade-off |
|---|---|
| **Browser file access + IndexedDB (chosen)** | No backend; works from any static host. Saving in place needs Chrome or Edge. |
| Dev-server save endpoint | Works in any browser, but only when running locally from the repo. |
| Desktop app | Full file access, but far too much machinery for this. |

## Design

### Menus

    File                          Edit                 View              Underlay
      New                           Simplify Paths       Style, Detail     Load Image…
      Open…            Cmd+O                             Grid, Knobs       Calibrate (2-point)
      Open Recent >                                                        Fine-tune
      Save             Cmd+S                                               Clear
      Save As…         Shift+Cmd+S
      Revert to Saved
      Export > SVG, PNG
      Examples > Battle for Moscow, The Russian Campaign

Opacity, X-Ray and Labels+ are in a [toolbar on the map](editing-improvements-design.md#toolbar).

The file name sits beside the menus, with a dot while there are unsaved changes; the browser tab's
title shows the same. Ctrl replaces Cmd off the Mac. New has no shortcut: browsers reserve Cmd+N.

### Documents

- One document is open at a time.
- New starts from a minimal valid template. New documents and examples are untitled, so their first
  Save acts as Save As.
- "Unsaved" means the text differs from what was last opened or saved.
- Before writing, Save compares the file on disk with the text last opened or saved. If something
  else (such as another agent) changed it, the editor asks before overwriting.
- Revert to Saved rereads the file, after confirmation if there are unsaved changes.
- Without the File System Access API (Safari, Firefox), Open uses a file picker and Save downloads.

### Session

State is kept in IndexedDB, one record per map: file handle, draft text, last saved text, scan image,
calibration, style, knobs, detail and compare settings. Nothing goes in the YAML or a session file.

- Changes autosave to the record after a short pause, and when the page is hidden.
- Startup reopens the last map exactly as it was; the first ever start opens an example.
- Switching maps keeps the previous map's record, so nothing needs a "discard changes?" prompt.
  Open Recent lists these records, including unsaved untitled ones, and can remove them.
- The browser may ask to allow file access again on the first save after a restart. The draft is
  restored without it.
- If storage is unavailable or full, the editor says so in the status bar and warns before leaving
  with unsaved changes.

Session state belongs to one browser on one machine. Calibration JSON save/load remains for sharing.

## Builder's calls

- The storage wrapper, autosave delay, menu markup and number of recent maps.
- Opening a file that already has a record resumes it (matched with `isSameEntry`). If its draft has
  unsaved changes and the file has also changed, the draft wins and Save's conflict check applies.
- Two browser tabs on the same map are not coordinated: the last autosave wins, while the file itself
  is still protected by the conflict check.

## As built

- Submenus unfold inside the File menu rather than flying out.
- Files with CRLF line endings are read, and so saved, with LF.
- Open Recent lists every map with unsaved work or no file, and the latest ten files besides.
- Save As onto a file that another map was using leaves that map's unsaved draft or scan in Open
  Recent, as an untitled map.
- If the browser cannot store a map, switching away from unsaved work asks first.
- Undo history, like the selection, belongs to one map and ends on switching to another.

## Superseded

[map-extensions-design.md](map-extensions-design.md) moves the calibration and the map's style out of
the session and into the YAML, and removes the calibration JSON.
