# SkyLight P2P 0.6.0

Chat em português com comunidades temporárias. O anfitrião mantém a sala aberta e distribui as mensagens por canais de dados WebRTC. Não há cadastro nem importação de contas, amigos ou mensagens do Online Alpha.

## Primeira conversa

1. Abra o site em HTTPS, escolha um apelido e dê um nome à comunidade. Clique em **Criar sala**. Se o campo de senha estiver vazio, o app gera uma senha aleatória.
2. Copie o link do convite e envie a senha por um canal separado. O link contém o nome da comunidade e duas palavras no fragmento da URL. Quem recebe o link pode ver esses dados. A senha fica fora dele.
3. O convidado abre o link, preenche apelido e senha e confirma a entrada. Também é possível informar a comunidade e as duas palavras manualmente.
4. Para convidar outra pessoa, gere um novo convite. Cada um vale por cinco minutos e é de uso único. A sala aceita até 20 convidados.
5. Abra a lista de participantes no cabeçalho da conversa. No celular, alterne entre **Sala** e **Conversa**. Encerrar a sessão limpa a tela local. Quando o anfitrião sai, a sala deixa de funcionar.

O Supabase auxilia a troca de dados de negociação criptografados. O anfitrião lê e retransmite as mensagens para a sala. Cada participante mantém até 300 mensagens em memória. Novos convidados recebem até 30 mensagens recentes. O transporte direto pode falhar em redes que exigem um servidor TURN.

## Quando a conexão falha

- Se faltar a confirmação de entrada, o convidado repete a apresentação até três vezes pelo canal aberto. Essas tentativas não consomem outro convite.
- Durante uma interrupção, o convidado mantém o rascunho local. Se o canal voltar em até 20 segundos, o envio é reativado. Se ele fechar ou não se recuperar, peça outro convite ao anfitrião.
- Para voltar à mesma sala com a mesma senha, abra o novo link na aba da sessão ou informe as novas palavras. Confirme em **Conectar**. Ao entrar novamente, o histórico local é substituído pelas mensagens recentes da sala.
- É possível sair mesmo enquanto o serviço de convites está respondendo. Para mudar de sala ou senha, encerre a sessão e preencha os novos dados.

## Instalação e chamadas

