<div align="center">

<img src="build/icon.png" width="120" alt="Tufan Cleaner icon" />

# Tufan Cleaner

**Your computer, lighter.**

A free, beautiful and honest disk cleaner for **Windows** and **Linux** — no subscription, no ads, no scare tactics.

[![Latest release](https://img.shields.io/github/v/release/sakimlabs/tufan-cleaner?label=release&color=6c5ce7)](https://github.com/sakimlabs/tufan-cleaner/releases/latest)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux-2ea44f)](#download)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Download](https://github.com/sakimlabs/tufan-cleaner/releases/latest)** · **[Website](https://sakim.xyz)** · **[Feedback](mailto:snrsakim@gmail.com)**

<img src="docs/screenshot.svg" width="860" alt="Tufan Cleaner — Smart Scan" />

</div>

Tufan Cleaner finds caches, temp files and forgotten downloads, shows where your space went, and clears it safely. Caches are deleted for good; anything you made always goes to the Trash, so you can restore it.

## Download

| Platform | Download |
|----------|----------|
| 🪟 Windows 10/11 (x64) | [Installer](https://github.com/sakimlabs/tufan-cleaner/releases/latest/download/Tufan-Cleaner-setup.exe) · [Portable](https://github.com/sakimlabs/tufan-cleaner/releases/latest/download/Tufan-Cleaner-portable.exe) |
| 🐧 Linux — Debian / Ubuntu (x64) | [Tufan-Cleaner_amd64.deb](https://github.com/sakimlabs/tufan-cleaner/releases/latest/download/Tufan-Cleaner_amd64.deb) |
| 🐧 Linux — any distro (x64) | [Tufan-Cleaner-linux-x86_64.AppImage](https://github.com/sakimlabs/tufan-cleaner/releases/latest/download/Tufan-Cleaner-linux-x86_64.AppImage) |

## Features

- **Smart Scan** — one tap shows how much you can reclaim and cleans the safe part.
- **Cleanup** — temp files, browser caches (every profile of Chrome, Edge, Brave, Firefox…), app caches, crash reports, update leftovers, developer caches, Trash / Recycle Bin and old downloads. Every group is labelled *Safe*, *Review* or *Permanent*.
- **Protection** — a quick check that the security built into your system (Microsoft Defender and firewall) is switched on and up to date. Tufan Cleaner does not replace your antivirus.
- **Speed** — see which apps start with your computer and switch them off. System-wide items ask for permission, exactly like Task Manager.
- **Applications** — every installed app with its real icon, size and last use; uninstall with the app's own uninstaller (Windows) or move it to the Trash (Linux).
- **Space Map** — your folders as glass bubbles sized by how much space they take. Drill into any folder, switch between your home folder and every drive (C:, D:, external volumes). Grab a bubble and throw it — they bump into each other.
- **Large Files & Duplicates** — find the biggest files on all your drives and exact duplicate copies, with real file icons.
- **Assistant** — ask *"what can I safely delete?"* in plain words, with the AI provider **you** choose:
  - **Claude** or **ChatGPT** with your own API key, or
  - **Custom Provider** — connect any OpenAI-compatible, self-hosted gateway such as **FreeLLMAPI** or **OmniRoute**. Enter a name, base URL and API key, hit **Test**, **Fetch Models**, pick a model, then **Save and Use**.
  - Attach **images and files** to the chat with the **+** button and ask about them.
  - **Chat history** is saved locally on your own computer — reopen past chats, delete one, or clear them all.
- **Auto-update** — the app checks GitHub Releases on startup. When a new version is out, an update popup appears; one click downloads and installs it, on Windows and Linux alike. You can also check manually in **Settings → Check for updates**.

## Installation

### 🪟 Windows

1. Download **[Tufan-Cleaner-setup.exe](https://github.com/sakimlabs/tufan-cleaner/releases/latest/download/Tufan-Cleaner-setup.exe)** and run it.
2. If SmartScreen appears, click **More info → Run anyway** (the installer is not code-signed yet).
3. Prefer no install? Use the **[portable exe](https://github.com/sakimlabs/tufan-cleaner/releases/latest/download/Tufan-Cleaner-portable.exe)** — just download and run. Note: the portable build does not auto-update.

### 🐧 Linux — Debian / Ubuntu (.deb)

```bash
sudo apt install ./Tufan-Cleaner_amd64.deb
```

(or `sudo dpkg -i Tufan-Cleaner_amd64.deb` — `apt` is preferred because it resolves dependencies for you.)

### 🐧 Linux — AppImage (any distro)

```bash
chmod +x Tufan-Cleaner-linux-x86_64.AppImage
./Tufan-Cleaner-linux-x86_64.AppImage
```

### Updates

Installed builds update themselves from GitHub Releases: you get a popup when a new version is available, and the **Update** button downloads and installs it (Windows installer and Linux AppImage restart into the new version; the .deb opens in your system installer to confirm). No release or no network? The app stays silent — no nagging.

## Safety model

Cleaning tools should never cost you a file. Tufan Cleaner is built around a few hard rules:

- **Caches are deleted, your files go to the Trash.** Caches, temp files and logs rebuild themselves, so they are removed for good (moving them to the Trash would free nothing). Anything you made — large files, duplicates, old downloads, apps — always goes to the system Trash, so you can restore it.
- **Only known places.** The app decides what to clean from the category, never from a path the interface sends. Every path is resolved to its real, full form and checked again before anything is touched.
- **System folders are off limits.** Drive roots, your home folder itself, Windows, Program Files, `$RECYCLE.BIN`, System Volume Information, network paths, symlinks and junctions are refused — including tricks like Windows short names (`DOCUME~1`) and trailing dots.
- **Files in use are skipped.** Temp files touched in the last 24 hours and locked files are left alone and reported.
- **Reversible speed tweaks.** Startup items are switched off with the same setting Task Manager uses; nothing is deleted, and you can switch them back on any time.
- **Nothing is removed without your say.** The Assistant only gives advice — you always confirm before anything is cleaned.

## Privacy

- Scanning happens entirely on your computer.
- The Assistant is optional. When you use it, your messages and any attachments you add go **only to the provider you chose** (Claude, ChatGPT, or your own custom/self-hosted endpoint). For disk advice, only file **names, paths and sizes** are sent — never file contents, unless you attach a file yourself.
- API keys are encrypted with your system's keychain (Electron `safeStorage`).
- Chat history is stored locally on your computer and never uploaded.
- No analytics or tracking in the app.

## Build from source

Requires Node.js 22 or newer.

```bash
npm install        # dependencies and the Electron binary
npm run dev        # run the app with hot reload
npm run demo       # UI only, in the browser at http://localhost:5174, with demo data (your disk is not touched)
npm run dist:win   # Windows installer + portable exe (x64)
npm run dist:linux # Linux AppImage + .deb package
npm run dist       # Build for all platforms
```

Builds land in `release/`. The app icon lives in `build/icon.svg`; run `npm run icons` after changing it.

On Windows, if the installer step fails with *"could not open file"*, the project path is longer than Windows' 260-character limit — build from a shorter folder.

### Tech stack

Electron · React 19 · TypeScript · Vite · electron-builder · electron-updater

### Project layout

```
electron/        main process: scanners, cleaning, Trash, startup items, apps, AI, settings, updater
  services/      one module per feature
src/             React + TypeScript interface
  screens/       one file per screen
  components/    shared UI (bubbles, WebGL shader, icons, buttons)
shared/types.ts  the typed contract between the main process and the interface
web/             the original design concept (open it in a browser)
design/          early UI explorations
```

### Releases

Pushing to `main` (or a tag like `v1.1.5`) runs the **Build Tufan Cleaner** workflow: Windows builds on `windows-latest`, Linux on `ubuntu-latest`, and everything — installers, AppImage, .deb, `latest.yml`, `latest-linux.yml` and checksums — is attached to a GitHub Release. Installer file names carry no version, so the `releases/latest/download/...` links above always point to the newest build, and installed apps auto-update from the same release.

## Feedback

Tufan Cleaner is free and open source. Ideas, bugs or a kind word: **snrsakim@gmail.com**, or use the **Feedback** screen in the app — it opens your email app with the message addressed to the developer.

## License

MIT License — see [LICENSE](LICENSE) for details.

---

<div align="center">

Made with care, so your computer stays light.

**Developed by Md. Sakim** · [sakim.xyz](https://sakim.xyz) · [github.com/sakimlabs/tufan-cleaner](https://github.com/sakimlabs/tufan-cleaner)

</div>
