use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

const DB_FILENAME: &str = "kinoteka.sqlite3";
const BACKUP_KEEP: usize = 20;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupMeta {
    reason: String,
    created_at: String,
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn file_stamp() -> String {
    Utc::now().format("%Y-%m-%dT%H-%M-%S-%3fZ").to_string()
}

fn source_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap_or(Path::new(env!("CARGO_MANIFEST_DIR")))
        .to_path_buf()
}

fn portable_root() -> Option<PathBuf> {
    std::env::current_exe().ok()?.parent().map(Path::to_path_buf)
}

fn is_cargo_build_output(root: &Path) -> bool {
    let Some(profile) = root.file_name().and_then(|x| x.to_str()) else { return false; };
    if profile != "release" && profile != "debug" { return false; }
    let Some(target) = root.parent() else { return false; };
    if target.file_name().and_then(|x| x.to_str()) != Some("target") { return false; }
    let Some(src_tauri) = target.parent() else { return false; };
    src_tauri.file_name().and_then(|x| x.to_str()) == Some("src-tauri")
}

#[cfg(test)]
std::thread_local! {
    static TEST_ROOT: std::cell::RefCell<Option<PathBuf>> = const { std::cell::RefCell::new(None) };
}

fn root_for_data() -> PathBuf {
    #[cfg(test)]
    if let Some(root) = TEST_ROOT.with(|v| v.borrow().clone()) { return root; }

    if let Some(root) = portable_root() {
        if root.join("data").is_dir() || root.join("seed-data").is_dir() {
            return root;
        }
        if is_cargo_build_output(&root) {
            return source_root();
        }
        return root;
    }
    source_root()
}

fn database_path() -> Result<PathBuf, String> {
    let path = root_for_data().join("data").join(DB_FILENAME);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    Ok(path)
}

fn seed_database_path() -> Option<PathBuf> {
    let seed = root_for_data().join("seed-data").join(DB_FILENAME);
    seed.is_file().then_some(seed)
}

pub fn poster_directory() -> PathBuf { root_for_data().join("posters") }

fn backup_root() -> Result<PathBuf, String> {
    let root = root_for_data().join("data").join("backups");
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root)
}

fn meta_path() -> Result<PathBuf, String> {
    Ok(backup_root()?.join("backup-meta.json"))
}

fn integrity_path(path: &Path) -> Result<bool, String> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    let result: String = db.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    Ok(result.eq_ignore_ascii_case("ok"))
}

fn valid_category(value: Option<&Value>) -> bool {
    matches!(value.and_then(Value::as_str), Some("Фильмы") | Some("Сериалы") | Some("Анимация"))
}

fn valid_year(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => true,
        Some(v) => v.as_i64().map(|year| (1000..=9999).contains(&year)).unwrap_or(false),
    }
}

fn valid_item_rating(value: Option<&Value>) -> bool {
    matches!(value.and_then(Value::as_str), Some("Понравилось") | Some("Нормально") | Some("Не понравилось") | Some("Смотрю") | Some("Запланировано"))
}

// Optional, independent user rating. The legacy `rating` string remains the status.
fn valid_score10(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => true,
        Some(v) => v.as_i64().is_some_and(|score| (1..=10).contains(&score)),
    }
}

fn valid_added_at(value: Option<&Value>) -> bool {
    match value {
        None => true,
        Some(Value::String(s)) => {
            chrono::DateTime::parse_from_rfc3339(s)
                .map(|ts| ts.to_rfc3339_opts(SecondsFormat::Millis, true) == *s)
                .unwrap_or(false)
        },
        _ => false,
    }
}

fn valid_trash_rating(value: Option<&Value>) -> bool {
    valid_item_rating(value) || value.and_then(Value::as_str) == Some("Избранное")
}

