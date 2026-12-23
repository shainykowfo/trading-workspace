use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};

mod updates;

use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{Manager, Url, WebviewWindowBuilder};

/// Своё содержимое: собранное приложение (tauri.localhost) и dev-сервер Vite.
fn is_internal(url: &Url) -> bool {
  matches!(url.scheme(), "tauri" | "ipc" | "about" | "blob" | "data")
    || matches!(url.host_str(), Some("tauri.localhost" | "ipc.localhost" | "localhost" | "127.0.0.1"))
}

/// Внешние http(s)-ссылки — в браузер по умолчанию, не внутри окна журнала.
fn open_external(url: &Url) {
  if matches!(url.scheme(), "http" | "https") {
    let _ = Command::new(if cfg!(target_os = "macos") { "open" } else { "explorer" }).arg(url.as_str()).spawn();
  }
}

/// Показать файл в Проводнике или в Finder. На Windows путь с пробелами нужно передать как `/select,"путь"`:
/// обычный .arg() берёт в кавычки весь аргумент, и Проводник открывает «Документы».
fn reveal(path: &Path) {
  #[cfg(windows)]
  let mut cmd = {
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new("explorer");
    cmd.raw_arg(format!("/select,\"{}\"", path.display()));
    cmd
  };
  #[cfg(not(windows))]
  let mut cmd = {
    let mut cmd = Command::new("open");
    cmd.arg("-R").arg(path);
    cmd
  };
  let _ = cmd.spawn();
}

/// «Загрузки» + имя файла; если такой уже есть — «имя (2).zip», «имя (3).zip»…
fn unique_path(dir: &Path, file_name: &str) -> PathBuf {
  let first = dir.join(file_name);
  if !first.exists() {
    return first;
  }
  let p = Path::new(file_name);
  let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
  let ext = p.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
  (2..)
    .map(|n| dir.join(format!("{stem} ({n}){ext}")))
    .find(|c| !c.exists())
    .unwrap()
}

/// ZIP-бэкап из настроек: тело запроса — байты архива, имя — в заголовке x-file-name.
/// Пишем в «Документы/Trading Journal backups» (blob-загрузки WebView2 теряются)
/// и показываем файл в Проводнике. Возвращаем полный путь.
#[tauri::command]
fn save_zip(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
  let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
    return Err("expected ZIP bytes".into());
  };
  // Только имя файла: без разделителей пути и запрещённых в Windows символов.
  let name: String = request
    .headers()
    .get("x-file-name")
    .and_then(|v| v.to_str().ok())
    .unwrap_or("")
    .chars()
    .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    .collect();
  let name = if name.ends_with(".zip") && !name.starts_with('.') { name } else { "nym-journal.zip".into() };
  let dir = app.path().document_dir().map_err(|e| e.to_string())?.join("Trading Journal backups");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let path = unique_path(&dir, &name);
  std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
  reveal(&path);
  Ok(path.display().to_string())
}

// ---------- автобэкап в приватный GitHub-репо ----------
// Снимок базы (та же раскладка, что ZIP) пишется в локальный клон data-репо,
// каждое изменение — отдельный коммит, push через git с учёткой gh. История git = версии.

/// Личные значения из «Документы/Trading Journal Data/profile.json»: язык, чеклист, теги, правила, репо для бэкапа.
/// Файла может не быть. Обновления приложения его не трогают.
fn load_profile(app: &tauri::AppHandle) -> Option<serde_json::Value> {
  let path = app.path().document_dir().ok()?.join("Trading Journal Data").join("profile.json");
  let text = std::fs::read_to_string(path).ok()?;
  serde_json::from_str::<serde_json::Value>(text.trim_start_matches('\u{feff}')).ok().filter(|v| v.is_object())
}

static REPO: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// owner/name и ничего лишнего: значение уходит в аргументы git и gh.
fn valid_repo(s: &str) -> bool {
  let ok = |p: &str| !p.is_empty() && !p.starts_with(['-', '.']) && p.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
  s.split_once('/').is_some_and(|(o, n)| ok(o) && ok(n))
}

