use std::fs;
use std::io::{BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{Emitter, Manager};

struct FlashState {
    child: Arc<Mutex<Option<Child>>>,
}

fn get_storage_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("无法创建数据目录: {}", e))?;
    }
    Ok(dir.join("workbench_store.json"))
}

fn resolve_stc8prog_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("bin").join("stc8prog");
        if bundled.exists() {
            return Ok(bundled);
        }
    }
    let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("bin")
        .join("stc8prog");
    if dev_path.exists() {
        return Ok(dev_path);
    }
    Err("未找到 stc8prog 烧录引擎，请确认 src-tauri/bin/stc8prog 存在".to_string())
}

#[tauri::command]
fn load_store(app: tauri::AppHandle) -> Result<String, String> {
    let path = get_storage_path(&app)?;
    if !path.exists() {
        return Ok("{}".to_string());
    }
    fs::read_to_string(&path).map_err(|e| format!("读取本地数据失败: {}", e))
}

#[tauri::command]
fn save_store(app: tauri::AppHandle, data: String) -> Result<(), String> {
    let path = get_storage_path(&app)?;
    fs::write(&path, data).map_err(|e| format!("保存本地数据失败: {}", e))
}

#[tauri::command]
fn save_file_with_dialog(default_name: String, data: Vec<u8>) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    let path_str = {
        let script = r#"on run argv
    set defaultName to item 1 of argv
    set targetFile to choose file name with prompt "选择保存位置" default name defaultName
    return POSIX path of targetFile
end run"#;

        let output = Command::new("osascript")
            .args(["-e", script, "--", &default_name])
            .output()
            .map_err(|e| format!("打开保存对话框失败: {}", e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            if stderr.contains("-128") || stderr.contains("User canceled") {
                return Ok(None);
            }
            return Err(format!("选择保存位置失败: {}", stderr.trim()));
        }

        String::from_utf8_lossy(&output.stdout).trim().to_string()
    };

    #[cfg(target_os = "windows")]
    let path_str = {
        let safe_name = default_name.replace('\'', "''");
        let ps_script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $dlg = New-Object System.Windows.Forms.SaveFileDialog; \
             $dlg.FileName = '{}'; \
             $dlg.Filter = 'Excel 文件 (*.xlsx)|*.xlsx|所有文件 (*.*)|*.*'; \
             if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $dlg.FileName }}",
            safe_name
        );
        let output = Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps_script])
            .output()
            .map_err(|e| format!("打开保存对话框失败: {}", e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("选择保存位置失败: {}", stderr.trim()));
        }

        String::from_utf8_lossy(&output.stdout).trim().to_string()
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let path_str: String = {
        let _ = &default_name;
        let _ = &data;
        return Err("当前系统暂不支持原生保存对话框".to_string());
    };

    if path_str.is_empty() {
        return Ok(None);
    }

    let mut final_path = path_str;
    if !final_path.to_lowercase().ends_with(".xlsx") {
        final_path.push_str(".xlsx");
    }

    fs::write(&final_path, data).map_err(|e| format!("写入文件失败: {}", e))?;
    Ok(Some(final_path))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("仅支持打开 http/https 链接".to_string());
    }
    #[cfg(target_os = "macos")]
    let status = Command::new("open")
        .arg(trimmed)
        .status()
        .map_err(|e| format!("打开外部链接失败: {}", e))?;

    #[cfg(target_os = "windows")]
    let status = Command::new("cmd")
        .args(["/C", "start", "", trimmed])
        .status()
        .map_err(|e| format!("打开外部链接失败: {}", e))?;

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let status = Command::new("xdg-open")
        .arg(trimmed)
        .status()
        .map_err(|e| format!("打开外部链接失败: {}", e))?;

    if !status.success() {
        return Err("系统未能打开该链接".to_string());
    }
    Ok(())
}

