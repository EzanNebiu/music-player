use crate::modules::types::{ScanProgress, Track};
use lofty::prelude::*;
use std::path::Path;
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;

/// Recursively scan a folder for MP3 files and extract ID3 tags
pub fn scan_folder(folder_path: String, app_handle: AppHandle) -> Result<Vec<Track>, String> {
    let mut tracks = Vec::new();
    let all_files: Vec<_> = WalkDir::new(&folder_path)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("mp3"))
        .collect();

    let total_files = all_files.len();

    for (index, entry) in all_files.iter().enumerate() {
        let path = entry.path();
        
        // Emit progress event
        let progress = ScanProgress {
            current_file: path.to_string_lossy().to_string(),
            files_scanned: index + 1,
            total_files,
        };
        
        let _ = app_handle.emit("scan-progress", &progress);

        match extract_track_metadata(path) {
            Ok(track) => tracks.push(track),
            Err(e) => {
                log::warn!("Failed to read metadata from {:?}: {}", path, e);
            }
        }
    }

    Ok(tracks)
}

/// Extract metadata from an MP3 file using lofty
pub fn extract_track_metadata(path: &Path) -> Result<Track, String> {
    let tagged_file = lofty::read_from_path(path)
        .map_err(|e| format!("Failed to read file: {}", e))?;

    let tag = tagged_file
        .primary_tag()
        .or_else(|| tagged_file.first_tag());

    let file_name = path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown")
        .to_string();

    let title = tag
        .and_then(|t| t.title().map(|s| s.to_string()))
        .unwrap_or_else(|| file_name.clone());

    let artist = tag
        .and_then(|t| t.artist().map(|s| s.to_string()))
        .unwrap_or_else(|| "Unknown Artist".to_string());

    let album = tag
        .and_then(|t| t.album().map(|s| s.to_string()))
        .unwrap_or_else(|| "Unknown Album".to_string());

    // Get duration in seconds
    let duration = tagged_file
        .properties()
        .duration()
        .as_secs_f64();

    // Extract album art
    let album_art = tag
        .and_then(|t| t.pictures().first())
        .map(|picture| {
            let encoded = base64::Engine::encode(
                &base64::engine::general_purpose::STANDARD,
                picture.data()
            );
            let mime = picture.mime_type()
                .map(|m| m.to_string())
                .unwrap_or_else(|| "image/jpeg".to_string());
            format!("data:{};base64,{}", mime, encoded)
        });

    // Generate unique ID from file path
    let id = format!("{:x}", md5::compute(path.to_string_lossy().as_bytes()));

    Ok(Track {
        id,
        file_path: path.to_string_lossy().to_string(),
        title,
        artist,
        album,
        duration,
        album_art,
    })
}
