use std::future::IntoFuture;
// App-scoped fallback for a single WebRTC transport. Never forward arbitrary
// destinations or bind a LAN listener. WebRTC keeps its own DTLS/SRTP layer.
use iroh::{
    defaults::prod,
    endpoint::{presets, Connection},
    Endpoint, EndpointAddr, EndpointId, RelayMap, RelayMode, SecretKey,
};
use std::{net::Ipv4Addr, time::Duration};
use tokio::{net::UdpSocket, sync::oneshot, time::timeout};

pub const ALPN: &[u8] = b"skylight/rtc/1";
type Error = Box<dyn std::error::Error + Send + Sync>;
const MAX: usize = 4096;

pub async fn run(
    key: SecretKey,
    peer: EndpointId,
    dial: bool,
    user: String,
    ready: oneshot::Sender<u16>,
) -> Result<(), Error> {
    // Both installations agree on the rendezvous relay. No third party URL
    // supplied by a remote peer, no DNS publication and no router port mapping.
    let relay = prod::default_na_east_relay();
    let destination = EndpointAddr::new(peer).with_relay_url(relay.url.clone());
    let ep = Endpoint::builder(presets::Minimal)
        .alpns(vec![ALPN.to_vec()])
        .secret_key(key)
        .relay_mode(RelayMode::Custom(RelayMap::from_iter([relay])))
        .bind()
        .await?;
    let conn = timeout(Duration::from_secs(18), async {
        if dial {
            ep.connect(destination, ALPN).await.map_err(Error::from)
        } else {
            loop {
                let Some(incoming) = ep.accept().await else {
                    return Err("closed".into());
                };
                if let Ok(Ok(c)) = timeout(Duration::from_secs(4), incoming.into_future()).await {
                    if c.remote_id() == peer {
                        return Ok(c);
                    }
                    c.close(0u8.into(), b"unknown");
                }
            }
        }
    })
    .await??;
    if conn.remote_id() != peer {
        return Err("peer".into());
    }
    let result = pump(conn, dial, user.as_bytes(), ready).await;
    ep.close().await;
    result
}

// Require the ICE username of this exact RTCPeerConnection on the first
// loopback binding request. Only the browser's local port can become a sink.
fn binding(buf: &[u8], username: &[u8]) -> bool {
    if buf.len() < 20 || buf[..2] != [0, 1] || buf[4..8] != [0x21, 0x12, 0xa4, 0x42] {
        return false;
    }
    let mut attrs = &buf[20..];
    while attrs.len() >= 4 {
        let size = u16::from_be_bytes([attrs[2], attrs[3]]) as usize;
        if attrs[..2] == [0, 6] {
            return attrs.get(4..4 + size) == Some(username);
        }
        let Some(next) = attrs.get(4 + size.next_multiple_of(4)..) else {
            break;
        };
        attrs = next;
    }
    false
}