#[tauri::command]
fn fetch_lcsc_detail(product_code: String) -> Result<String, String> {
    let code = product_code.trim().to_uppercase();
    if !code.starts_with('C') || !code[1..].chars().all(|c| c.is_ascii_digit()) {
        return Err("无效的立创商品编号".to_string());
    }
    let url = format!(
        "https://wmsc.lcsc.com/ftps/wm/product/detail?productCode={}",
        code
    );
    let output = Command::new("curl")
        .args(["-sS", "-m", "8", "-A", "Mozilla/5.0", &url])
        .output()
        .map_err(|e| format!("调用 curl 失败: {}", e))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    String::from_utf8(output.stdout).map_err(|e| format!("解析响应编码失败: {}", e))
}

#[tauri::command]
fn search_lcsc_by_keyword(keyword: String) -> Result<String, String> {
    let q = keyword.trim();
    if q.is_empty() {
        return Err("搜索关键词不能为空".to_string());
    }
    let encoded: String = q
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            b' ' => "+".to_string(),
            _ => format!("%{:02X}", b),
        })
        .collect();
    let url = format!("https://jlcsearch.tscircuit.com/api/search?q={}", encoded);
    let output = Command::new("curl")
        .args(["-sS", "-m", "8", "-A", "Mozilla/5.0", &url])
        .output()
        .map_err(|e| format!("调用 curl 失败: {}", e))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    String::from_utf8(output.stdout).map_err(|e| format!("解析响应编码失败: {}", e))
}

#[tauri::command]
fn list_serial_ports() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "[System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object",
            ])
            .output()
            .map_err(|e| format!("读取串口列表失败: {}", e))?;
        let text = String::from_utf8_lossy(&output.stdout);
        let ports: Vec<String> = text
            .lines()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        return Ok(ports);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let mut ports: Vec<String> = Vec::new();
        let entries = fs::read_dir("/dev").map_err(|e| format!("读取串口列表失败: {}", e))?;
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("cu.") {
                continue;
            }
            if name.contains("Bluetooth") || name.contains("debug-console") {
                continue;
            }
            ports.push(format!("/dev/{}", name));
        }
        ports.sort_by(|a, b| {
            let a_usb = a.contains("usb") || a.contains("wch") || a.contains("SLAB");
            let b_usb = b.contains("usb") || b.contains("wch") || b.contains("SLAB");
            b_usb.cmp(&a_usb).then_with(|| a.cmp(b))
        });
        Ok(ports)
    }
}

/// 应用私有的 stcgal 虚拟环境目录（一键安装时创建）
fn stcgal_venv_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {}", e))?;
    Ok(dir.join("stcgal-venv"))
}

