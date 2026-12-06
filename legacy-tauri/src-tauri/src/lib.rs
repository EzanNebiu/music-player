mod modules;

use modules::audio_engine::AudioEngine;
use modules::downloader;
use modules::scanner;
use modules::types::{LoopMode, PlaybackState, Track};
use parking_lot::Mutex;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

// Global audio engine state
struct AudioEngineState(Arc<Mutex<Option<AudioEngine>>>);

#[tauri::command]
async fn scan_folder(
    folder_path: String,
    app_handle: AppHandle,
) -> Result<Vec<Track>, String> {
    // Run scanning in a blocking task to avoid blocking the async runtime
    tauri::async_runtime::spawn_blocking(move || {
        scanner::scan_folder(folder_path, app_handle)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn play_track(
    track: Track,
    engine_state: State<AudioEngineState>,
) -> Result<(), String> {
    let engine = engine_state.0.lock();
    engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .play_track(track)
}

#[tauri::command]
fn pause_playback(engine_state: State<AudioEngineState>) -> Result<(), String> {
    let engine = engine_state.0.lock();
    engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .pause();
    Ok(())
}

#[tauri::command]
fn resume_playback(engine_state: State<AudioEngineState>) -> Result<(), String> {
    let engine = engine_state.0.lock();
    engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .resume();
    Ok(())
}

#[tauri::command]
fn stop_playback(engine_state: State<AudioEngineState>) -> Result<(), String> {
    let engine = engine_state.0.lock();
    engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .stop();
    Ok(())
}

#[tauri::command]
fn set_volume(
    volume: f64,
    engine_state: State<AudioEngineState>,
) -> Result<(), String> {
    let engine = engine_state.0.lock();
    engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .set_volume(volume);
    Ok(())
}

#[tauri::command]
fn get_volume(engine_state: State<AudioEngineState>) -> Result<f64, String> {
    let engine = engine_state.0.lock();
    Ok(engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .get_volume())
}

#[tauri::command]
fn set_loop_mode(
    mode: LoopMode,
    engine_state: State<AudioEngineState>,
) -> Result<(), String> {
    let engine = engine_state.0.lock();
    engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .set_loop_mode(mode);
    Ok(())
}

#[tauri::command]
fn get_playback_state(
    engine_state: State<AudioEngineState>,
) -> Result<PlaybackState, String> {
    let engine = engine_state.0.lock();
    Ok(engine.as_ref()
        .ok_or_else(|| "Audio engine not initialized".to_string())?
        .get_state())
}

#[tauri::command]
async fn download_audio_from_url(
    download_id: String,
    url: String,
    output_dir: String,
    embed_metadata: bool,
    app_handle: AppHandle,
) -> Result<Track, String> {
    downloader::download_audio(app_handle, download_id, url, output_dir, embed_metadata).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      
      // Initialize audio engine
      let engine = AudioEngine::new(app.handle().clone())
          .expect("Failed to initialize audio engine");
      app.manage(AudioEngineState(Arc::new(Mutex::new(Some(engine)))));
      
      Ok(())
    })
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_store::Builder::default().build())
    .invoke_handler(tauri::generate_handler![
        scan_folder,
        play_track,
        pause_playback,
        resume_playback,
        stop_playback,
        set_volume,
        get_volume,
        set_loop_mode,
        get_playback_state,
        download_audio_from_url,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