Abra [SkyLight](https://superb-croissant-2636e0.netlify.app) e use **Instalar**. A versão instalável é um aplicativo web progressivo (PWA). O sistema abre uma janela própria usando o motor de navegação já instalado. No Chrome ou Edge para computador e Android, use o comando de instalação. No Safari do iPhone e iPad, escolha Compartilhar → Adicionar à Tela de Início. No Safari para macOS use Arquivo → Adicionar ao Dock. O aplicativo pode ser desinstalado pelo sistema ou pelo navegador.

Após a primeira carga online, a interface pode abrir offline. O cache guarda somente arquivos estáticos da interface. Convites precisam de internet. A senha nunca acompanha o link, inclusive em **Compartilhar link**. Para corrigir a senha antes de conectar, use **Corrigir dados de entrada**. O anfitrião pode abrir a lista de participantes, escolher **Remover** e confirmar. O participante desconectado precisa de outro convite.

Na conversa, toque no telefone. As pessoas entram na chamada sem transmitir. Cada uma pode ligar microfone, câmera e tela separadamente. Clique na imagem para ampliar. O botão **Sair** encerra apenas a chamada. O navegador pode solicitar permissão a cada uso. Se o módulo de chamadas estiver indisponível, o chat de texto continua funcionando.

As chamadas aceitam até seis pessoas. O anfitrião encaminha a sinalização das chamadas pelo canal de dados. O áudio e o vídeo trafegam entre os pares com mídia ativa. Participantes na mesma chamada podem conhecer os endereços de rede uns dos outros. O consumo de banda e processamento aumenta com o número de pessoas transmitindo. Quem entra em uma chamada em curso pode receber as transmissões ativas.

## Compartilhar um vídeo com som

1. No Chrome ou Edge para computador, abra o vídeo em outra guia. Na chamada, clique em **Tela** e escolha **Vídeo**. Para documentos, escolha **Texto**.
2. Mantenha **Incluir áudio da tela** marcado e clique em **Escolher o que compartilhar**. Escolha a guia do vídeo e habilite o áudio dela no seletor do navegador. O áudio de uma janela ou da tela inteira depende do sistema e pode incluir notificações e vozes da chamada.
3. Se o navegador entregar só imagem, escolha **Escolher outra fonte** para tentar novamente ou **Continuar sem áudio**. Você pode usar **Trocar fonte** a qualquer momento. Até confirmar uma nova escolha, a tela anterior continua visível. Para interromper o envio imediatamente, clique em **Tela**.
4. Reproduza o vídeo com som. **Áudio selecionado** indica uma faixa disponível. Com um ouvinte conectado, **Tela com áudio** indica que o navegador registrou sinal de áudio na origem e envio de dados. Alguns navegadores não informam o nível. Se aparecer **Sem sinal de áudio**, confira o volume e o som da guia, depois use **Trocar fonte** se necessário.
5. O ouvinte pode clicar em **Ativar áudio recebido** se o navegador bloquear a reprodução. Ao ampliar a tela recebida, use **Silenciar tela** ou **Ativar som da tela**. O microfone permanece independente. Ao parar a tela, o app encerra também a faixa de áudio compartilhada.
6. Abra **Detalhes** para ver os parâmetros de captura, a resolução enviada, os quadros por segundo, o codificador e limites de CPU ou rede por participante. Clique em **Atualizar dados** para uma nova leitura. A tela precisa ter movimento para medir a taxa efetiva. Para testar 60 fps, use um vídeo a 60 fps em uma guia de pelo menos 1280 × 720.

O app consulta a API Media Capabilities no início da primeira chamada da página. Se houver uma opção fluida e eficiente, ele prioriza esse codec para a tela e mantém as alternativas do WebRTC. O navegador e o driver decidem se usam hardware. A informação de eficiência energética não comprova uso da GPU. No Chrome, consulte também `chrome://gpu` e `chrome://webrtc-internals`. O primeiro mostra capacidades gerais e o segundo oferece estatísticas da conexão ativa.

Para usar todas as correções, atualize o anfitrião e os convidados para a versão 0.6.0 ou posterior. Para atualizar a versão instalada, abra com internet, aguarde o carregamento, feche todas as abas e janelas do SkyLight e reabra. Verifique a versão no rodapé. A instalação e o pareamento devem ser feitos pelo endereço HTTPS publicado.

## Consumo e privacidade

- Sem bibliotecas de interface em produção, telemetria, notificações em segundo plano, cadastro ou banco local de mensagens.
- O app cria conexões de mídia só quando pelo menos uma das duas pessoas transmite. As capturas param ao desligar o recurso, sair da chamada ou encerrar a sessão.
- **Vídeo** solicita 1280 × 720 a 60 fps por padrão. O emissor tenta manter a resolução, com teto de 6 Mbit/s de vídeo por destinatário. O navegador ajusta a qualidade e a taxa efetiva conforme a origem, a rede e a capacidade de codificação. Aumentar a quantidade de participantes também aumenta o consumo. Se faltar fluidez, desligue a câmera ou use **Econômico** (960 × 540 a 24 fps).
- Em máquinas com até quatro núcleos lógicos ou até 4 GiB informados, a preferência da câmera é 320 × 180 a 12 fps e **Texto** usa até 1024 × 640 a 6 fps. Nos demais dispositivos, câmera até 640 × 360 a 18 fps e **Texto** até 1440 × 900 a 12 fps.
- Os filtros de voz são desativados na captura da tela. Com ouvintes conectados, o app verifica localmente se a faixa da tela tem sinal. Se encontrar silêncio, repete a leitura a cada dez segundos até identificar som. As leituras param ao detectar sinal ou encerrar o compartilhamento. As estatísticas detalhadas são consultadas sob demanda. Não são gravadas nem enviadas a terceiros.
- O teste de repouso mede a página por cinco segundos após a instalação do cache. Registra memória usada pelo JavaScript, tempo de tarefas do renderizador, requisições e gravações em Storage.setItem e IndexedDB.add/put. Não mede RAM total, CPU do sistema ou gravações físicas do navegador.

## Desenvolvimento e publicação

Use Node.js 24.5 ou superior, npm e zip. Execute `npm install --no-package-lock --ignore-scripts --no-audit --no-fund` e `npm run serve` para iniciar na porta 4173. Reinicie o servidor após editar os arquivos. Ao alterar os arquivos do aplicativo, atualize a versão do cache em `sw.js`. Feche as janelas antigas para ativar a versão nova.

Para testar, pare o servidor manual e execute `npx playwright install --with-deps chromium` e `npm test`. Os testes usam WebRTC real com dispositivos simulados, sem acessar equipamentos pessoais. A sinalização é simulada por padrão. O fluxo SkyLight QA com `live_signal` testa também o Supabase real. Os testes em uma máquina não comprovam conectividade entre redes distintas.

`npm run package` monta o ZIP com a lista explícita de arquivos em `qa/files.mjs` e os cabeçalhos de segurança. Com autorização de publicação, gh autenticado e NETLIFY_AUTH_TOKEN no ambiente, `npm run publicar` verifica se o commit corresponde à main aprovada no GitHub Actions, confere o destino, publica no Netlify, compara os arquivos e dispara a verificação pública. Acompanhe o resultado do fluxo SkyLight QA na main com `public_site`. Ele valida a instalação, o chat e a chamada na URL publicada. Para conferir o conteúdo sem publicar, use `npm run verificar`.

Em caso de regressão, abra Deploys no Netlify e restaure a publicação anterior indicada pelo comando. Nunca armazene credenciais privadas no repositório. Preserve os arquivos originais em `historico/`.