/// 查找 stcgal：优先应用私有 venv，其次常见安装位置和 PATH
fn resolve_stcgal_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(venv) = stcgal_venv_dir(app) {
        candidates.push(venv.join("bin").join("stcgal"));
    }
    if let Some(home) = std::env::var_os("HOME") {
        let home = PathBuf::from(home);
        candidates.push(home.join(".local/bin/stcgal"));
    }
    candidates.push(PathBuf::from("/opt/homebrew/bin/stcgal"));
    candidates.push(PathBuf::from("/usr/local/bin/stcgal"));
    if let Some(paths) = std::env::var_os("PATH") {
        for p in std::env::split_paths(&paths) {
            candidates.push(p.join("stcgal"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn resolve_python3() -> Option<PathBuf> {
    [
        "/opt/homebrew/bin/python3",
        "/usr/local/bin/python3",
        "/usr/bin/python3",
    ]
    .iter()
    .map(PathBuf::from)
    .find(|p| p.is_file())
}

/// 按 \n 或 \r 切分输出（stcgal 进度条用 \r 刷新），逐行推送到前端
fn stream_output<R: Read + Send + 'static>(reader: R, app: tauri::AppHandle, stream: &'static str) {
    thread::spawn(move || {
        let mut reader = BufReader::new(reader);
        let mut buf: Vec<u8> = Vec::new();
        let mut byte = [0u8; 1];
        let flush = |buf: &mut Vec<u8>| {
            if !buf.is_empty() {
                let line = String::from_utf8_lossy(buf).trim_end().to_string();
                if !line.is_empty() {
                    let _ = app.emit(
                        "flash-log",
                        serde_json::json!({ "stream": stream, "line": line }),
                    );
                }
                buf.clear();
            }
        };
        loop {
            match reader.read(&mut byte) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    if byte[0] == b'\n' || byte[0] == b'\r' {
                        flush(&mut buf);
                    } else {
                        buf.push(byte[0]);
                    }
                }
            }
        }
        flush(&mut buf);
    });
}

/// 启动子进程，推送 stdout/stderr 日志，结束时发送 flash-done
fn spawn_streaming(
    app: &tauri::AppHandle,
    state: &tauri::State<FlashState>,
    mut cmd: Command,
    engine: &str,
) -> Result<(), String> {
    {
        let mut guard = state.child.lock().map_err(|e| e.to_string())?;
        if let Some(mut prev) = guard.take() {
            let _ = prev.kill();
            let _ = prev.wait();
        }
    }

    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 {} 失败: {}", engine, e))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    {
        let mut guard = state.child.lock().map_err(|e| e.to_string())?;
        *guard = Some(child);
    }

    if let Some(out) = stdout {
        stream_output(out, app.clone(), "stdout");
    }
    if let Some(err) = stderr {
        stream_output(err, app.clone(), "stderr");
    }

    let child_arc = Arc::clone(&state.child);
    let app_done = app.clone();
    thread::spawn(move || {
        loop {
            thread::sleep(std::time::Duration::from_millis(80));
            let mut guard = match child_arc.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            if let Some(child_ref) = guard.as_mut() {
                match child_ref.try_wait() {
                    Ok(Some(status)) => {
                        let code = status.code().unwrap_or(-1);
                        let success = status.success();
                        *guard = None;
                        let _ = app_done.emit(
                            "flash-done",
                            serde_json::json!({
                                "success": success,
                                "code": code,
                                "message": if success { "操作完成" } else { "操作未完成或已取消" }
                            }),
                        );
                        break;
                    }
                    Ok(None) => {}
                    Err(e) => {
                        *guard = None;
                        let _ = app_done.emit(
                            "flash-done",
                            serde_json::json!({
                                "success": false,
                                "code": -1,
                                "message": format!("等待进程出错: {}", e)
                            }),
                        );
                        break;
                    }
                }
            } else {
                let _ = app_done.emit(
                    "flash-done",
                    serde_json::json!({
                        "success": false,
                        "code": -1,
                        "message": "已取消操作"
                    }),
                );
                break;
            }
        }
    });

    Ok(())
}

fn write_temp_hex(app: &tauri::AppHandle, content: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取数据目录: {}", e))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("创建目录失败: {}", e))?;
    }
    let hex_path = dir.join("flash_target.hex");
    fs::write(&hex_path, content).map_err(|e| format!("写入临时固件失败: {}", e))?;
    Ok(hex_path)
}

/// 返回 stcgal 路径；未安装时返回 None
#[tauri::command]
fn stcgal_status(app: tauri::AppHandle) -> Option<String> {
    resolve_stcgal_path(&app).map(|p| p.to_string_lossy().to_string())
}

/// 在应用数据目录创建 venv 并安装 stcgal，日志走 flash-log / flash-done
#[tauri::command]
fn install_stcgal(app: tauri::AppHandle, state: tauri::State<FlashState>) -> Result<(), String> {
    let python = resolve_python3()
        .ok_or_else(|| "未找到 python3，请先安装 Python 3（例如 brew install python）".to_string())?;
    let venv = stcgal_venv_dir(&app)?;
    if let Some(parent) = venv.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
    }
    let mut cmd = Command::new("/bin/sh");
    cmd.arg("-c")
        .arg(r#""$0" -m venv "$1" && "$1/bin/pip" install --disable-pip-version-check stcgal"#)
        .arg(&python)
        .arg(&venv)
        .env("PYTHONUNBUFFERED", "1");
    spawn_streaming(&app, &state, cmd, "stcgal 安装")
}

