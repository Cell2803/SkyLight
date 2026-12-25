# SkyLight • Plano de melhorias e testes práticos

Versão de partida **0.7.0**. A versão 0.8.0 inclui os itens 01 a 13 e parte do item 14. A validação com equipamentos físicos permanece separada dos testes em navegadores isolados.

## Como trabalhar

Implementar uma melhoria por vez. Antes de publicar, executar o teste prático do item, registrar o resultado e rodar a suíte de regressão. Se houver falha, corrigir e repetir os testes. Marcar a caixa somente após validar o resultado. Registrar separadamente a versão publicada.

Preservar a simplicidade da interface, o P2P direto como padrão e a opção Radmin VPN. Nas mudanças de rede e mídia, testar com dois dispositivos e verificar o que chega ao destinatário. Distinguir simulações de testes com o Radmin VPN instalado no Windows.

Priorizar baixo consumo de RAM, CPU e gravações em disco, inclusive em máquinas antigas. Comparar antes e depois nas mesmas condições, em repouso e durante o uso. Registrar o que foi possível medir e conferir se os recursos são liberados ao sair.

## Tela e desempenho

- [x] **01 · Botão para maximizar a transmissão.** Ampliar e restaurar a tela recebida com um botão visível. Testar no computador e no celular, mantendo áudio e chamada ativos.
- [x] **02 · Duplo clique na transmissão.** Maximizar com dois cliques na imagem. Testar também a volta ao tamanho anterior e conferir que o clique simples e os controles de áudio continuam funcionando.
- [x] **03 · Melhorar a fluidez visual do app.** Comparar rolagem do chat, abertura dos controles e alternância entre telas durante uma chamada. Medir travamentos e consumo em equipamento de baixo desempenho.
- [x] **04 · Escolher entre 720p a 60 fps e 1080p a 30 fps.** Antes de iniciar o compartilhamento de tela, permitir que quem transmite escolha entre **1280 × 720 a 60 fps** para priorizar a fluidez e **1920 × 1080 a 30 fps** para priorizar os detalhes. Manter os modos Econômico e Texto. A resolução e a taxa de quadros efetivas dependem da fonte, do dispositivo e da rede.
  - **Teste prático.** Fazer uma transmissão com cada opção usando o mesmo vídeo em movimento com áudio. Conferir se o app aplica a escolha e medir no receptor a resolução, os quadros por segundo, os descartes e a sincronia do áudio. Comparar também com o modo Econômico.

## Perfil e chamada

- [x] **05 · Atalhos para silenciar e reativar o microfone.** Testar durante uma chamada e ao digitar no chat. Confirmar no outro dispositivo que o áudio acompanha o estado exibido. Documentar em quais situações os atalhos funcionam.
- [x] **06 · Trocar a foto de perfil em tempo real.** Alterar a imagem durante uma transmissão e conferir a atualização para os demais participantes. Reabrir o app no computador e no celular e verificar a reutilização da foto salva localmente em cada dispositivo. Redimensionar antes de salvar e gravar apenas ao mudar a foto.
- [x] **07 · Evitar o retorno das vozes do SkyLight ao compartilhar a tela inteira.** Com duas pessoas falando e um vídeo tocando, conferir que o destinatário ouve o vídeo e a voz do apresentador sem ouvir a própria voz de volta. Verificar o suporte do navegador e do sistema e indicar uma alternativa quando não for possível separar o áudio.
- [x] **08 · Contorno verde para quem está na chamada de voz.** Conferir a borda ao entrar, permanecer em silêncio, silenciar o microfone e sair. O indicador representa presença na chamada.
- [x] **09 · Microfone vermelho riscado para quem está silenciado.** Mostrar o ícone e a barra diagonal em vermelho, com descrição acessível. Verificar a atualização em todas as telas ao silenciar e reativar o microfone.
- [x] **10 · Silenciar outro participante.** Proposta inicial de controle local para quem escuta. Em uma chamada com três pessoas, silenciar uma delas, verificar que a terceira continua ouvindo e restaurar o áudio.
- [x] **11 · Silenciar o próprio microfone.** Conferir e tornar evidente o controle já existente. Verificar no receptor que a voz para e volta sem interromper o áudio compartilhado da tela.
- [x] **12 · Silenciar todas as vozes recebidas.** Testar com vários participantes, inclusive alguém que entre depois. Restaurar o áudio preservando os silenciamentos individuais e o estado do próprio microfone. Verificar separadamente o som da transmissão.

