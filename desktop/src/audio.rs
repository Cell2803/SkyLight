// WASAPI process loopback, 48 kHz signed little endian stereo. No audio files.
use std::{
    mem::{size_of, ManuallyDrop},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    time::{Duration, Instant},
};
use tokio::sync::{mpsc as queue, oneshot, Mutex};
use windows::{
    core::{implement, Interface, Ref, HRESULT},
    Win32::{
        Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT},
        Media::Audio::*,
        System::{
            Com::{
                CoInitializeEx, CoTaskMemAlloc, CoUninitialize, StructuredStorage::*, BLOB,
                COINIT_MULTITHREADED,
            },
            Threading::{CreateEventW, GetCurrentProcessId, WaitForSingleObject},
            Variant::VT_BLOB,
        },
    },
};

struct Stream {
    id: u32,
    stop: Arc<AtomicBool>,
    rx: Arc<Mutex<queue::Receiver<Vec<u8>>>>,
}

impl Drop for Stream {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

#[derive(Default)]
pub struct Audio(std::sync::Mutex<Option<Stream>>);

impl Audio {
    pub fn stop(&self, id: Option<u32>) {
        let mut slot = self.0.lock().unwrap();
        if id.is_none() || slot.as_ref().map(|s| s.id) == id {
            slot.take();
        }
    }
}

#[tauri::command]
pub async fn audio_start(id: u32, state: tauri::State<'_, Audio>) -> Result<(), &'static str> {
    let (tx, rx) = queue::channel(4);
    let (ready, result) = oneshot::channel();
    let stop = Arc::new(AtomicBool::new(false));
    let stream = Stream {
        id,
        stop: stop.clone(),
        rx: Arc::new(Mutex::new(rx)),
    };
    *state.0.lock().unwrap() = Some(stream);
    // All COM interfaces are created, used and released on one MTA worker.
    let spawned = std::thread::Builder::new()
        .name("WASAPI".into())
        .spawn(move || unsafe {
            if CoInitializeEx(None, COINIT_MULTITHREADED).is_ok() {
                let _ = run(stop, tx, ready);
                CoUninitialize();
            }
        });
    // Bound the whole startup, including the driver's Initialize and Start calls.
    if spawned.is_err()
        || !matches!(
            tokio::time::timeout(Duration::from_secs(7), result).await,
            Ok(Ok(()))
        )
    {
        state.stop(Some(id));
        return Err("Captura isolada indisponível neste Windows.");
    }
    Ok(())
}

#[tauri::command]
pub async fn audio_read(
    id: u32,
    state: tauri::State<'_, Audio>,
) -> Result<tauri::ipc::Response, ()> {
    let rx = state
        .0
        .lock()
        .unwrap()
        .as_ref()
        .filter(|s| s.id == id)
        .ok_or(())?
        .rx
        .clone();
    let mut reader = rx.try_lock().map_err(|_| ())?;
    reader.recv().await.map(tauri::ipc::Response::new).ok_or(())
}

#[tauri::command]
pub fn audio_stop(id: u32, state: tauri::State<Audio>) {
    state.stop(Some(id));
}

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Completion(mpsc::SyncSender<()>);
impl IActivateAudioInterfaceCompletionHandler_Impl for Completion_Impl {
    fn ActivateCompleted(
        &self,
        _: Ref<'_, IActivateAudioInterfaceAsyncOperation>,
    ) -> windows::core::Result<()> {
        let _ = self.0.try_send(());
        Ok(())
    }
}

struct Event(HANDLE);
impl Drop for Event {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

// VT_BLOB is owned by the outer PROPVARIANT. windows-rs calls PropVariantClear
// on every return path, including errors from ActivateAudioInterfaceAsync.
// Only COM-allocated storage may be handed to this destructor.
fn loopback_params() -> Result<PROPVARIANT, &'static str> {
    let size = size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>();
    let data = unsafe { CoTaskMemAlloc(size) }.cast::<AUDIOCLIENT_ACTIVATION_PARAMS>();
    if data.is_null() {
        return Err("Sem memória para iniciar o áudio.");
    }
    let params = AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: unsafe { GetCurrentProcessId() },
                ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
            },
        },
    };
    // CoTaskMemAlloc provides aligned storage. Transfer ownership exactly once.
    unsafe { data.write(params) };
    Ok(PROPVARIANT {
        Anonymous: PROPVARIANT_0 {
            Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                vt: VT_BLOB,
                Anonymous: PROPVARIANT_0_0_0 {
                    blob: BLOB {
                        cbSize: size as u32,
                        pBlobData: data.cast(),
                    },
                },
                ..Default::default()
            }),
        },
    })
}

