# README screenshots

The December 20, 2026 screenshots show the local production build in Chrome
at 1440 × 900 using the committed Tiny Electron demo (REA 7.2.0, 29 nodes
and 62 links). Open the demo and search for `notesApi` in Commands.

- `electron-evidence.jpg` shows the bridge neighborhood and Inspector.
- `commands.jpg` shows a search for `notes` in dark mode with Filters expanded.

The Ask example comes from an October 15, 2026 public upload of
[the sample](../../fixtures/sample-apps/tiny-electron) using REA 6.5.0.

- `ask-save-flow.jpg`: an actual Claude Sonnet response, four tool lookups and
  five cited nodes shown in the graph. The answer pane is scrolled to its evidence
  and limitations. It was generated with this prompt:

  > What happens when the renderer calls window.notesApi.save? Trace the bridge,
  > IPC channel and main-process handler. Cite the evidence and keep it under
  > 160 words.

The answer's renderer → bridge → `notes:save` → main-handler chain was checked
against the sample's source and ground truth. An inferred or heuristic link is
not runtime execution evidence. No response was inserted or edited for the image.
No API credentials or private job-access tokens are included in the assets.

The older `.png` screenshots in this directory show earlier demo builds and are
retained for existing references. The root README uses the three `.jpg` files.
