use crate::modules::scanner::extract_track_metadata;
use crate::modules::types::{DownloadProgress, Track};
use regex::Regex;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};

const YTDLP_URL: &str =
    "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const FFMPEG_ZIP_URL: &str =
    "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip";

/// Directory where helper binaries (yt-dlp.exe / ffmpeg.exe) are cached
fn bin_dir(app_handle: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {}", e))?
        .join("bin");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create bin dir: {}", e))?;
    Ok(dir)
}

/// Download a file from `url` into `dest_path`, emitting progress via `on_progress`
async fn download_file(
    url: &str,
    dest_path: &Path,
    mut on_progress: impl FnMut(f64),
) -> Result<(), String> {
    let response = reqwest::get(url)
        .await
        .map_err(|e| format!("Failed to download {}: {}", url, e))?;

    if !response.status().is_success() {
        return Err(format!(
            "Failed to download {}: HTTP {}",
            url,
            response.status()
        ));
    }

    let total_size = response.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut file = std::fs::File::create(dest_path)
        .map_err(|e| format!("Failed to create file {:?}: {}", dest_path, e))?;

    use futures_util::StreamExt;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Download error: {}", e))?;
        std::io::Write::write_all(&mut file, &chunk)
            .map_err(|e| format!("Failed to write file: {}", e))?;
        downloaded += chunk.len() as u64;
        if total_size > 0 {
            on_progress((downloaded as f64 / total_size as f64) * 100.0);
        }
    }

    Ok(())
}

/// Ensure yt-dlp.exe is present in the bin dir, downloading it if necessary
async fn ensure_ytdlp(app_handle: &AppHandle, download_id: &str, url: &str) -> Result<PathBuf, String> {
    let dir = bin_dir(app_handle)?;
    let ytdlp_path = dir.join("yt-dlp.exe");

    if ytdlp_path.exists() {
        return Ok(ytdlp_path);
    }

    emit_progress(
        app_handle,
        download_id,
        url,
        "preparing",
        0.0,
        "Downloading yt-dlp (first-time setup)...",
    );

    download_file(YTDLP_URL, &ytdlp_path, |percent| {
        emit_progress(
            app_handle,
            download_id,
            url,
            "preparing",
            percent * 0.5,
            "Downloading yt-dlp (first-time setup)...",
        );
    })
    .await?;

    Ok(ytdlp_path)
}