/// owner/name приватного репо для бэкапа (`dataRepo` в profile.json). Пусто — версии хранятся только на этом компьютере.
fn backup_repo() -> &'static str {
  REPO.get().map_or("", String::as_str)
}
/** Приватность репо проверена в этом запуске — до неё ни одного push. */
static REPO_PRIVATE: AtomicBool = AtomicBool::new(false);

/// macOS: у приложения из Finder в PATH нет Homebrew, а /usr/bin/git без Command Line Tools
/// открывает системное окно установки — поэтому сначала проверяем, что git настоящий.
#[cfg(target_os = "macos")]
fn prepare(prog: &str, cmd: &mut Command) -> Result<(), String> {
  static GIT: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
  let path = std::env::var("PATH").unwrap_or_default();
  cmd.env("PATH", format!("/opt/homebrew/bin:/usr/local/bin:{path}"));
  let git = *GIT.get_or_init(|| {
    ["/opt/homebrew/bin/git", "/usr/local/bin/git"].iter().any(|p| Path::new(p).exists())
      || Command::new("xcode-select").arg("-p").output().is_ok_and(|o| o.status.success())
  });
  if prog == "git" && !git {
    return Err("Git is not installed. Run “xcode-select --install” to keep versions of your journal.".into());
  }
  Ok(())
}

#[cfg(not(target_os = "macos"))]
fn prepare(_prog: &str, _cmd: &mut Command) -> Result<(), String> {
  Ok(())
}

#[cfg_attr(not(windows), allow(unused_variables))]
fn hide_console(cmd: &mut Command) {
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: без мигающих консолей
  }
}

fn exec(dir: &Path, prog: &str, args: &[&str]) -> Result<Vec<u8>, String> {
  let mut cmd = Command::new(prog);
  cmd.args(args).current_dir(dir);
  hide_console(&mut cmd);
  prepare(prog, &mut cmd)?;
  let out = cmd.output().map_err(|e| format!("{prog} did not start: {e}"))?;
  if out.status.success() {
    Ok(out.stdout)
  } else {
    Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
  }
}

fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
  exec(dir, "git", args).map(|b| String::from_utf8_lossy(&b).into_owned())
}

fn backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  Ok(app.path().document_dir().map_err(|e| e.to_string())?.join("Trading Journal Data").join("data-repo"))
}

fn ensure_private(dir: &Path) -> Result<(), String> {
  if REPO_PRIVATE.load(Ordering::Relaxed) {
    return Ok(());
  }
  let repo = backup_repo();
  let out = exec(dir, "gh", &["repo", "view", repo, "--json", "visibility", "-q", ".visibility"])?;
  let v = String::from_utf8_lossy(&out).trim().to_string();
  if v != "PRIVATE" {
    return Err(format!("Repo {repo} is not private ({v}), backup stopped."));
  }
  REPO_PRIVATE.store(true, Ordering::Relaxed);
  Ok(())
}

/// Локальный клон data-репо; при первом запуске — git clone (после проверки приватности).
fn ensure_repo(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir = backup_dir(app)?;
  if dir.join(".git").exists() {
    return Ok(dir);
  }
  let parent = dir.parent().ok_or("no folder for the clone")?.to_path_buf();
  std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
  if backup_repo().is_empty() {
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    git(&dir, &["init", "-q", "-b", "main"])?;
    git(&dir, &["config", "core.autocrlf", "false"])?;
    git(&dir, &["config", "user.name", "Trading Workspace"])?;
    git(&dir, &["config", "user.email", "journal@localhost"])?;
    return Ok(dir);
  }
  ensure_private(&parent)?;
  git(&parent, &["clone", "-q", &format!("https://github.com/{}.git", backup_repo()), "data-repo"])?;
  // Байты файлов как есть: без CRLF-конвертации (версия читается обратно приложением).
  git(&dir, &["config", "core.autocrlf", "false"])?;
  Ok(dir)
}