fn state_semantics_valid(state: &Value) -> bool {
    let Some(items) = state.get("items").and_then(Value::as_array) else { return false; };
    let Some(favorites) = state.get("favorites").and_then(Value::as_array) else { return false; };
    let Some(trash) = state.get("trash").and_then(Value::as_array) else { return false; };

    let mut item_keys = std::collections::BTreeSet::new();
    for item in items {
        let Some(object) = item.as_object() else { return false; };
        let Some(name) = object.get("name").and_then(Value::as_str) else { return false; };
        if name.trim().is_empty() || !valid_category(object.get("category")) || !valid_year(object.get("year")) || !valid_item_rating(object.get("rating")) || !valid_score10(object.get("score10")) || !valid_added_at(object.get("addedAt")) {
            return false;
        }
        let category = object.get("category").and_then(Value::as_str).unwrap_or_default();
        let year = object.get("year").and_then(Value::as_i64).map(|v| v.to_string()).unwrap_or_default();
        item_keys.insert(format!("{}::{}::{}", category, name, year));
    }

    let mut favorite_keys = std::collections::BTreeSet::new();
    for favorite in favorites {
        let Some(key) = favorite.as_str() else { return false; };
        if key.trim().is_empty() || !item_keys.contains(key) || !favorite_keys.insert(key.to_string()) {
            return false;
        }
    }

    for entry in trash {
        let Some(object) = entry.as_object() else { return false; };
        let name = object.get("game").or_else(|| object.get("name")).and_then(Value::as_str).unwrap_or_default();
        if name.trim().is_empty()
            || object.get("id").and_then(Value::as_i64).map(|id| id > 0) != Some(true)
            || !valid_category(object.get("category"))
            || !valid_year(object.get("year"))
            || !valid_trash_rating(object.get("rating")) || !valid_score10(object.get("score10"))
            || !matches!(object.get("favorite"), Some(Value::Bool(_))) || !valid_added_at(object.get("addedAt")) {
            return false;
        }
    }
    true
}

// HF58: 13 active sorts. Accept legacy random UI only while it is migrated on load.
const VALID_UI_SORTS: [&str; 13] = ["game-asc", "game-desc", "year-desc", "year-asc", "score-desc", "score-asc", "added-desc", "added-asc", "status", "category", "favorite-first", "score-missing", "poster-missing"];

fn ui_semantics_valid(ui: &Value) -> bool {
    let Some(object) = ui.as_object() else { return false; };
    for key in ["search", "sort", "quickFilter", "mediaCategory", "mediaYear"] {
        if !object.get(key).map(Value::is_string).unwrap_or(false) { return false; }
    }
    object.get("sort").and_then(Value::as_str)
        .map(|sort| VALID_UI_SORTS.contains(&sort) || sort == "random").unwrap_or(false)
        && matches!(object.get("mediaCategory").and_then(Value::as_str), Some("Все") | Some("Фильмы") | Some("Сериалы") | Some("Анимация"))
}

fn schema_and_payload_valid(path: &Path) -> Result<bool, String> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    for table in ["state", "ui_state"] {
        let exists: Option<String> = db.query_row(
            "SELECT name FROM sqlite_master WHERE type='table' AND name=?1",
            params![table],
            |r| r.get(0),
        ).ok();
        if exists.is_none() { return Ok(false); }
    }
    if !matches!(db.query_row("SELECT revision FROM state WHERE id=1", [], |r| r.get::<_, i64>(0)), Ok(0..)) {
        return Ok(false);
    }
    let raw: String = match db.query_row("SELECT payload FROM state WHERE id=1", [], |r| r.get(0)) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    let state: Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    if !state.is_object()
        || state.get("app").and_then(Value::as_str) != Some("Кинотека")
        || state.get("formatVersion").and_then(Value::as_i64) != Some(1)
        || !state_semantics_valid(&state) {
        return Ok(false);
    }
    let ui_raw: String = match db.query_row("SELECT payload FROM ui_state WHERE id=1", [], |r| r.get(0)) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    let ui: Value = match serde_json::from_str(&ui_raw) {
        Ok(v) => v,
        Err(_) => return Ok(false),
    };
    Ok(ui_semantics_valid(&ui))
}

fn database_valid(path: &Path) -> bool {
    integrity_path(path).unwrap_or(false) && schema_and_payload_valid(path).unwrap_or(false)
}

fn has_active_wal(path: &Path) -> bool {
    let mut wal = path.as_os_str().to_owned();
    wal.push("-wal");
    match fs::metadata(wal) {
        Ok(meta) => meta.len() > 0,
        Err(e) => e.kind() != std::io::ErrorKind::NotFound,
    }
}

fn checkpoint(path: &Path) -> Result<(), String> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").map_err(|e| e.to_string())?;
    drop(db);
    if has_active_wal(path) {
        return Err(format!("SQLite WAL всё ещё активен: {}", path.display()));
    }
    Ok(())
}

