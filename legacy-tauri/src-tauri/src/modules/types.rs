use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub file_path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64, // in seconds
    pub album_art: Option<String>, // base64 encoded image
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaybackState {
    pub is_playing: bool,
    pub current_track: Option<Track>,
    pub position: f64, // in seconds
    pub volume: f64, // 0.0 to 1.0
    pub is_shuffled: bool,
    pub loop_mode: LoopMode,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum LoopMode {
    Off,
    All,
    One,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScanProgress {
    pub current_file: String,
    pub files_scanned: usize,
    pub total_files: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub download_id: String,
    pub url: String,
    pub stage: String, // "preparing" | "downloading" | "converting" | "done" | "error"
    pub percent: f64,
    pub message: String,
}
