# SkyLight para Windows 0.9.1 • beta

O teste manual da versão 0.9.1 no Windows 10 confirmou que a transmissão voltou a funcionar após a correção do encerramento ao clicar em **Transmitir**. Esse teste não mede a taxa de quadros nem valida todas as versões do Windows. Esta compilação x64 usa Tauri 2, WebView2 e a interface compartilhada da Web. O aplicativo não instala serviços, adaptadores ou regras de firewall. O perfil do WebView2 é separado do perfil da PWA.

O instalador em `downloads/` é o arquivo usado no teste. A montagem do site confere seu SHA-256 em `qa/files.mjs`. Só substitua esse arquivo após testar a nova versão no PC e confirmar a publicação.

## Compilação

Na raiz, com Node 24, Rust estável, MinGW-w64 x64 e NSIS 3 instalados, execute os comandos abaixo. A compilação testada usou a cadeia GNU em Linux. O instalador precisa do carregador do WebView2 ao lado do executável nesse destino.

```
rustup target add x86_64-pc-windows-gnu
node desktop/prepare.mjs
cargo build --locked --release --manifest-path desktop/Cargo.toml --target x86_64-pc-windows-gnu
makensis desktop/installer.nsi
```

Para repetir os testes, instale as dependências de desenvolvimento do projeto e o Chromium do Playwright. Os testes de interface usam uma ponte simulada. O teste Rust local usa dois endpoints Iroh sem retransmissor externo.

```
npm test
npm test -- --config=desktop/playwright.config.mjs
cargo test --lib --locked --manifest-path desktop/Cargo.toml
```

Para integrar o teste WebRTC ao transporte Rust, aponte SKY_BRIDGE para o executável de teste gerado por cargo test --lib --no-run e repita o teste do desktop. O teste online_pair é separado e opcional. Usa os servidores da n0 com identidades de teste descartáveis. O modo --check-startup encerra o executável ao confirmar a inicialização da interface, sem solicitar captura.

## Funcionamento

A versão 0.9.1 corrige a liberação indevida de memória ao iniciar a captura de áudio. O teste nativo pode ser executado no Windows com `cargo test --locked --manifest-path desktop/Cargo.toml --bin skylight` depois de preparar a interface. Se o Windows recusar a captura ou a inicialização passar de sete segundos, o app continua com imagem e chamada e exibe um aviso. Use **Trocar fonte** para tentar novamente.

- A prévia local é liberada ao cancelar, fechar ou iniciar a transmissão. O Windows mantém sua janela de escolha com consentimento do usuário. O aplicativo envia a faixa de vídeo do WebView2 pelo mesmo WebRTC da Web.
- O som do computador é separado via WASAPI com exclusão da árvore de processos. A Microsoft documenta esse modo a partir da compilação 20348 do Windows. Recomenda-se Windows 11. Versões sem suporte continuam com imagem e voz. O áudio inclui todos os outros programas mesmo ao escolher uma janela. Nenhum áudio é salvo pelo aplicativo.
- O áudio PCM de 48 kHz estéreo só é capturado durante o envio selecionado. A fila do Rust é limitada a quatro blocos e a do AudioWorklet a 120 ms. Sem o consumidor, a captura pode ser encerrada. Ao fechar a chamada, parar a tela ou recarregar a página, o aplicativo sinaliza o encerramento.
- A Rede SkyLight só funciona quando os dois endpoints Windows a habilitam. As chaves públicas efêmeras são trocadas dentro da sinalização da sala. A conexão direta tem prioridade. Se ela demorar mais de 1,6 s após o pareamento, os dois apps podem tentar o retransmissor padrão da n0 no leste dos EUA, pelo protocolo Iroh. Essa infraestrutura é externa e não tem disponibilidade garantida. A descoberta pública por DNS e o mapeamento automático de portas não são usados.
- O canal só encaminha o WebRTC daquele par pelo endereço de loopback. Cada par tem seu próprio identificador. O código verifica a identidade do par remoto e o nome ICE do primeiro pedido local. Não cria uma VPN para outros programas. Não há mudança de adaptador ou rota no Windows. O caminho adicional aumenta a latência e pode reduzir a fluidez do vídeo.
- A conexão assistida foi verificada localmente com pares WebRTC sem candidatos diretos. O teste do retransmissor externo expirou nesta nuvem, onde o proxy recusou o destino. Verificar em dois PCs com redes independentes. Em testes adicionais, verificar o áudio recebido pelo convidado e a ausência de retorno das vozes.
