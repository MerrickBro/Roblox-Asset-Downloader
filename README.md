# Merrick's Asset Downloader

[Download the latest Windows x64 installer](https://github.com/MerrickBro/Roblox-Asset-Downloader/releases/latest/download/Roblox-Asset-Downloader-Setup-x64.exe)

A Windows desktop tool for downloading Roblox assets you have permission to use. The installer includes the app and its runtime. No previous installation or separate patch is required.

## Using the app

- **Single** accepts an asset ID or a Roblox link. You can also enter a place ID.
- **Bulk** finds every sequence of six or more digits in pasted text. It keeps IDs in order and skips duplicates. Check for unrelated long numbers before downloading.
- **Open downloads** opens your Downloads folder. **Clear all** removes saved form entries for both modes.

The app saves form entries locally using Electron’s Windows-backed encryption. Remembering a Roblox session cookie is optional. Treat that value like a password. Never put it in a screenshot, bug report or repository. GitHub update requests are separate from asset downloads.

The window remembers its size, position and maximized state. If a monitor is disconnected, the app reopens on an available screen.

## Organize downloads

- Open **Settings** to choose a folder or drop a folder on the window. Optional sorting creates **Audio**, **Images**, **Models**, **Video** and **Other** subfolders as needed. A numbered suffix preserves existing files.
- Drop text or TXT / CSV lists up to 2 MB on the window to append IDs to Bulk. Drop on a Place ID input to add place IDs. Nothing downloads until you submit the form.
- **Retry failed** retries the previous batch's failed and unprocessed IDs with the current place and session settings from its original tab. Successful IDs are skipped. The pending list survives a restart and is replaced by the next completed batch.
- **History** searches the latest 500 saved files and previews supported images and audio up to 32 MB. **Show in folder** reveals the file in Explorer. Clearing history removes the list and pending retries, leaving downloaded files alone.
- Select a model or KTX texture in **History** to preview it with [Model-Viewer](https://github.com/MerrickBro/Model-Viewer) installed. Roblox models require its Roblox expansion. **Open in Model-Viewer** opens a full window. The original download stays unchanged, including older downloads recognized by their contents.
- Models and textures have a 128 MB preview limit. Supported 2D KTX and KTX2 textures use the base level on a temporary GLB plane, up to 16 megapixels. Temporary previews close with the pane. Copies opened in the standalone viewer are eligible for cleanup on startup after a day.
- File names, paths, sizes, download times, IDs and retry information are saved locally in `library.json` in the app profile. Session cookies stay out of this file.
- **Settings** shares Dark, Light or System mode and a Mint, Blue or Amber accent with RoExtract via `%APPDATA%\MerrickBro\appearance.json`. Shortcuts are set separately. Assigning an occupied key swaps the two shortcuts.

| Default shortcut | Action |
| --- | --- |
| Ctrl + Enter | Download |
| Ctrl + H | History |
| Ctrl + , | Settings |
| Ctrl + O | Open download folder |
| Ctrl + R | Retry unsaved IDs |
| Ctrl + B / Ctrl + S | Bulk / Single |

## Updates

Click the version in the header or **About** to check GitHub and download a newer installer. This also works with scheduled checks off and leaves your preference unchanged. **What's new** opens the release notes for the available update or the installed version.

Open **About** to choose an update mode. **Auto** checks this repository for a newer stable release every three hours, verifies the Windows installer against GitHub’s SHA-256 digest and installs on exit. **Notify** asks before downloading. **Off** disables scheduled checks. You can still choose **Check now**. **Install now** reopens the app after the update.

## Build on Windows x64

Use Node.js 24, npm, stable Rust with the MSVC toolchain, Visual Studio C++ Build Tools and Inno Setup 7. Run these commands from the repository root.

```powershell
npm ci --ignore-scripts
npm --prefix app ci --ignore-scripts
cargo test --release --locked --manifest-path viewer/Cargo.toml
cargo build --release --locked --manifest-path viewer/Cargo.toml
npm test
npm run build
ISCC.exe installer.iss
```

The build verifies the pinned Electron archive, packages the app and prepares the branded executable. The installer is written to `release\`. GitHub Actions tests and builds pull requests. Pushes to `main` also publish a release. The patch number increments with each first-parent commit since `VERSION` was changed. To start a new version series, set that file to a higher three-part version. Set `APP_VERSION` and pass the same value to ISCC via `/DVersion=...` to reproduce a release locally.

## Credits and support

The preview helper shares code with [RoExtract](https://github.com/MerrickBro/Roblox-Cache-Extractor) and uses [texture2ddecoder](viewer/texture2ddecoder-LICENSE.txt).

Based on Roblox Asset Downloader by Clay (clay.rip), distributed under the [MIT license with the Commons Clause](LICENSE). Uses [3270](https://github.com/rbanffy/3270font) by Ricardo Banffy and contributors under its [font license](app/fonts/LICENSE.txt).

[MerrickBro](https://merrickbro.org/) · [Ko-fi](https://ko-fi.com/merrickbro) · [Buy Me a Coffee](https://buymeacoffee.com/merrickbro) · [M-A-B on Roblox](https://www.roblox.com/communities/16951135/M-A-B)
