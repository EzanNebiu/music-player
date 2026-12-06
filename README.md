# Music Player

A production-ready MP3 player desktop application for Windows 11 built with Tauri v2, React, and TypeScript.

![Music Player](./screenshot.png)

## Features

### Core Features

- **Folder Scanning**: Recursively scan folders for MP3 files with ID3 tag reading (title, artist, album, duration, album art)
- **Playlists**: Create, rename, delete playlists with full CRUD operations
- **Playback Controls**: 
  - Play / Pause / Next / Previous
  - Shuffle mode (randomizes queue without duplicates)
  - Loop modes: Off / Loop All / Loop One (distinct toggle states)
  - Seek bar with draggable position control
  - Volume slider with mute toggle
  - Now-playing panel with album art
- **Library Management**: 
  - Searchable/filterable track list
  - Sort by title, artist, album, or duration
  - Add tracks to playlists
  - Double-click to play

### Additional Features

- Position tracking with visual progress bar
- Queue management with "Up Next" view
- Persistent storage for playlists and library
- Album art display from ID3 tags
- Scan progress indication for large folders
- Clean, professional Windows 11-inspired UI design
- **Download music from URLs**: Paste a YouTube/SoundCloud/etc. link in the new "Downloads" tab to fetch audio, convert it to MP3, embed ID3 metadata/thumbnail, and add it straight to your library (powered by `yt-dlp` + `ffmpeg`, auto-downloaded on first use)

## Tech Stack

- **Framework**: Tauri v2 (Rust backend + web frontend)
- **Frontend**: React 18 + TypeScript (strict mode)
- **Build Tool**: Vite
- **Styling**: Tailwind CSS v3
- **Icons**: Lucide React
- **Audio Engine**: Rust `rodio` crate (native audio playback)
- **ID3 Tags**: `lofty` crate for metadata reading
- **Persistence**: `tauri-plugin-store` for JSON-based local storage

## Prerequisites

Before you begin, ensure you have the following installed:

1. **Node.js** (v18 or higher)
   - Download from [nodejs.org](https://nodejs.org/)

2. **Rust** (latest stable)
   - Install via Rustup: `winget install Rustlang.Rustup`
   - Or download from [rustup.rs](https://rustup.rs/)

3. **Visual Studio Build Tools** (for Windows)
   - Install "Desktop development with C++" workload
   - Download from [Visual Studio Downloads](https://visualstudio.microsoft.com/downloads/)

## Setup Instructions

1. **Clone or navigate to the project directory**:
   ```bash
   cd music-player
   ```

2. **Install frontend dependencies**:
   ```bash
   npm install
   ```

3. **Verify Rust installation**:
   ```bash
   cargo --version
   ```

## Development

To run the application in development mode with hot-reload:

```bash
npm run tauri dev
```

This will:
- Start the Vite dev server on `http://localhost:5173`
- Compile the Rust backend
- Launch the Tauri window

## Building

To build a production installer for Windows:

```bash
npm run tauri build
```

The installer will be created in:
```
src-tauri/target/release/bundle/
```

You'll find:
- **MSI installer**: `src-tauri/target/release/bundle/msi/Music Player_0.1.0_x64_en-US.msi`
- **NSIS installer** (if configured): `src-tauri/target/release/bundle/nsis/Music Player_0.1.0_x64-setup.exe`

## Project Structure

```
music-player/
├── src/                          # React frontend
│   ├── components/               # React components
│   │   ├── Sidebar.tsx          # Navigation and playlist management
│   │   ├── Library.tsx          # Track listing and search
│   │   ├── NowPlaying.tsx       # Current track and queue
│   │   └── PlaybackControls.tsx # Player controls
│   ├── hooks/                   # Custom React hooks
│   │   ├── usePlayback.ts      # Playback state management
│   │   ├── useLibrary.ts       # Library scanning and storage
│   │   └── usePlaylists.ts     # Playlist CRUD operations
│   ├── lib/                    # Utility libraries
│   │   ├── tauri.ts           # Tauri API wrappers
│   │   ├── store.ts           # Local storage helpers
│   │   └── utils.ts           # Helper functions
│   ├── types/                 # TypeScript type definitions
│   │   └── index.ts
│   ├── App.tsx                # Main application component
│   ├── main.tsx               # React entry point
│   └── index.css              # Global styles
│
├── src-tauri/                  # Rust backend
│   ├── src/
│   │   ├── modules/
│   │   │   ├── audio_engine.rs    # Rodio-based audio playback
│   │   │   ├── scanner.rs         # MP3 scanning and ID3 parsing
│   │   │   └── types.rs           # Shared Rust types
│   │   └── lib.rs                 # Tauri commands and setup
│   ├── Cargo.toml                 # Rust dependencies
│   └── tauri.conf.json            # Tauri configuration
│
├── package.json
├── tsconfig.json
├── tailwind.config.js
└── README.md
```

## Architecture

### Audio Engine (Rust)

The audio engine is built with `rodio` for native, high-performance playback:

- **Non-blocking playback**: Audio runs in a separate thread
- **Event-driven**: Emits events to frontend for state synchronization
- **Loop modes**: Backend handles "loop one" by re-triggering playback; frontend handles "loop all" queue management
- **Volume control**: Real-time volume adjustment via rodio Sink
- **Track completion detection**: Monitors playback completion and emits events

### Frontend (React + TypeScript)

- **Strict TypeScript**: No `any` types, full type safety
- **Custom hooks**: Separation of concerns with dedicated hooks for playback, library, and playlists
- **Event listeners**: Real-time synchronization with Rust backend via Tauri events
- **Position tracking**: Frontend-side timer for seek bar (rodio doesn't provide native position tracking)
- **Shuffle algorithm**: Fisher-Yates shuffle implementation

### Persistence

All data is stored locally using `tauri-plugin-store`:
- **Playlists**: Full track lists with metadata
- **Library**: Cached scanned tracks to avoid re-scanning
- **Settings**: Volume, theme preferences (extensible)

## Usage

1. **Scan a folder**: Click "Scan Folder" in the sidebar and select a directory containing MP3 files
2. **Create playlists**: Click the "+" icon next to "Playlists" and enter a name
3. **Add tracks**: Right-click a track (or click the three dots) and select "Add to playlist"
4. **Play music**: Double-click any track or click "Play All" to start playback
5. **Control playback**: Use the bottom control bar for play/pause, skip, shuffle, loop, and volume
6. **View queue**: The right sidebar shows the current track and upcoming queue
7. **Download music**: Open the "Downloads" tab, paste a video/audio URL (e.g. a YouTube link), pick a destination folder, and click "Download". The track is converted to MP3 and added to your library automatically once finished.

### Downloading music from a URL

- On first use, the app silently downloads `yt-dlp.exe` and `ffmpeg.exe` into its app-data folder (no manual install needed) and reuses them afterward.
- Downloads are saved into whichever folder you select (defaults to a previously scanned library folder, or choose one via "Browse").
- Progress (downloading → converting → done) is shown live per item in the Downloads queue.
- "Embed title/artist & thumbnail" writes ID3 metadata and album art into the resulting MP3, same as Seal does for Android.
- This feature relies on `yt-dlp`, which supports YouTube and hundreds of other sites — only download content you have the rights to.

## Keyboard Shortcuts

(Implementation ready, shortcuts can be added via Tauri global shortcuts plugin)

- Space: Play/Pause
- Arrow Left/Right: Seek backward/forward
- Arrow Up/Down: Volume up/down
- N: Next track
- P: Previous track
- S: Toggle shuffle
- L: Cycle loop mode

## Known Limitations

- **Seeking**: The MVP does not implement precise seeking in the Rust backend (rodio limitation). The seek bar updates the frontend position tracker but doesn't actually seek the audio. Implementing this requires a custom rodio Source wrapper.
- **File formats**: Currently supports MP3 only. Can be extended to support FLAC, OGG, WAV by adding more rodio features.

## Future Enhancements

- Media key support (Windows global shortcuts)
- System tray with quick controls
- Mini player mode (always-on-top compact window)
- M3U playlist import/export
- Recently played history
- Dark/light theme toggle
- Gapless playback between tracks
- Equalizer
- Lyrics display

## Design Philosophy

The UI follows Windows 11 Fluent Design principles:
- **Subtle transparency**: Layered surfaces with elevated backgrounds
- **Rounded corners**: 8px border radius for consistency
- **Restrained motion**: Smooth transitions without distraction
- **Real typography**: Segoe UI with deliberate weight and size hierarchy
- **Professional color system**: Surface tiers, accent colors, muted text gradations
- **No "AI slop"**: Intentional design choices, no generic gradients or filler

## Troubleshooting

### Build errors on Windows

Ensure Visual Studio Build Tools are installed with C++ workload:
```bash
winget install Microsoft.VisualStudio.2022.BuildTools
```

### Rust not found

Add Rust to PATH and restart your terminal:
```bash
$env:PATH = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
```

### Audio doesn't play

Verify your default audio output device is working. Rodio uses the system's default output stream.

## License

MIT License - feel free to use this project as a foundation for your own music player.

## Contributing

Pull requests are welcome! Please ensure:
- TypeScript strict mode compliance (no `any` types)
- Rust code follows clippy suggestions
- UI changes maintain the Windows 11 design aesthetic

## Credits

Built with:
- [Tauri](https://tauri.app/) - Rust-powered desktop framework
- [React](https://react.dev/) - UI library
- [Rodio](https://github.com/RustAudio/rodio) - Rust audio playback
- [Lofty](https://github.com/Serial-ATA/lofty-rs) - Audio metadata parser
- [Lucide](https://lucide.dev/) - Icon set
- [Tailwind CSS](https://tailwindcss.com/) - Utility-first CSS

---

**Enjoy your music! 🎵**