fn backup_name(name: &str) -> bool {
    let Some(stamp) = name.strip_prefix("kinoteka_").and_then(|s| s.strip_suffix(".sqlite3")) else {
        return false;
    };
    let (date, index) = stamp.split_once('_').unwrap_or((stamp, "0"));
    index.parse::<usize>().is_ok() && index.bytes().all(|c| c.is_ascii_digit())
        && date.len() == 24
        && date.bytes().enumerate().all(|(i, c)| match i {
            4 | 7 | 13 | 16 | 19 => c == b'-',
            10 => c == b'T',
            23 => c == b'Z',
            _ => c.is_ascii_digit(),
        })
}

fn read_catalog() -> Result<BTreeMap<String, BackupMeta>, String> {
    let text = match fs::read_to_string(meta_path()?) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(BTreeMap::new()),
        Err(e) => return Err(e.to_string()),
    };
    let mut catalog: BTreeMap<String, BackupMeta> = serde_json::from_str(&text)
        .map_err(|e| format!("Не удалось прочитать список резервных копий: {e}"))?;
    catalog.retain(|name, _| backup_name(name));
    Ok(catalog)
}

fn replace_file_cross_platform(tmp: &Path, target: &Path) -> Result<(), String> {
    if !target.exists() {
        return fs::rename(tmp, target).map_err(|e| e.to_string());
    }
    let old = target.with_file_name(format!(
        ".{}.old-{}-{}",
        target.file_name().and_then(|x| x.to_str()).unwrap_or("kinoteka"),
        std::process::id(),
        Utc::now().timestamp_millis()
    ));
    fs::rename(target, &old).map_err(|e| e.to_string())?;
    match fs::rename(tmp, target) {
        Ok(()) => {
            let _ = fs::remove_file(&old);
            Ok(())
        }
        Err(error) => {
            let _ = fs::rename(&old, target);
            Err(error.to_string())
        }
    }
}

fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_file_name(format!(
        ".{}.tmp-{}-{}",
        path.file_name().and_then(|x| x.to_str()).unwrap_or("kinoteka"),
        std::process::id(),
        Utc::now().timestamp_millis()
    ));
    let mut file = OpenOptions::new().create_new(true).write(true).open(&tmp).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        file.write_all(bytes).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        replace_file_cross_platform(&tmp, path)
    })();
    if result.is_err() { let _ = fs::remove_file(&tmp); }
    result
}

fn write_catalog(catalog: &BTreeMap<String, BackupMeta>) -> Result<(), String> {
    let data = serde_json::to_vec_pretty(catalog).map_err(|e| e.to_string())?;
    write_bytes_atomic(&meta_path()?, &data)
}

fn copy_verified(source: &Path, target: &Path) -> Result<(), String> {
    if has_active_wal(source) {
        return Err(format!("Нельзя копировать SQLite с активным WAL: {}", source.display()));
    }
    if !database_valid(source) {
        return Err(format!("SQLite Кинотеки не прошла проверку: {}", source.display()));
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let input = fs::File::open(source).map_err(|e| e.to_string())?;
    write_new_database(input, target)
}

fn write_new_database(mut input: impl std::io::Read, target: &Path) -> Result<(), String> {
    let mut output = OpenOptions::new().create_new(true).write(true).open(target)
        .map_err(|e| e.to_string())?;
    let written = std::io::copy(&mut input, &mut output).and_then(|_| output.sync_all());
    drop(output);
    if let Err(error) = written {
        let _ = fs::remove_file(target);
        return Err(error.to_string());
    }
    if !database_valid(target) {
        let _ = fs::remove_file(target);
        return Err("Созданная копия SQLite не прошла повторную проверку.".into());
    }
    Ok(())
}

fn create_backup(reason: &str) -> Result<(), String> {
    let source = database_path()?;
    if !source.is_file() { return Err("Рабочая база недоступна.".into()); }
    checkpoint(&source)?;
    // copy_verified checks both source and destination.
    let mut catalog = read_catalog()?;
    let root = backup_root()?;
    let mut name = format!("kinoteka_{}.sqlite3", file_stamp());
    let mut index = 1usize;
    while root.join(&name).try_exists().map_err(|e| e.to_string())? {
        name = format!("kinoteka_{}_{}.sqlite3", file_stamp(), index);
        index += 1;
    }
    copy_verified(&source, &root.join(&name))?;

    catalog.insert(name.clone(), BackupMeta { reason: reason.to_string(), created_at: now_iso() });
    let mut items: Vec<(String, BackupMeta)> = catalog.iter().map(|(k,v)|(k.clone(),v.clone())).collect();
    items.sort_by(|a,b| b.1.created_at.cmp(&a.1.created_at));
    for (old, _) in items.into_iter().skip(BACKUP_KEEP) {
        match fs::remove_file(root.join(&old)) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(_) => continue,
        }
        catalog.remove(&old);
    }
    write_catalog(&catalog)
}

