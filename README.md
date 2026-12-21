# vikokoro

日本語: [README.ja.md](README.ja.md)

vikokoro is a local-first mind map for quickly writing, navigating, and arranging ideas with Vim-style controls. It is built with Tauri v2, React, and TypeScript.

## Download

Open the latest version on [GitHub Releases](https://github.com/KASAHARA-Kyohei/vikokoro/releases) and choose one installer under **Assets**.

| Platform | Filename ending |
| --- | --- |
| macOS · Apple Silicon | `_aarch64.dmg` |
| macOS · Intel | `_x64.dmg` |
| Windows · x64 | `_x64-setup.exe` / `_x64_en-US.msi` |
| Ubuntu / Debian · x64 | `_amd64.deb` |
| Fedora · x64 | `.x86_64.rpm` |

The first release has no developer certificate signatures or Apple notarization. Your OS may display a warning. Compare the installer’s SHA-256 digest with `SHA256SUMS.txt`. [Release process (Japanese)](docs/RELEASING.md)

## Highlights

- Eight-direction branches from any node: press `a`, then choose `q/w/e/a/d/z/x/c`
- Organic curved connectors and an inherited eight-color palette for first-level branches
- Free-position cards on a large pannable and zoomable canvas
- Create by blank-area double-click or `Cmd+Enter`, then type immediately
- IME-safe inline editing: Enter commits, Shift+Enter adds a line, Escape cancels
- Shift/Command multi-selection, marquee selection, and batch movement
- Duplicate with `Cmd+D`
- Parent-child links, folding, focus mode, and Vim-style navigation
- Explicit auto-layout fans siblings around their branch while keeping the layout root fixed
- Undo/redo and atomic JSON persistence in Tauri AppData
- Save retry and close-time flushing, with recovery from the latest valid workspace backup
- Toolbar actions to center the selected node, center the root, or fit the visible map
- A replaceable `ThoughtOrganizer` interface with non-destructive mock previews

There is no direct external AI API connection. The current boundary is intended to evolve first into a browser prompt workflow and later into agent-proposed edits.

`Tab` follows the latest child direction, then the selected node's incoming direction, and finally east. `Enter` creates a sibling in the current direction. Dragging a node freely updates its direction to the nearest 45-degree angle; moving a parent and child together preserves the child's direction.

In Normal mode, `h/j/k/l` moves to the nearest visible node on screen left/down/up/right, including nodes outside the current viewport. Arrow keys keep hierarchy navigation: `←/↓/↑/→` move to the parent/next sibling/previous sibling/child. Shift+HJKL and Alt+HJKL keep their existing editing and nudge actions.

The toolbar keeps editing and view controls above the canvas. While editing, Tab commits the text and adds a child. The status bar shows shortcut hints when space allows. Viewport changes are persisted per document, and a failed save can be retried from the status bar.

## Markdown

Use **Markdown** in the toolbar to export the entire active tab as a `.md` file or import a UTF-8 `.md` or `.markdown` file into a new tab. A single leading H1 becomes the root. Otherwise the filename becomes the root. Headings and nested lists form branches. Quotes and prose become notes on the preceding node. Line breaks use `<br>`. Positions, colors, folding, sticky notes and custom links are omitted.

## Development

```sh
npm ci
npm run dev
```

Run checks with `npm run lint`, `npm run typecheck`, `npm run test:offline`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml`, and `cargo check --manifest-path src-tauri/Cargo.toml`.

The project uses Node.js 22.12.0 or newer. Pull requests run the frontend and Rust checks automatically.
