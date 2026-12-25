# SkyLight • Plano de melhorias e testes práticos

Versão de partida **0.7.0**. As 14 tarefas estão na ordem solicitada. Começar pelo item 01.

## Como trabalhar

Implementar uma melhoria por vez. Antes de publicar, executar o teste prático do item, registrar o resultado e rodar a suíte de regressão. Se houver falha, corrigir e repetir os testes. Marcar a caixa somente após validar o resultado. Registrar separadamente a versão publicada.

Preservar a simplicidade da interface, o P2P direto como padrão e a opção Radmin VPN. Nas mudanças de rede e mídia, testar com dois dispositivos e verificar o que chega ao destinatário. Distinguir simulações de testes com o Radmin VPN instalado no Windows.

Priorizar baixo consumo de RAM, CPU e gravações em disco, inclusive em máquinas antigas. Comparar antes e depois nas mesmas condições, em repouso e durante o uso. Registrar o que foi possível medir e conferir se os recursos são liberados ao sair.

## Tela e desempenho

- [ ] **01 · Botão para maximizar a transmissão.** Ampliar e restaurar a tela recebida com um botão visível. Testar no computador e no celular, mantendo áudio e chamada ativos.
- [ ] **02 · Duplo clique na transmissão.** Maximizar com dois cliques na imagem. Testar também a volta ao tamanho anterior e conferir que o clique simples e os controles de áudio continuam funcionando.
- [ ] **03 · Melhorar a fluidez visual do app.** Comparar rolagem do chat, abertura dos controles e alternância entre telas durante uma chamada. Medir travamentos e consumo em equipamento de baixo desempenho.
- [ ] **04 · Escolher entre 720p a 60 fps e 1080p a 30 fps.** Antes de iniciar o compartilhamento de tela, permitir que quem transmite escolha entre **1280 × 720 a 60 fps** para priorizar a fluidez e **1920 × 1080 a 30 fps** para priorizar os detalhes. Manter os modos Econômico e Texto. A resolução e a taxa de quadros efetivas dependem da fonte, do dispositivo e da rede.
  - **Teste prático.** Fazer uma transmissão com cada opção usando o mesmo vídeo em movimento com áudio. Conferir se o app aplica a escolha e medir no receptor a resolução, os quadros por segundo, os descartes e a sincronia do áudio. Comparar também com o modo Econômico.

## Perfil e chamada

- [ ] **05 · Atalhos para silenciar e reativar o microfone.** Testar durante uma chamada e ao digitar no chat. Confirmar no outro dispositivo que o áudio acompanha o estado exibido. Documentar em quais situações os atalhos funcionam.
- [ ] **06 · Trocar a foto de perfil em tempo real.** Alterar a imagem durante uma transmissão e conferir a atualização para os demais participantes. Reabrir o app no computador e no celular e verificar a reutilização da foto salva localmente em cada dispositivo. Redimensionar antes de salvar e gravar apenas ao mudar a foto.
- [ ] **07 · Evitar o retorno das vozes do SkyLight ao compartilhar a tela inteira.** Com duas pessoas falando e um vídeo tocando, conferir que o destinatário ouve o vídeo e a voz do apresentador sem ouvir a própria voz de volta. Verificar o suporte do navegador e do sistema e indicar uma alternativa quando não for possível separar o áudio.
- [ ] **08 · Contorno verde para quem está na chamada de voz.** Conferir a borda ao entrar, permanecer em silêncio, silenciar o microfone e sair. O indicador representa presença na chamada.
- [ ] **09 · Microfone vermelho riscado para quem está silenciado.** Mostrar o ícone e a barra diagonal em vermelho, com descrição acessível. Verificar a atualização em todas as telas ao silenciar e reativar o microfone.
- [ ] **10 · Silenciar outro participante.** Proposta inicial de controle local para quem escuta. Em uma chamada com três pessoas, silenciar uma delas, verificar que a terceira continua ouvindo e restaurar o áudio.
- [ ] **11 · Silenciar o próprio microfone.** Conferir e tornar evidente o controle já existente. Verificar no receptor que a voz para e volta sem interromper o áudio compartilhado da tela.
- [ ] **12 · Silenciar todas as vozes recebidas.** Testar com vários participantes, inclusive alguém que entre depois. Restaurar o áudio preservando os silenciamentos individuais e o estado do próprio microfone. Verificar separadamente o som da transmissão.

## Chat e música

- [ ] **13 · Enviar arquivos, fotos e vídeos pelo chat.** Incluir ícones de envio. Transferir os três tipos entre computador e celular, conferir a integridade, cancelar uma transferência e simular desconexão. Medir o uso de memória durante um envio grande com a chamada ativa.
- [ ] **14 · Bot de música.** Avaliar YouTube, Spotify, SoundCloud e Apple Music separadamente. Verificar as integrações oficiais, permissões e requisitos de conta de cada serviço. Testar fila, reprodução autorizada, pausa e sincronização em dois dispositivos. Registrar limitações por plataforma e manter disponíveis os controles de voz.

## Registro de validação

Ainda não há resultados para esta lista. Acrescentar uma linha por tentativa, inclusive quando falhar.

| Item | Data e revisão | Dispositivos, sistema e rede | Teste realizado e medições | Resultado e pendências | Versão publicada |
| --- | --- | --- | --- | --- | --- |
