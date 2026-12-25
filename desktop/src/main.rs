#![windows_subsystem = "windows"]
mod audio;
mod network;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent},
    Manager, WebviewWindowBuilder,
};
use windows::{
    core::{w, HSTRING},
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

#[tauri::command]
fn check_startup(app: tauri::AppHandle, ready: bool) {
    if std::env::args().nth(1).as_deref() == Some("--check-startup") {
        app.exit(if ready { 0 } else { 2 });
    }
}

fn main() {
    tauri::Builder::default()
        .manage(audio::Audio::default())
        .manage(network::Routes::default())
        .setup(|app| {
            let cfg = &app.config().app.windows[0];
            WebviewWindowBuilder::from_config(app, cfg)?
                .on_navigation(|url| {
                    url.origin().ascii_serialization() == "https://tauri.localhost"
                })
                .on_new_window(|url, _| {
                    if url.scheme() == "https"
                        && url.username().is_empty()
                        && url.password().is_none()
                        && url.port().is_none()
                        && matches!(
                            url.host_str(),
                            Some(
                                "www.youtube.com"
                                    | "open.spotify.com"
                                    | "soundcloud.com"
                                    | "www.soundcloud.com"
                                    | "music.apple.com"
                            )
                        )
                    {
                        unsafe {
                            ShellExecuteW(
                                None,
                                w!("open"),
                                &HSTRING::from(url.as_str()),
                                None,
                                None,
                                SW_SHOWNORMAL,
                            );
                        }
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .on_page_load(|view, event| {
            if matches!(event.event(), PageLoadEvent::Started) {
                view.state::<audio::Audio>().stop(None);
                view.state::<network::Routes>().clear();
            }
        })
        .invoke_handler(tauri::generate_handler![
            check_startup,
            audio::audio_start,
            audio::audio_read,
            audio::audio_stop,
            network::route_new,
            network::route_open,
            network::route_stop
        ])
        .run(tauri::generate_context!())
        .expect("SkyLight");
}
