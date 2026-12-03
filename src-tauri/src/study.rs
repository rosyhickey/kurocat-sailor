use crate::config::app_data_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{AppHandle, Emitter};

const MAX_STUDY_WORDS: usize = 20_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyWord {
    #[serde(default)]
    pub word: String,
    #[serde(default)]
    pub pos: String,
    #[serde(default)]
    pub phonetic: String,
    #[serde(default)]
    pub meaning: String,
    #[serde(default)]
    pub example: String,
    #[serde(default)]
    pub extra: String,
    #[serde(default)]
    pub category: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyStatus {
    pub custom: bool,
    pub count: usize,
}

fn vocabulary_path() -> PathBuf {
    app_data_dir().join("study-words.json")
}

fn clean_text(raw: &str, max_chars: usize) -> String {
    raw.trim().chars().take(max_chars).collect()
}

fn normalize_words(words: Vec<StudyWord>) -> Vec<StudyWord> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for word in words {
        let normalized = StudyWord {
            word: clean_text(&word.word, 120),
            pos: clean_text(&word.pos, 40),
            phonetic: clean_text(&word.phonetic, 120),
            meaning: clean_text(&word.meaning, 600),
            example: clean_text(&word.example, 1_200),
            extra: clean_text(&word.extra, 600),
            category: clean_text(&word.category, 80),
        };
        if normalized.word.is_empty() {
            continue;
        }
        let key = normalized.word.to_ascii_lowercase();
        if seen.insert(key) {
            out.push(normalized);
            if out.len() >= MAX_STUDY_WORDS {
                break;
            }
        }
    }
    out
}

fn read_custom_words() -> Vec<StudyWord> {
    let path = vocabulary_path();
    let Ok(content) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<StudyWord>>(&content)
        .map(normalize_words)
        .unwrap_or_default()
}

#[tauri::command]
pub fn get_custom_vocabulary() -> Vec<StudyWord> {
    read_custom_words()
}

#[tauri::command]
pub fn get_study_status() -> StudyStatus {
    let count = read_custom_words().len();
    StudyStatus {
        custom: count > 0,
        count,
    }
}

#[tauri::command]
pub fn save_custom_vocabulary(
    app: AppHandle,
    words: Vec<StudyWord>,
) -> Result<StudyStatus, String> {
    static NEXT_WRITE: AtomicUsize = AtomicUsize::new(0);
    let normalized = normalize_words(words);
    if normalized.is_empty() {
        return Err("empty vocabulary".to_string());
    }

    let path = vocabulary_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let json = serde_json::to_string_pretty(&normalized).map_err(|err| err.to_string())?;
    let write_id = NEXT_WRITE.fetch_add(1, Ordering::Relaxed);
    let temporary_path = path.with_extension(format!("json.{}.{write_id}.tmp", std::process::id()));
    fs::write(&temporary_path, json)
        .and_then(|()| fs::rename(&temporary_path, &path))
        .map_err(|err| {
            let _ = fs::remove_file(&temporary_path);
            err.to_string()
        })?;

    let status = StudyStatus {
        custom: true,
        count: normalized.len(),
    };
    let _ = app.emit("kuro-study-updated", status.count);
    Ok(status)
}

#[tauri::command]
pub fn clear_custom_vocabulary(app: AppHandle) -> Result<StudyStatus, String> {
    let path = vocabulary_path();
    if let Err(err) = fs::remove_file(&path) {
        if err.kind() != std::io::ErrorKind::NotFound {
            return Err(err.to_string());
        }
    }
    let status = StudyStatus {
        custom: false,
        count: 0,
    };
    let _ = app.emit("kuro-study-updated", status.count);
    Ok(status)
}
