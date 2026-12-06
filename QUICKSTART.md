# Quick Start Guide

## First Time Setup

1. **Install dependencies:**
   ```bash
   cd music-player
   npm install
   ```

2. **Run the app:**
   ```bash
   npm run tauri:dev
   ```

## Usage

1. **Add Music**: Click "Scan Folder" and select a folder containing MP3 files
2. **Create Playlist**: Click the "+" icon next to "Playlists" in the sidebar
3. **Add Tracks to Playlist**: Right-click any track → Select playlist
4. **Play Music**: Double-click any track or click "Play All"
5. **Controls**: Use the bottom bar for playback controls

## Build for Distribution

```bash
npm run tauri:build
```

Installer will be in: `src-tauri/target/release/bundle/msi/`

## Troubleshooting

**App won't start?**
- Ensure Rust is installed: `cargo --version`
- Ensure Node.js is installed: `node --version`
- Try: `npm install` again

**No audio?**
- Check Windows sound settings
- Verify default audio output device is working

**Build fails?**
- Ensure Visual Studio Build Tools are installed
- Run: `winget install Microsoft.VisualStudio.2022.BuildTools`

## Project Structure

```
src/           → React frontend (TypeScript + Tailwind)
src-tauri/     → Rust backend (Tauri + rodio audio engine)
```

Enjoy your music! 🎵