#[tauri::command]
fn cancel_stc_task(state: tauri::State<FlashState>) -> Result<(), String> {
    let mut guard = state.child.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}

/// action:
///   info / erase / flash —— 默认用 stc8prog
///   flash 且 reset_pin 为 "io"/"rst" —— 用 stcgal 烧录并写入复位脚选项
///   options —— 用 stcgal 读取芯片硬件选项（不烧录）
/// irc_freq: 目标 IRC 频率 (Hz)，None 表示保持芯片当前频率
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn run_stc_task(
    app: tauri::AppHandle,
    state: tauri::State<FlashState>,
    port: String,
    baud: u32,
    action: String,
    hex_content: Option<String>,
    irc_freq: Option<u32>,
    reset_pin: Option<String>,
    protocol: Option<String>,
) -> Result<(), String> {
    if port.trim().is_empty() {
        return Err("请先选择串口设备".to_string());
    }

    let reset_pin_value = match reset_pin.as_deref() {
        None | Some("") | Some("keep") => None,
        Some("io") => Some(false),
        Some("rst") => Some(true),
        Some(other) => return Err(format!("未知的复位脚设置: {}", other)),
    };
    let use_stcgal = action == "options" || (action == "flash" && reset_pin_value.is_some());

    if use_stcgal {
        let stcgal = resolve_stcgal_path(&app).ok_or_else(|| {
            "未安装 stcgal：设置复位脚选项需要 stcgal，请先点击“安装 stcgal”".to_string()
        })?;
        let mut cmd = Command::new(&stcgal);
        cmd.env("PYTHONUNBUFFERED", "1");
        cmd.arg("-P")
            .arg(protocol.as_deref().unwrap_or("auto"))
            .arg("-p")
            .arg(&port)
            .arg("-b")
            .arg(baud.to_string());
        if action == "flash" {
            let content =
                hex_content.ok_or_else(|| "请先选择要烧录的 .hex 固件文件".to_string())?;
            if let Some(v) = reset_pin_value {
                cmd.arg("-o").arg(format!("reset_pin_enabled={}", v));
            }
            if let Some(hz) = irc_freq {
                // stcgal 的 -t 单位是 kHz
                cmd.arg("-t").arg(format!("{:.4}", hz as f64 / 1000.0));
            }
            cmd.arg(write_temp_hex(&app, &content)?);
        }
        return spawn_streaming(&app, &state, cmd, "stcgal");
    }

    let stc8prog = resolve_stc8prog_path(&app)?;
    let mut cmd = Command::new(&stc8prog);
    cmd.arg("-p").arg(&port).arg("-s").arg(baud.to_string());

    match action.as_str() {
        "info" => {
            cmd.arg("-i");
        }
        "erase" => {
            cmd.arg("-e");
        }
        "flash" => {
            let content =
                hex_content.ok_or_else(|| "请先选择要烧录的 .hex 固件文件".to_string())?;
            if let Some(hz) = irc_freq {
                cmd.arg("--irc-mode").arg("trim").arg("--irc-freq").arg(hz.to_string());
            }
            cmd.arg("-f").arg(write_temp_hex(&app, &content)?);
        }
        _ => return Err(format!("不支持的操作: {}", action)),
    }

    spawn_streaming(&app, &state, cmd, "stc8prog")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(FlashState {
            child: Arc::new(Mutex::new(None)),
        })
        .invoke_handler(tauri::generate_handler![
            load_store,
            save_store,
            save_file_with_dialog,
            open_external_url,
            fetch_lcsc_detail,
            search_lcsc_by_keyword,
            list_serial_ports,
            run_stc_task,
            cancel_stc_task,
            stcgal_status,
            install_stcgal
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