// No ordinary endpoint loopback fallback. It would send the call back to its participants.
unsafe fn activate() -> Result<IAudioClient, Box<dyn std::error::Error>> {
    let prop = loopback_params()?;
    let (tx, rx) = mpsc::sync_channel(1);
    let handler: IActivateAudioInterfaceCompletionHandler = Completion(tx).into();
    let op = ActivateAudioInterfaceAsync(
        VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
        &IAudioClient::IID,
        Some(&prop),
        &handler,
    )?;
    rx.recv_timeout(Duration::from_secs(5))?;
    let mut status = HRESULT::default();
    let mut obj = None;
    op.GetActivateResult(&mut status, &mut obj)?;
    status.ok()?;
    Ok(obj.ok_or("audio")?.cast()?)
}

unsafe fn run(
    stop: Arc<AtomicBool>,
    tx: queue::Sender<Vec<u8>>,
    ready: oneshot::Sender<()>,
) -> Result<(), Box<dyn std::error::Error>> {
    let wake = Event(CreateEventW(None, false, false, None)?);
    let client = activate()?;
    if stop.load(Ordering::Acquire) {
        return Ok(());
    }
    let fmt = WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_PCM as u16,
        nChannels: 2,
        nSamplesPerSec: 48000,
        nAvgBytesPerSec: 192000,
        nBlockAlign: 4,
        wBitsPerSample: 16,
        cbSize: 0,
    };
    client.Initialize(
        AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK
            | AUDCLNT_STREAMFLAGS_EVENTCALLBACK
            | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
        0,
        0,
        &fmt,
        None,
    )?;
    let capture: IAudioCaptureClient = client.GetService()?;
    client.SetEventHandle(wake.0)?;
    client.Start()?;
    if ready.send(()).is_err() {
        return Ok(());
    }
    let mut block = Vec::with_capacity(3840);
    let mut last_read = Instant::now();
    while !stop.load(Ordering::Acquire) && !tx.is_closed() {
        match WaitForSingleObject(wake.0, 200) {
            WAIT_TIMEOUT => continue,
            WAIT_OBJECT_0 => (),
            _ => break,
        }
        while capture.GetNextPacketSize()? > 0 && !stop.load(Ordering::Acquire) {
            let (mut bytes, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
            capture.GetBuffer(&mut bytes, &mut frames, &mut flags, None, None)?;
            let len = frames as usize * 4;
            if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || bytes.is_null() {
                block.resize(block.len() + len, 0);
            } else {
                // WASAPI owns exactly this packet until ReleaseBuffer.
                block.extend_from_slice(std::slice::from_raw_parts(bytes, len));
            }
            capture.ReleaseBuffer(frames)?;
            if block.len() >= 3840 {
                // At most four packets in transit even if the webview is suspended.
                let packet = std::mem::replace(&mut block, Vec::with_capacity(3840));
                if tx.try_send(packet).is_ok() {
                    last_read = Instant::now();
                } else if last_read.elapsed() > Duration::from_secs(4) {
                    return Ok(());
                }
            }
        }
    }
    client.Stop()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::Com::CoGetMalloc;

    #[test]
    fn windows_audio_blob_is_com_owned_on_success_and_error() {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok().unwrap();
            {
                let allocator = CoGetMalloc(1).unwrap();
                for _ in 0..1024 {
                    let prop = loopback_params().unwrap();
                    assert_eq!(prop.vt(), VT_BLOB);
                    let blob = prop.Anonymous.Anonymous.Anonymous.blob;
                    assert_eq!(
                        blob.cbSize as usize,
                        size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>()
                    );
                    let ptr = blob.pBlobData.cast::<AUDIOCLIENT_ACTIVATION_PARAMS>();
                    let size = allocator.GetSize(Some(ptr.cast()));
                    assert_ne!(size, usize::MAX);
                    assert!(size >= blob.cbSize as usize);
                    assert_eq!(
                        (*ptr).ActivationType,
                        AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
                    );
                    let config = (*ptr).Anonymous.ProcessLoopbackParams;
                    assert_eq!(config.TargetProcessId, GetCurrentProcessId());
                    assert_eq!(
                        config.ProcessLoopbackMode,
                        PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE
                    );
                    // Normal return or refused activation both drop the owning variant.
                    drop(prop);
                }
            }
            CoUninitialize();
        }
    }
}
