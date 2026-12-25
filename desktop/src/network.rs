use iroh::{EndpointId, SecretKey};
use std::{collections::HashMap, sync::Mutex};
use tokio::sync::oneshot;

enum Route {
    Pending(SecretKey),
    Live(tokio::task::JoinHandle<()>),
}

impl Drop for Route {
    fn drop(&mut self) {
        if let Route::Live(task) = self {
            task.abort();
        }
    }
}

#[derive(Default)]
pub struct Routes(Mutex<HashMap<String, Route>>);
impl Routes {
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

#[tauri::command]
pub fn route_new(routes: tauri::State<Routes>) -> Result<String, ()> {
    let mut map = routes.0.lock().unwrap();
    if map.len() >= 32 {
        return Err(());
    }
    let key = SecretKey::generate();
    let id = key.public().to_string();
    map.insert(id.clone(), Route::Pending(key));
    Ok(id)
}

#[tauri::command]
pub async fn route_open(
    routes: tauri::State<'_, Routes>,
    id: String,
    remote: String,
    dial: bool,
    user: String,
) -> Result<u16, ()> {
    if id == remote || remote.len() != 64 || user.len() > 513 || user.is_empty() {
        return Err(());
    }
    let peer: EndpointId = remote.parse().map_err(|_| ())?;
    let (tx, rx) = oneshot::channel();
    {
        let mut map = routes.0.lock().unwrap();
        let Some(Route::Pending(key)) = map.get(&id) else {
            return Err(());
        };
        let key = key.clone();
        let task = tokio::spawn(async move {
            let _ = skylight::run(key, peer, dial, user, tx).await;
        });
        map.insert(id, Route::Live(task));
    }
    rx.await.map_err(|_| ())
}

#[tauri::command]
pub fn route_stop(routes: tauri::State<Routes>, id: String) {
    routes.0.lock().unwrap().remove(&id);
}