/// Только файлы данных журнала: trades/ missed/ days/ shots/ и settings.json, без «..».
fn data_path(p: &str) -> Result<&str, String> {
  let ok_chars = p.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '.'));
  let ok_root = p == "settings.json" || p == "workspace.json" || ["trades/", "missed/", "days/", "shots/"].iter().any(|r| p.starts_with(r));
  if ok_chars && ok_root && !p.contains("..") && !p.contains("//") && !p.ends_with('/') {
    Ok(p)
  } else {
    Err(format!("invalid path: {p}"))
  }
}

/// Все файлы под root (пути через «/», относительно base).
fn walk(base: &Path, root: &str, out: &mut Vec<String>) {
  let Ok(entries) = std::fs::read_dir(base.join(root)) else { return };
  for e in entries.flatten() {
    let rel = format!("{root}/{}", e.file_name().to_string_lossy());
    if e.path().is_dir() {
      walk(base, &rel, out);
    } else {
      out.push(rel);
    }
  }
}

#[tauri::command]
async fn backup_list_shots(app: tauri::AppHandle) -> Result<Vec<String>, String> {
  let dir = ensure_repo(&app)?;
  let mut out = Vec::new();
  walk(&dir, "shots", &mut out);
  Ok(out)
}

/// Скриншот: тело — байты, путь — в заголовке x-path.
#[tauri::command]
async fn backup_put(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
  let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
    return Err("expected file bytes".into());
  };
  let path = request.headers().get("x-path").and_then(|v| v.to_str().ok()).unwrap_or("");
  let path = data_path(path)?;
  let dir = ensure_repo(&app)?;
  let full = dir.join(path);
  if let Some(p) = full.parent() {
    std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
  }
  std::fs::write(full, bytes).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
struct PullResult {
  ok: bool,
  texts: HashMap<String, String>,
  shots: Vec<String>,
}

/// Правки с других устройств (телефон пишет в тот же репо): догнать origin и отдать текстовые файлы и список скринов.
#[tauri::command]
async fn backup_pull(app: tauri::AppHandle) -> Result<PullResult, String> {
  let dir = ensure_repo(&app)?;
  let mut ok = backup_repo().is_empty() || git(&dir, &["fetch", "-q"]).is_ok();
  if ok {
    let lr = git(&dir, &["rev-list", "--left-right", "--count", "HEAD...@{u}"]).unwrap_or_default();
    let mut n = lr.split_whitespace().map(|s| s.parse::<u32>().unwrap_or(0));
    let (ahead, behind) = (n.next().unwrap_or(0), n.next().unwrap_or(0));
    if behind > 0 {
      // Разошлись (снимок не ушёл офлайн, а телефон успел записать): база — origin,
      // свои правки вернутся из базы приложения следующим снимком.
      let args: &[&str] = if ahead == 0 { &["merge", "-q", "--ff-only", "@{u}"] } else { &["reset", "-q", "--hard", "@{u}"] };
      ok = git(&dir, args).is_ok();
    }
  }
  let mut files = Vec::new();
  for root in ["trades", "missed", "days"] {
    walk(&dir, root, &mut files);
  }
  if dir.join("settings.json").exists() {
    files.push("settings.json".into());
  }
  let mut texts = HashMap::new();
  for p in files {
    if let Ok(t) = std::fs::read_to_string(dir.join(&p)) {
      texts.insert(p, t);
    }
  }
  let mut shots = Vec::new();
  walk(&dir, "shots", &mut shots);
  Ok(PullResult { ok, texts, shots })
}

