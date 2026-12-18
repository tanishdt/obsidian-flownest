# FlowNest

**Draw a flowchart where you’re already taking notes.** FlowNest is an Obsidian plugin for building and editing diagrams directly in Markdown notes and Canvas text cards. Add a box, move it by dragging, and connect it to another box. There’s no Mermaid syntax to learn and no separate Canvas file to manage.

![FlowNest editing a probability flowchart, with box formatting and frame controls visible](docs/images/flownest-editor.png)

## What it can do

| Feature | How it works |
| --- | --- |
| **Boxes** | Add a box, type or paste its label, and drag it into position. Resize it with its corner handle or set its width and height independently. |
| **Box styling** | Set fill, text color, font size, and outline color, thickness, and style. |
| **Arrows** | Drag from a box’s connector to another box, or use **Connect** and select the source and target boxes. Each arrow can have its own label, label font size, color, thickness, and line style. |
| **Diagram size** | Drag the right edge for width, the bottom edge for height, or the bottom-right triangle for both. You can also type **Frame width** and **Frame height** separately. Resizing saves the frame without moving the boxes. |
| **Navigation** | Pan, zoom in or out, or use **Fit** to bring the boxes back into view. A narrow Canvas card or note keeps the frame within its available width. |
| **Editing** | Undo and redo diagram edits. Select an item to delete just that box or arrow, or use the outer action bar to manage the entire flowchart. |
| **Reuse** | Copy a complete flowchart to another note or text card, duplicate it in place, or delete the whole flowchart without deleting the surrounding note or Canvas card. |

## Install

### With BRAT

1. Enable **Obsidian42 – BRAT** from Obsidian’s Community plugins.
2. Open the command palette and choose **BRAT: Add a beta plugin for testing**.
3. Enter `tanishdt/obsidian-flownest`.
4. Enable **FlowNest** in **Settings → Community plugins**. Check BRAT for updates when a new version is released.

### Manually

1. Download `manifest.json`, `main.js`, and `styles.css` from the [latest release](https://github.com/tanishdt/obsidian-flownest/releases/latest).
2. Put all three files directly in `<your vault>/.obsidian/plugins/flownest/`.
3. Restart Obsidian or reload the plugin, then enable **FlowNest** in **Settings → Community plugins**.

## Your first flowchart

### In a Markdown note

1. Open a note in editing mode and place the cursor where the diagram should go. Keep it on an ordinary line, outside existing code blocks.
2. Open the command palette and run **FlowNest: Insert flowchart**.
3. Open the rendered block in Live Preview or Reading View and choose **Edit**.
4. Click **+ Box** to create a box. Update **Box text** in the inspector; leave the field or press Ctrl+Enter (Cmd+Enter on macOS) to commit.
5. Make another box. Drag between them using a connector, or choose **Connect** and select the two boxes in order.
6. Select the arrow to edit its label and appearance. Choose **Done** when you want a cleaner preview.

### Inside an Obsidian Canvas

1. Open a Canvas and add or open a **text card**.
2. Start editing that card’s text, place the cursor on an ordinary line, and run the same **FlowNest: Insert flowchart** command.
3. Leave the card’s raw text editor so the chart can render. Choose **Edit** inside the card.
4. Use the same box, arrow, styling, and frame controls. Resize the outer Canvas card separately if you want it to show more space.

A Canvas **text card** stores its own Markdown. If you’d rather keep the diagram in a separate `.md` file, add that Markdown note to the Canvas as a file card. FlowNest edits the original Markdown for a verified file card or an explicitly linked note. If a nested preview can’t safely identify its source, it stays read-only and Edit opens the source note when available.

![FlowNest inside a narrow Canvas-card layout, with an arrow selected for styling](docs/images/flownest-canvas.png)

## Edit, copy, duplicate, and delete

The bar **above** the flowchart manages the whole diagram:

- **Edit / Done** switches between editable and preview modes.
- **Copy** puts a portable Markdown flowchart block on your clipboard with its own ID. Paste it into a note or Canvas text card and return to the rendered view.
- **Duplicate** inserts a second copy next to the original. The copy is independent; changes to one won’t affect the other.
- **Delete** asks for confirmation and removes only this entire flowchart block.

Within **Edit** mode, **Delete selected item** removes just the selected box or arrow. When removing a box, its connected arrows are removed too. Undo and redo cover item and formatting changes made inside the diagram editor.

## Styling and sizing

Select a box to open its inspector. It has a text field, fill/outline/text colors, line thickness and style, and individual width/height controls. Select an arrow to change its label, color, width, or dash pattern. Use **Box font size** or **Arrow label font size** to set the selected item’s text size from 8 to 72 px without changing the zoom or the frame. For longer text at larger sizes, enlarge the box with its resize handle. **Reset appearance** restores the default style for that selected item without wiping its text.

To resize the diagram frame, use the **Resize frame** row above the diagram. Set the width and height in pixels, or use the right-edge, bottom-edge, and lower-right corner grips. These controls work in preview and Edit mode when the source is writable. Your dimensions are stored in the Markdown block. They don’t change box coordinates, zoom, or the size of the outer Canvas card. If the card clips the frame or limits its visible width, enlarge the outer Canvas card using Obsidian’s card resize handle. **Fit**, **+**, **−**, and **Pan** only change what you see inside the frame.

## Data and compatibility

- Flowcharts are stored in a fenced block inside the owning Markdown note or Canvas text card. The block contains diagram data, not runnable code.
- No web service, account, or external rendering library is needed to draw or save.
- Copy a complete flowchart using **Copy** or **Duplicate**, rather than copying its raw block over itself, so the new copy receives its own ID.
- Canvas text cards can be identified from the exact stored FlowNest block when the render does not expose a card ID. Source ownership is checked again on Edit and on each save. If the source changed elsewhere, moved, or remains ambiguous, FlowNest refuses the edit instead of guessing which copy to write. Reopen the current source and try again.
- The install manifest targets Obsidian 1.6.0 or later. Narrow layouts and pointer/keyboard interactions are exercised in browser fixtures. Initial release testing does not substitute for testing every native Obsidian version, theme, or mobile device.
- FlowNest does not convert existing Mermaid charts. It is a visual editor for its own flowchart blocks.

## Example and development

Try [the sample probability flowchart](examples/Probability%20Flowchart.md) by copying the Markdown file into your vault. The README screenshots were captured from the working plugin in test fixtures.

To build locally with Node.js:

```sh
node scripts/build.cjs
node --check main.js
node --test adapter/*.test.cjs
# Optional browser integration fixture (Playwright and Chromium required):
# CHROMIUM_PATH=/path/to/chromium node qa/obsidian-fixture.cjs
```

The build creates `main.js` and `styles.css` next to `manifest.json`. Copy these three files into the plugin folder to test the build. Please include your Obsidian version, operating system, note/card type, and steps to reproduce when reporting an issue. A sample note with fictional text is enough; don’t include private vault content.

Made by [Tanish Vijay](https://tanish.digital/).