async fn pump(
    conn: Connection,
    dial: bool,
    user: &[u8],
    ready: oneshot::Sender<u16>,
) -> Result<(), Error> {
    let sock = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let (mut send, mut recv) = timeout(Duration::from_secs(6), async {
        if dial {
            let (mut s, r) = conn.open_bi().await?;
            s.write_all(ALPN).await?;
            Ok::<_, Error>((s, r))
        } else {
            let (s, mut r) = conn.accept_bi().await?;
            let mut prefix = [0u8; ALPN.len()];
            r.read_exact(&mut prefix).await?;
            if prefix != ALPN {
                return Err("version".into());
            }
            Ok((s, r))
        }
    })
    .await??;
    ready
        .send(sock.local_addr()?.port())
        .map_err(|_| "cancelled")?;
    let mut outgoing = [0u8; MAX + 2];
    let first = timeout(Duration::from_secs(10), async {
        loop {
            let (len, addr) = sock.recv_from(&mut outgoing[2..]).await?;
            if addr.ip().is_loopback() && binding(&outgoing[2..2 + len], user) {
                sock.connect(addr).await?;
                return Ok::<_, std::io::Error>(len);
            }
        }
    })
    .await??;
    // Separate futures prevent a partial framed read being cancelled by a send.
    let upload = async {
        let mut len = first;
        loop {
            outgoing[..2].copy_from_slice(&(len as u16).to_be_bytes());
            send.write_all(&outgoing[..2 + len]).await?;
            len = sock.recv(&mut outgoing[2..]).await?;
        }
        #[allow(unreachable_code)]
        Ok::<(), Error>(())
    };
    let download = async {
        let mut frame = [0u8; MAX];
        loop {
            let mut size = [0u8; 2];
            recv.read_exact(&mut size).await?;
            let len = u16::from_be_bytes(size) as usize;
            if !(1..=MAX).contains(&len) {
                return Err::<(), Error>("frame".into());
            }
            recv.read_exact(&mut frame[..len]).await?;
            sock.send(&frame[..len]).await?;
        }
    };
    tokio::select! { r = upload => r, r = download => r, _ = conn.closed() => Ok(()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    async fn local() -> Endpoint {
        Endpoint::builder(presets::Minimal)
            .relay_mode(RelayMode::Disabled)
            .alpns(vec![ALPN.to_vec()])
            .bind()
            .await
            .unwrap()
    }

    async fn linked() -> (Endpoint, Endpoint, Connection, Connection) {
        let (a, b) = tokio::join!(local(), local());
        let port = b
            .bound_sockets()
            .into_iter()
            .find(|s| s.is_ipv4())
            .unwrap()
            .port();
        let dst = EndpointAddr::new(b.id()).with_ip_addr((Ipv4Addr::LOCALHOST, port).into());
        let (out, inc) = tokio::join!(a.connect(dst, ALPN), async {
            b.accept().await.unwrap().await.unwrap()
        });
        let out = out.unwrap();
        assert_eq!(inc.remote_id(), a.id());
        assert_eq!(out.remote_id(), b.id());

        (a, b, out, inc)
    }

    // Used by the optional Playwright test. Nothing here is built into the app.
    #[tokio::test]
    #[ignore]
    async fn browser_bridge() {
        let (a, b, out, inc) = linked().await;
        let (tx1, rx1) = oneshot::channel();
        let (tx2, rx2) = oneshot::channel();
        let user1 = std::env::var("SKY_DIAL_USER").unwrap();
        let user2 = std::env::var("SKY_LISTEN_USER").unwrap();
        let t1 = tokio::spawn(async move { pump(out, true, user1.as_bytes(), tx1).await });
        let t2 = tokio::spawn(async move { pump(inc, false, user2.as_bytes(), tx2).await });
        println!("SKY_PORTS {} {}", rx1.await.unwrap(), rx2.await.unwrap());
        let _ = timeout(Duration::from_secs(25), async { tokio::join!(t1, t2) }).await;
        a.close().await;
        b.close().await;
    }

    #[tokio::test]
    #[ignore]
    async fn online_pair() {
        let a = SecretKey::generate();
        let b = SecretKey::generate();
        let (x, y) = (a.public(), b.public());
        let (tx1, rx1) = oneshot::channel();
        let (tx2, rx2) = oneshot::channel();
        let listen = tokio::spawn(run(b, x, false, "abc:def".into(), tx2));
        tokio::time::sleep(Duration::from_millis(900)).await;
        let dial = tokio::spawn(run(a, y, true, "def:abc".into(), tx1));
        let (p, q) = tokio::join!(rx1, rx2);
        dial.abort();
        listen.abort();
        assert!(p.is_ok() && q.is_ok());
    }

    #[tokio::test]
    async fn pair() {
        timeout(Duration::from_secs(15), async {
            let (a, b, out, inc) = linked().await;
            let (tx1, rx1) = oneshot::channel();
            let (tx2, rx2) = oneshot::channel();
            let t1 = tokio::spawn(pump(out, true, b"abcd:efgh", tx1));
            let t2 = tokio::spawn(pump(inc, false, b"efgh:abcd", tx2));
            let x = UdpSocket::bind("127.0.0.1:0").await.unwrap();
            let y = UdpSocket::bind("127.0.0.1:0").await.unwrap();
            x.connect((Ipv4Addr::LOCALHOST, rx1.await.unwrap()))
                .await
                .unwrap();
            y.connect((Ipv4Addr::LOCALHOST, rx2.await.unwrap()))
                .await
                .unwrap();
            let request = |user: &[u8]| {
                let mut p = vec![0, 1, 0, 16, 0x21, 0x12, 0xa4, 0x42];
                p.resize(20, 0);
                p.extend_from_slice(&[0, 6, 0, 9]);
                p.extend_from_slice(user);
                p.resize(36, 0);
                p
            };
            let p = request(b"abcd:efgh");
            let q = request(b"efgh:abcd");
            assert!(!binding(&q, b"abcd:efgh"));
            x.send(&q).await.unwrap();
            x.send(&p).await.unwrap();
            y.send(&q).await.unwrap();
            let mut buf = [0; MAX];
            let n = x.recv(&mut buf).await.unwrap();
            assert_eq!(&buf[..n], &q);
            let n = y.recv(&mut buf).await.unwrap();
            assert_eq!(&buf[..n], &p);
            for size in [1200, 1536, 4096] {
                x.send(&vec![42; size]).await.unwrap();
                let n = y.recv(&mut buf).await.unwrap();
                assert_eq!(&buf[..n], &vec![42; size]);
            }
            t1.abort();
            t2.abort();
            a.close().await;
            b.close().await;
        })
        .await
        .unwrap();
    }
}