/// Байты скриншота из репо (пришёл с телефона).
#[tauri::command]
async fn backup_read_shot(app: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
  let dir = ensure_repo(&app)?;
  let bytes = std::fs::read(dir.join(data_path(&path)?)).map_err(|e| e.to_string())?;
  Ok(tauri::ipc::Response::new(bytes))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupPlan {
  texts: HashMap<String, String>,
  keep_shots: Vec<String>,
  message: String,
}

#[derive(serde::Serialize)]
struct BackupResult {
  commit: Option<String>,
  pushed: bool,
  error: Option<String>,
}

/// Записать снимок, удалить файлы данных, которых больше нет, commit (если есть разница) и push.
#[tauri::command]
async fn backup_apply(app: tauri::AppHandle, plan: BackupPlan) -> Result<BackupResult, String> {
  let dir = ensure_repo(&app)?;
  // Разборы коуча (reviews/) пишет Claude Code прямо в репо — подтянуть; офлайн не мешает.
  if !backup_repo().is_empty() {
    let _ = git(&dir, &["pull", "-q", "--ff-only"]);
  }
  for (p, text) in &plan.texts {
    let full = dir.join(data_path(p)?);
    if std::fs::read_to_string(&full).ok().as_deref() == Some(text.as_str()) {
      continue;
    }
    if let Some(parent) = full.parent() {
      std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&full, text).map_err(|e| e.to_string())?;
  }
  let keep: HashSet<&str> = plan.texts.keys().map(|s| s.as_str()).chain(plan.keep_shots.iter().map(|s| s.as_str())).collect();
  let mut existing = Vec::new();
  for root in ["trades", "missed", "days", "shots"] {
    walk(&dir, root, &mut existing);
  }
  for f in ["settings.json", "workspace.json"] {
    if dir.join(f).exists() {
      existing.push(f.into());
    }
  }
  for p in existing.iter().filter(|p| !keep.contains(p.as_str())) {
    let _ = std::fs::remove_file(dir.join(p));
  }
  git(&dir, &["add", "-A"])?;
  let mut commit = None;
  if !git(&dir, &["status", "--porcelain"])?.trim().is_empty() {
    git(&dir, &["commit", "-q", "-m", &plan.message])?;
    commit = Some(git(&dir, &["rev-parse", "HEAD"])?.trim().to_string());
  }
  // Push, в том числе того, что не ушло в прошлый раз (офлайн).
  let ahead = git(&dir, &["rev-list", "--count", "@{u}..HEAD"]).map(|s| s.trim() != "0").unwrap_or(true);
  let (pushed, error) = if backup_repo().is_empty() || !ahead {
    (true, None)
  } else {
    match ensure_private(&dir).and_then(|_| git(&dir, &["push", "-q"])) {
      Ok(_) => (true, None),
      Err(e) => (false, Some(e)),
    }
  };
  Ok(BackupResult { commit, pushed, error })
}

#[derive(serde::Serialize)]
struct BackupCommit {
  hash: String,
  at: String,
  message: String,
}

#[tauri::command]
async fn backup_log(app: tauri::AppHandle) -> Result<Vec<BackupCommit>, String> {
  let dir = ensure_repo(&app)?;
  let out = git(&dir, &["log", "-n", "300", "--format=%H%x1f%cI%x1f%s"])?;
  Ok(
    out
      .lines()
      .filter_map(|l| {
        let mut it = l.split('\u{1f}');
        Some(BackupCommit { hash: it.next()?.into(), at: it.next()?.into(), message: it.next().unwrap_or("").into() })
      })
      .collect(),
  )
}

/// Версия целиком: ZIP с файлами коммита (git archive).
#[tauri::command]
async fn backup_snapshot(app: tauri::AppHandle, hash: String) -> Result<tauri::ipc::Response, String> {
  if !(7..=40).contains(&hash.len()) || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
    return Err("invalid version id".into());
  }
  let dir = ensure_repo(&app)?;
  let bytes = exec(&dir, "git", &["archive", "--format=zip", &hash])?;
  Ok(tauri::ipc::Response::new(bytes))
}

// ---------- входящие ----------
// Внешний скрипт кладёт сделки (JSON) и скрины в Documents/Trading Journal Data/inbox; приложение забирает их само,
// а обработанные файлы переносит в inbox/imported (ошибочные — в inbox/failed), ничего не удаляя.

fn inbox_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().document_dir().map_err(|e| e.to_string())?.join("Trading Journal Data").join("inbox");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

/// Только имя файла в самой папке inbox: без путей и «..».
fn inbox_name(n: &str) -> Result<&str, String> {
  let ok = !n.is_empty()
    && !n.starts_with('.')
    && !n.contains("..")
    && n.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | ' '));
  if ok { Ok(n) } else { Err(format!("invalid name: {n}")) }
}

