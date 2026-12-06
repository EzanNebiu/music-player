use crate::modules::types::{LoopMode, PlaybackState, Track};
use parking_lot::Mutex;
use rodio::{Decoder, OutputStream, OutputStreamHandle, Sink};
use std::fs::File;
use std::io::BufReader;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// The AudioEngine manages all audio playback using rodio
/// It runs in a separate thread and communicates via events
pub struct AudioEngine {
    sink: Arc<Mutex<Option<Sink>>>,
    _stream: OutputStream,
    _stream_handle: OutputStreamHandle,
    current_track: Arc<Mutex<Option<Track>>>,
    volume: Arc<Mutex<f64>>,
    loop_mode: Arc<Mutex<LoopMode>>,
    app_handle: AppHandle,
}

impl AudioEngine {
    pub fn new(app_handle: AppHandle) -> Result<Self, String> {
        let (stream, stream_handle) =
            OutputStream::try_default().map_err(|e| format!("Failed to get output stream: {}", e))?;

        Ok(Self {
            sink: Arc::new(Mutex::new(None)),
            _stream: stream,
            _stream_handle: stream_handle,
            current_track: Arc::new(Mutex::new(None)),
            volume: Arc::new(Mutex::new(1.0)),
            loop_mode: Arc::new(Mutex::new(LoopMode::Off)),
            app_handle,
        })
    }

    /// Load and play a track
    pub fn play_track(&self, track: Track) -> Result<(), String> {
        let file = File::open(&track.file_path)
            .map_err(|e| format!("Failed to open audio file: {}", e))?;
        
        let source = Decoder::new(BufReader::new(file))
            .map_err(|e| format!("Failed to decode audio: {}", e))?;

        // Create a new sink
        let sink = Sink::try_new(&self._stream_handle)
            .map_err(|e| format!("Failed to create sink: {}", e))?;

        // Set volume
        let volume = *self.volume.lock();
        sink.set_volume(volume as f32);

        // Add the source
        sink.append(source);

        // Store the sink and track
        *self.sink.lock() = Some(sink);
        *self.current_track.lock() = Some(track.clone());

        // Emit state change
        self.emit_state();

        // Spawn a thread to monitor playback completion
        let sink_arc = Arc::clone(&self.sink);
        let track_arc = Arc::clone(&self.current_track);
        let loop_mode_arc = Arc::clone(&self.loop_mode);
        let app_handle = self.app_handle.clone();
        
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_millis(100));
                
                let sink_guard = sink_arc.lock();
                if let Some(sink) = sink_guard.as_ref() {
                    if sink.empty() {
                        drop(sink_guard); // Release lock before emitting event
                        
                        let loop_mode = loop_mode_arc.lock().clone();
                        match loop_mode {
                            LoopMode::One => {
                                // Re-play the same track
                                if let Some(track) = track_arc.lock().clone() {
                                    let _ = app_handle.emit("track-loop-one", track);
                                }
                            },
                            _ => {
                                // Emit track ended event
                                let _ = app_handle.emit("track-ended", ());
                            }
                        }
                        break;
                    }
                } else {
                    break;
                }
            }
        });

        Ok(())
    }

    /// Pause playback
    pub fn pause(&self) {
        if let Some(sink) = self.sink.lock().as_ref() {
            sink.pause();
        }
        self.emit_state();
    }

    /// Resume playback
    pub fn resume(&self) {
        if let Some(sink) = self.sink.lock().as_ref() {
            sink.play();
        }
        self.emit_state();
    }

    /// Stop playback
    pub fn stop(&self) {
        *self.sink.lock() = None;
        *self.current_track.lock() = None;
        self.emit_state();
    }

    /// Set volume (0.0 to 1.0)
    pub fn set_volume(&self, volume: f64) {
        let clamped = volume.clamp(0.0, 1.0);
        *self.volume.lock() = clamped;
        
        if let Some(sink) = self.sink.lock().as_ref() {
            sink.set_volume(clamped as f32);
        }
        self.emit_state();
    }

    /// Get current volume
    pub fn get_volume(&self) -> f64 {
        *self.volume.lock()
    }

    /// Set loop mode
    pub fn set_loop_mode(&self, mode: LoopMode) {
        *self.loop_mode.lock() = mode;
        self.emit_state();
    }

    /// Get current playback position in seconds
    /// Note: rodio's Sink doesn't provide position tracking,
    /// so the frontend will need to track this independently using timers
    pub fn get_position(&self) -> f64 {
        // Rodio doesn't provide built-in position tracking
        // This would require a custom source wrapper or frontend-side tracking
        0.0
    }

    /// Seek to position (in seconds)
    /// Note: Seeking in rodio requires replaying from the start and fast-forwarding,
    /// or using a custom Source implementation. For MVP, we'll keep it simple.
    pub fn seek(&self, _position: f64) -> Result<(), String> {
        // Implementing seek with rodio is complex and requires a custom Source
        // For now, we'll skip this feature and track position on the frontend
        Err("Seek not implemented in MVP".to_string())
    }

    /// Check if currently playing
    pub fn is_playing(&self) -> bool {
        self.sink
            .lock()
            .as_ref()
            .map(|s| !s.is_paused() && !s.empty())
            .unwrap_or(false)
    }

    /// Get current playback state
    pub fn get_state(&self) -> PlaybackState {
        PlaybackState {
            is_playing: self.is_playing(),
            current_track: self.current_track.lock().clone(),
            position: 0.0, // Position tracking done on frontend
            volume: *self.volume.lock(),
            is_shuffled: false, // Shuffle is managed on frontend
            loop_mode: self.loop_mode.lock().clone(),
        }
    }

    /// Emit current state to frontend
    fn emit_state(&self) {
        let state = self.get_state();
        let _ = self.app_handle.emit("playback-state", state);
    }
}

// Make AudioEngine Send + Sync for use across threads
unsafe impl Send for AudioEngine {}
unsafe impl Sync for AudioEngine {}