fn latest_valid_backup() -> Result<Option<PathBuf>, String> {
    let root = backup_root()?;
    let mut files: Vec<PathBuf> = fs::read_dir(&root).map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?.into_iter()
        .map(|e| e.path())
        .filter(|p| p.file_name().and_then(|x| x.to_str()).is_some_and(backup_name))
        .collect();
    files.sort_by(|a,b| b.file_name().cmp(&a.file_name()));
    let had_backups = !files.is_empty() || meta_path()?.try_exists().map_err(|e| e.to_string())?;
    for path in files {
        if !has_active_wal(&path) && database_valid(&path) {
            return Ok(Some(path));
        }
    }
    if had_backups {
        return Err("Резервные копии не прошли проверку. Пустая база не создана.".into());
    }
    Ok(None)
}

fn replace_live_from(source: &Path) -> Result<(), String> {
    let target = database_path()?;
    // copy_verified uses create_new, including when a file appears during recovery.
    copy_verified(source, &target)
}

fn ensure_auto_vacuum() -> Result<(), String> {
    let path = database_path()?;
    if !path.is_file() { return Err("База недоступна.".into()); }
    let db = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| e.to_string())?;
    let mode: i64 = db.query_row("PRAGMA auto_vacuum", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    if mode != 1 {
        db.execute_batch("PRAGMA journal_mode=DELETE; PRAGMA auto_vacuum=FULL; VACUUM; PRAGMA optimize;")
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn ensure_database() -> Result<(), String> {
    let live = database_path()?;
    if live.try_exists().map_err(|e| e.to_string())? {
        if !database_valid(&live) {
            return Err("База недоступна или не прошла проверку. Автозамена отключена. Закройте другие программы и сохраните копию папки data перед восстановлением.".into());
        }
        checkpoint(&live)?;
        let _ = ensure_auto_vacuum();
        return Ok(());
    }
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut path = live.as_os_str().to_owned();
        path.push(suffix);
        if Path::new(&path).try_exists().map_err(|e| e.to_string())? {
            return Err("Остались файлы журнала SQLite. Автовосстановление остановлено.".into());
        }
    }

    if let Some(backup) = latest_valid_backup()? {
        replace_live_from(&backup)?;
        let _ = ensure_auto_vacuum();
        return Ok(());
    }
    if let Some(seed) = seed_database_path() {
        replace_live_from(&seed)?;
        let _ = ensure_auto_vacuum();
        return Ok(());
    }
    // A standalone EXE can bootstrap only after recovery checks have passed.
    let template = include_bytes!("../../seed-data/kinoteka.sqlite3");
    write_new_database(&template[..], &live)
        .map_err(|e| format!("Не удалось создать базу {}. Проверьте права на запись. {e}", live.display()))
}

fn open_readonly() -> Result<Connection, String> {
    let db = Connection::open_with_flags(database_path()?, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA busy_timeout=5000;").map_err(|e| e.to_string())?;
    Ok(db)
}

fn open_rw() -> Result<Connection, String> {
    let db = Connection::open_with_flags(database_path()?, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;").map_err(|e| e.to_string())?;
    Ok(db)
}

pub fn persist_movies(state_raw: &str, ui_raw: Option<&str>, reason: &str, expected_revision: i64) -> Result<(), String> {
    let mut state: Value = serde_json::from_str(state_raw).map_err(|_| "Некорректное состояние Кинотеки.".to_string())?;
    if !state.is_object()
        || state.get("app").and_then(Value::as_str) != Some("Кинотека")
        || state.get("formatVersion").and_then(Value::as_i64) != Some(1)
        || !state_semantics_valid(&state) {
        return Err("Некорректное состояние Кинотеки.".into());
    }

    let ui_value = if let Some(raw) = ui_raw {
        let value: Value = serde_json::from_str(raw).map_err(|_| "Некорректные настройки интерфейса.".to_string())?;
        if !ui_semantics_valid(&value) { return Err("Некорректные настройки интерфейса.".into()); }
        Some(value)
    } else {
        state.get("uiState").cloned().filter(ui_semantics_valid)
    };
    if let Some(object) = state.as_object_mut() { object.remove("uiState"); }
    let payload = serde_json::to_string(&state).map_err(|e| e.to_string())?;

    // A stale client must not rotate healthy backups on repeated retries.
    let current: i64 = open_readonly()?.query_row(
        "SELECT revision FROM state WHERE id=1", [], |row| row.get(0)
    ).map_err(|e| e.to_string())?;
    if current != expected_revision {
        return Err("Коллекция изменилась. Перезапустите Кинотеку перед сохранением.".into());
    }
    create_backup(reason)?;
    let mut db = open_rw()?;
    db.execute_batch("PRAGMA journal_mode=DELETE;").map_err(|e| e.to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let revision = expected_revision.checked_add(1).ok_or("Превышен предел ревизий.")?;
    let changed = tx.execute(
        "UPDATE state SET revision=?1,updated_at=?2,payload=?3 WHERE id=1 AND revision=?4",
        params![revision, now_iso(), payload, expected_revision],
    ).map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err("Коллекция изменилась. Перезапустите Кинотеку перед сохранением.".into());
    }
    if let Some(ui) = ui_value {
        tx.execute(
            "INSERT INTO ui_state(id,updated_at,payload) VALUES(1,?1,?2) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload",
            params![now_iso(), serde_json::to_string(&ui).map_err(|e|e.to_string())?],
        ).map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn persist_ui(ui_raw: &str) -> Result<(), String> {
    let ui: Value = serde_json::from_str(ui_raw).map_err(|_| "Некорректные настройки интерфейса.".to_string())?;
    if !ui_semantics_valid(&ui) { return Err("Некорректные настройки интерфейса.".into()); }
    let db = open_rw()?;
    db.execute(
        "INSERT INTO ui_state(id,updated_at,payload) VALUES(1,?1,?2) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload",
        params![now_iso(), serde_json::to_string(&ui).map_err(|e|e.to_string())?],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn read_state() -> Result<Value, String> {
    let db = open_readonly()?;
    let (state, revision, ui): (String, i64, String) = db.query_row(
        "SELECT s.payload, s.revision, u.payload FROM state s JOIN ui_state u ON u.id=s.id WHERE s.id=1",
        [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))
    ).map_err(|e| e.to_string())?;
    Ok(json!({"state": state, "ui": ui, "revision":revision.to_string()}))
}

#[cfg(test)]
mod ui_sort_validation_hf57 {
    use super::{ui_semantics_valid, VALID_UI_SORTS};
    use serde_json::{json, Value};

    #[test]
    fn only_generated_backup_names_are_eligible() {
        let name = "kinoteka_2026-12-19T13-14-15-123Z.sqlite3";
        assert!(super::backup_name(name));
        assert!(super::backup_name("kinoteka_2026-12-19T13-14-15-123Z_2.sqlite3"));
        for invalid in ["kinoteka.sqlite3", "../kinoteka.sqlite3", "kinoteka_../data.sqlite3", "other.sqlite3"] {
            assert!(!super::backup_name(invalid));
        }
    }

    fn ui_for(sort: &str) -> Value {
        json!({"search":"", "sort":sort, "quickFilter":"",
               "mediaCategory":"Все", "mediaYear":"",
               "viewMode":"cards", "shuffleSeed":73129})
    }

    #[test]
    fn all_thirteen_sort_options_can_be_saved_to_sqlite() {
        assert_eq!(VALID_UI_SORTS.len(), 13);
        for value in VALID_UI_SORTS {
            assert!(ui_semantics_valid(&ui_for(value)), "rejected sort: {value}");
        }
    }

    #[test]
    fn legacy_random_ui_does_not_invalidate_an_existing_database() {
        assert!(ui_semantics_valid(&ui_for("random")));
    }

    #[test]
    fn unexpected_or_invalid_ui_is_rejected() {
        assert!(!ui_semantics_valid(&ui_for("not-a-sort")));
        assert!(!ui_semantics_valid(&ui_for("")));
        let mut ui = ui_for("game-asc");
        ui["mediaCategory"] = json!("Неизвестное");
        assert!(!ui_semantics_valid(&ui));
        let mut ui = ui_for("random");
        ui["search"] = json!(123);
        assert!(!ui_semantics_valid(&ui));
    }
}

#[cfg(test)]
mod persistence_hf61 {
    use super::*;

    struct Scratch(PathBuf);
    impl Drop for Scratch {
        fn drop(&mut self) {
            TEST_ROOT.with(|root| *root.borrow_mut() = None);
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn standalone_first_start_and_reopen() {
        let path = std::env::temp_dir().join(format!("kino-first-{}-{}", std::process::id(), file_stamp()));
        fs::create_dir(&path).unwrap();
        let _scratch = Scratch(path.clone());
        TEST_ROOT.with(|root| *root.borrow_mut() = Some(path.clone()));
        ensure_database().unwrap();
        let live = database_path().unwrap();
        assert!(database_valid(&live));
        let db = Connection::open(&live).unwrap();
        let raw: String = db.query_row("SELECT payload FROM state WHERE id=1", [], |r| r.get(0)).unwrap();
        drop(db);
        let mut state: Value = serde_json::from_str(&raw).unwrap();
        for key in ["items", "favorites", "trash"] { assert_eq!(state[key], json!([])); }
        state["items"] = json!([{"name":"Тест","category":"Фильмы","rating":"Нормально"}]);
        persist_movies(&state.to_string(), None, "test", 0).unwrap();
        ensure_database().unwrap();
        assert_eq!(read_state().unwrap()["revision"], "1");
        assert!(write_new_database(&b"invalid"[..], &live).is_err());
        assert!(database_valid(&live));
    }

    #[test]
    fn isolated_recovery_and_revision() {
        let path = std::env::temp_dir().join(format!("kinoteka-test-{}-{}", std::process::id(), file_stamp()));
        fs::create_dir(&path).unwrap();
        let _scratch = Scratch(path.clone());
        TEST_ROOT.with(|root| *root.borrow_mut() = Some(path.clone()));
        let seed = path.join("seed-data");
        fs::create_dir(&seed).unwrap();
        let db = Connection::open(seed.join(DB_FILENAME)).unwrap();
        db.execute_batch("PRAGMA auto_vacuum=FULL;
            CREATE TABLE state(id INTEGER PRIMARY KEY,revision INTEGER,updated_at TEXT,payload TEXT);
            CREATE TABLE ui_state(id INTEGER PRIMARY KEY,updated_at TEXT,payload TEXT);").unwrap();
        let empty = json!({"app":"Кинотека","formatVersion":1,"items":[],"favorites":[],"trash":[]});
        let ui = json!({"search":"","sort":"game-asc","quickFilter":"","mediaCategory":"Все","mediaYear":""});
        db.execute("INSERT INTO state VALUES(1,0,NULL,?1)", params![empty.to_string()]).unwrap();
        db.execute("INSERT INTO ui_state VALUES(1,NULL,?1)", params![ui.to_string()]).unwrap();
        drop(db);
        ensure_database().unwrap();
        let live = database_path().unwrap();
        let mut next = empty.clone();
        next["items"] = json!([{"name":"Тест","category":"Фильмы","rating":"Нормально"}]);
        persist_movies(&next.to_string(), None, "test", 0).unwrap();
        assert!(persist_movies(&empty.to_string(), None, "stale", 0).is_err());
        assert_eq!(read_state().unwrap()["revision"], "1");
        assert_eq!(read_catalog().unwrap().len(), 1);
        assert!(replace_live_from(&seed.join(DB_FILENAME)).is_err());
        assert_eq!(read_state().unwrap()["revision"], "1");
        fs::write(&live, b"invalid").unwrap();
        assert!(ensure_database().is_err());
        assert_eq!(fs::read(&live).unwrap().as_slice(), b"invalid");
        fs::remove_file(&live).unwrap();
        let journal = live.with_file_name("kinoteka.sqlite3-journal");
        fs::write(&journal, b"pending").unwrap();
        assert!(ensure_database().is_err());
        fs::remove_file(journal).unwrap();
        ensure_database().unwrap();
        assert!(database_valid(&live));
    }
}