## Chat e música

- [x] **13 · Enviar arquivos, fotos e vídeos pelo chat.** Incluir ícones de envio. Transferir os três tipos entre computador e celular, conferir a integridade, cancelar uma transferência e simular desconexão. Medir o uso de memória durante um envio grande com a chamada ativa.
- [ ] **14 · Bot de música.** Avaliar YouTube, Spotify, SoundCloud e Apple Music separadamente. Verificar as integrações oficiais, permissões e requisitos de conta de cada serviço. Testar fila, reprodução autorizada, pausa e sincronização em dois dispositivos. Registrar limitações por plataforma e manter disponíveis os controles de voz.

## Registro de validação

Os testes de laboratório usaram Chromium em Linux, dispositivos virtuais, vídeo em movimento e WebRTC real. Os resultados de 10 segundos com um destinatário não garantem as mesmas taxas em outros dispositivos. A simulação de rota não inclui o cliente Radmin VPN do Windows. A separação nativa de vozes ainda precisa ser verificada com uma captura real do monitor.

O item 14 permanece parcial. Há fila de links oficiais e reprodução na chamada de arquivos locais autorizados. Os links dos serviços são abertos individualmente. Não há extração de áudio dos serviços.

| Item | Data e revisão | Dispositivos, sistema e rede | Teste realizado e medições | Resultado e pendências | Versão publicada |
| --- | --- | --- | --- | --- | --- |
| 01–02 | 0.8.0 | Chromium, desktop e tela pequena simulada | Botão, duplo clique, restauração, saída e som | Passaram no laboratório | 0.8.0 |
| 03 | 0.8.0 | Chromium, 300 mensagens | A primeira comparação reduziu os recálculos de layout de 300 para 1 | Repetir em hardware antigo | 0.8.0 |
| 04 | 0.8.0 | P2P direto e rota virtual | Receptor a 720p com 53,4 fps e a 1080p com 29,1 fps, áudio ativo e zero descartes nas duas amostras | Quatro opções testadas, taxas variáveis | 0.8.0 |
| 05–06 | 0.8.0 | Chromium, três participantes | Alt+M, digitação, avatar em chamada, reabertura e remoção | Passaram no laboratório | 0.8.0 |
| 07 | 0.8.0 | Captura simulada de monitor, dois navegadores | Silenciamento local durante o envio e restauração das vozes ao encerrar | Validar suporte nativo no Windows | 0.8.0 |
| 08–12 | 0.8.0 | Chamada com três participantes | Borda, microfone, silêncio próprio, individual e geral | Corrigida a exibição do ícone após reativação. Testes repetidos | 0.8.0 |
| 13 | 0.8.0 | WebRTC, três participantes | Foto, vídeo e arquivo binário comparados byte a byte. Cancelamento durante chamada | Passaram no laboratório | 0.8.0 |
| 14 | 0.8.0 | WebRTC, dois participantes | Fila para quatro serviços e áudio local de teste com pausa, retomada e silêncio | Parcial. Somente os arquivos autorizados são transmitidos | 0.8.0 |

## Revisão 0.8.1

- **Correção do item 07.** A transmissão preserva as vozes locais e as escolhas individuais de silêncio. O apresentador pode enviar a tela inteira e, separadamente, o áudio de uma guia se o navegador não conseguir excluir a chamada do áudio do sistema. O modo antigo que silenciava os participantes foi removido.
- **Escolha de microfone.** A seta ao lado de Falar permite selecionar uma entrada antes ou durante a chamada e voltar ao padrão. Uma entrada salva indisponível exige nova escolha para impedir a abertura automática de outro microfone.
- **Validação.** Dois participantes em Chromium com WebRTC, microfones virtuais e captura de monitor simulada. Verificar reprodução da chamada nos dois lados, bloqueio do som misturado, recepção do áudio da guia e troca de entrada sem desligar a transmissão. Repetir com monitor e headset físicos no Windows para conferir o suporte do navegador.
