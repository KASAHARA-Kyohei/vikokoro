mod workspace_repo;
use workspace_repo::{
    load_workspace_from_disk, save_workspace_to_disk, Workspace, WorkspaceLoadResult,
};

#[tauri::command]
fn load_workspace(app: tauri::AppHandle) -> Result<WorkspaceLoadResult, String> {
    load_workspace_from_disk(&app)
}

#[tauri::command]
fn save_workspace(app: tauri::AppHandle, workspace: Workspace) -> Result<(), String> {
    save_workspace_to_disk(&app, workspace)
}

#[tauri::command]
async fn export_markdown(filename: String, contents: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = rfd::FileDialog::new()
            .add_filter("Markdown", &["md"])
            .set_file_name(filename)
            .save_file();
        if let Some(path) = path {
            if !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            {
                return Err("Expected .md extension".to_string());
            }
            std::fs::write(path, contents).map_err(|err| err.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|err| err.to_string())?
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            export_markdown,
            load_workspace,
            save_workspace
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