/// Ensure ffmpeg.exe is present in the bin dir, downloading and extracting it if necessary
async fn ensure_ffmpeg(app_handle: &AppHandle, download_id: &str, url: &str) -> Result<PathBuf, String> {
    let dir = bin_dir(app_handle)?;
    let ffmpeg_path = dir.join("ffmpeg.exe");

    if ffmpeg_path.exists() {
        return Ok(dir);
    }

    emit_progress(
        app_handle,
        download_id,
        url,
        "preparing",
        50.0,
        "Downloading ffmpeg (first-time setup)...",
    );

    let zip_path = dir.join("ffmpeg.zip");
    download_file(FFMPEG_ZIP_URL, &zip_path, |percent| {
        emit_progress(
            app_handle,
            download_id,
            url,
            "preparing",
            50.0 + percent * 0.4,
            "Downloading ffmpeg (first-time setup)...",
        );
    })
    .await?;

    emit_progress(
        app_handle,
        download_id,
        url,
        "preparing",
        90.0,
        "Extracting ffmpeg...",
    );

    // Extract ffmpeg.exe and ffprobe.exe from the zip (they live under */bin/)
    let dir_clone = dir.clone();
    let zip_path_clone = zip_path.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let file = std::fs::File::open(&zip_path_clone)
            .map_err(|e| format!("Failed to open ffmpeg archive: {}", e))?;
        let mut archive =
            zip::ZipArchive::new(file).map_err(|e| format!("Failed to read ffmpeg archive: {}", e))?;

        for i in 0..archive.len() {
            let mut entry = archive
                .by_index(i)
                .map_err(|e| format!("Failed to read archive entry: {}", e))?;
            let name = entry.name().to_string();
            if name.ends_with("bin/ffmpeg.exe") || name.ends_with("bin/ffprobe.exe") {
                let file_name = if name.ends_with("ffmpeg.exe") {
                    "ffmpeg.exe"
                } else {
                    "ffprobe.exe"
                };
                let out_path = dir_clone.join(file_name);
                let mut out_file = std::fs::File::create(&out_path)
                    .map_err(|e| format!("Failed to create {:?}: {}", out_path, e))?;
                let mut buf = Vec::new();
                entry
                    .read_to_end(&mut buf)
                    .map_err(|e| format!("Failed to extract {}: {}", name, e))?;
                std::io::Write::write_all(&mut out_file, &buf)
                    .map_err(|e| format!("Failed to write {:?}: {}", out_path, e))?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    let _ = std::fs::remove_file(&zip_path);

    if !ffmpeg_path.exists() {
        return Err("ffmpeg.exe was not found in the downloaded archive".to_string());
    }

    Ok(dir)
}

fn emit_progress(
    app_handle: &AppHandle,
    download_id: &str,
    url: &str,
    stage: &str,
    percent: f64,
    message: &str,
) {
    let progress = DownloadProgress {
        download_id: download_id.to_string(),
        url: url.to_string(),
        stage: stage.to_string(),
        percent,
        message: message.to_string(),
    };
    let _ = app_handle.emit("download-progress", &progress);
}

/// Download audio from a URL using yt-dlp, convert to MP3, and return the resulting Track
pub async fn download_audio(
    app_handle: AppHandle,
    download_id: String,
    url: String,
    output_dir: String,
    embed_metadata: bool,
) -> Result<Track, String> {
    std::fs::create_dir_all(&output_dir)
        .map_err(|e| format!("Failed to create output directory: {}", e))?;

    let ytdlp_path = ensure_ytdlp(&app_handle, &download_id, &url).await?;
    let ffmpeg_dir = ensure_ffmpeg(&app_handle, &download_id, &url).await?;

    emit_progress(&app_handle, &download_id, &url, "downloading", 0.0, "Starting download...");

    let output_template = format!("{}/%(title)s.%(ext)s", output_dir.replace('\\', "/"));

    let mut args: Vec<String> = vec![
        "-x".to_string(),
        "--audio-format".to_string(),
        "mp3".to_string(),
        "--audio-quality".to_string(),
        "0".to_string(),
        "--no-playlist".to_string(),
        "--newline".to_string(),
        "--ffmpeg-location".to_string(),
        ffmpeg_dir.to_string_lossy().to_string(),
        "-o".to_string(),
        output_template,
        "--print".to_string(),
        "after_move:filepath".to_string(),
    ];

    if embed_metadata {
        args.push("--embed-thumbnail".to_string());
        args.push("--add-metadata".to_string());
    }

    args.push(url.clone());

    let mut child = tokio::process::Command::new(&ytdlp_path)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to launch yt-dlp: {}", e))?;

    let stdout = child.stdout.take().ok_or("Failed to capture yt-dlp stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to capture yt-dlp stderr")?;

    let progress_re = Regex::new(r"\[download\]\s+(\d+(?:\.\d+)?)%").unwrap();

    let mut final_path: Option<String> = None;
    let mut stderr_output = String::new();

    let app_handle_stdout = app_handle.clone();
    let download_id_stdout = download_id.clone();
    let url_stdout = url.clone();
    let stdout_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        let mut captured_path: Option<String> = None;
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(caps) = progress_re.captures(&line) {
                if let Some(m) = caps.get(1) {
                    if let Ok(percent) = m.as_str().parse::<f64>() {
                        emit_progress(
                            &app_handle_stdout,
                            &download_id_stdout,
                            &url_stdout,
                            "downloading",
                            percent,
                            "Downloading audio...",
                        );
                    }
                }
            } else if line.contains("[ExtractAudio]") || line.contains("[Metadata]") {
                emit_progress(
                    &app_handle_stdout,
                    &download_id_stdout,
                    &url_stdout,
                    "converting",
                    100.0,
                    "Converting to MP3...",
                );
            } else if !line.trim().is_empty() && !line.starts_with('[') {
                // The --print after_move:filepath output is a bare file path line
                captured_path = Some(line.trim().to_string());
            }
        }
        captured_path
    });

    let stderr_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        let mut collected = String::new();
        while let Ok(Some(line)) = lines.next_line().await {
            collected.push_str(&line);
            collected.push('\n');
        }
        collected
    });

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Failed to wait for yt-dlp: {}", e))?;

    if let Ok(path) = stdout_task.await {
        final_path = path;
    }
    if let Ok(err) = stderr_task.await {
        stderr_output = err;
    }

    if !status.success() {
        emit_progress(&app_handle, &download_id, &url, "error", 0.0, "Download failed");
        return Err(format!(
            "yt-dlp exited with an error:\n{}",
            stderr_output.trim()
        ));
    }

    let final_path = final_path.ok_or_else(|| {
        "Download completed but the output file path could not be determined".to_string()
    })?;

    let track_path = Path::new(&final_path);
    let track = extract_track_metadata(track_path)?;

    emit_progress(&app_handle, &download_id, &url, "done", 100.0, "Download complete");

    Ok(track)
}