#[tauri::command]
async fn inbox_list(app: tauri::AppHandle) -> Result<Vec<String>, String> {
  let dir = inbox_dir(&app)?;
  let mut out: Vec<String> = std::fs::read_dir(&dir)
    .map_err(|e| e.to_string())?
    .flatten()
    .filter(|e| e.path().is_file())
    .map(|e| e.file_name().to_string_lossy().into_owned())
    .filter(|n| inbox_name(n).is_ok())
    .collect();
  out.sort();
  Ok(out)
}

#[tauri::command]
async fn inbox_read(app: tauri::AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
  let dir = inbox_dir(&app)?;
  let bytes = std::fs::read(dir.join(inbox_name(&name)?)).map_err(|e| e.to_string())?;
  Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn inbox_done(app: tauri::AppHandle, names: Vec<String>, failed: bool) -> Result<(), String> {
  let dir = inbox_dir(&app)?;
  let to = dir.join(if failed { "failed" } else { "imported" });
  std::fs::create_dir_all(&to).map_err(|e| e.to_string())?;
  let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
  for n in names {
    let n = inbox_name(&n)?.to_string();
    let src = dir.join(&n);
    if src.exists() {
      std::fs::rename(&src, to.join(format!("{stamp}_{n}"))).map_err(|e| e.to_string())?;
    }
  }
  Ok(())
}

// Окно в одной кнопке с закреплённым ярлыком: AppUserModelID процесса = identifier, как у ярлыка из установщика.
// Без этого Windows считает окно другим приложением и рисует на панели задач вторую иконку.
#[cfg(windows)]
fn set_app_id() {
  #[link(name = "shell32")]
  unsafe extern "system" {
    fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
  }
  let id: Vec<u16> = "io.github.shainykowfo.tradingworkspace".encode_utf16().chain(std::iter::once(0)).collect();
  unsafe {
    SetCurrentProcessExplicitAppUserModelID(id.as_ptr());
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  #[cfg(windows)]
  set_app_id();
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![save_zip, backup_list_shots, backup_put, backup_apply, backup_pull, backup_read_shot, backup_log, backup_snapshot, inbox_list, inbox_read, inbox_done, updates::update_status, updates::update_check, updates::update_install])
    .plugin(tauri_plugin_updater::Builder::new().build())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      // Окно создаём здесь (в конфиге create: false), чтобы повесить обработчики
      // ссылок и загрузок: по умолчанию WebView2 в Tauri их молча глотает.
      // Старые сборки ставили service worker: он вечно отдаёт из кэша прежний интерфейс, и обновления не видны.
      // База сделок лежит в другой папке (IndexedDB).
      #[cfg(windows)]
      if let Ok(d) = app.path().app_local_data_dir() {
        let _ = std::fs::remove_dir_all(d.join("EBWebView").join("Default").join("Service Worker"));
      }
      let config = app.config().app.windows[0].clone();
      let profile = load_profile(app.handle());
      let repo = profile.as_ref().and_then(|p| p["dataRepo"].as_str()).filter(|r| valid_repo(r)).unwrap_or("");
      let _ = REPO.set(repo.to_string());
      let init = profile.map_or(String::new(), |p| format!("window.__TW_PROFILE__ = {p};"));
      let downloads = app.path().download_dir().ok();
      WebviewWindowBuilder::from_config(app.handle(), &config)?
        .initialization_script(init)
        .on_navigation(|url| {
          if is_internal(url) {
            true
          } else {
            open_external(url);
            false
          }
        })
        .on_new_window(|url, _features| {
          if !is_internal(&url) {
            open_external(&url);
          }
          NewWindowResponse::Deny
        })
        .on_download(move |_webview, event| {
          match event {
            DownloadEvent::Requested { destination, .. } => {
              let name = destination
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("download")
                .to_string();
              if let Some(dir) = &downloads {
                *destination = unique_path(dir, &name);
              }
            }
            // Файл сохранён — показать его в Проводнике, чтобы было видно, куда он лёг.
            DownloadEvent::Finished { path: Some(path), success: true, .. } => {
              reveal(&path);
            }
            _ => {}
          }
          true
        })
        .build()?;
      updates::start(app.handle());
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event {
        let _ = updates::install(app, false);
      }
    });
}
