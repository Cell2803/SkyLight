# SkyLight P2P 0.8.2

[Plano de melhorias e testes práticos](MELHORIAS.md)

Chat em português com comunidades temporárias. O anfitrião mantém a sala aberta e distribui as mensagens por canais de dados WebRTC. Não há cadastro nem importação de contas, amigos ou mensagens do Online Alpha.

## Primeira conversa

1. Abra o [SkyLight](https://superb-croissant-2636e0.netlify.app/), escolha um apelido e dê um nome à comunidade.
2. Mantenha **P2P direto** para usar a rede habitual ou escolha **Radmin VPN** se todos os PCs estiverem na mesma rede virtual. Clique em **Criar sala**.
3. Copie ou compartilhe o link em particular. Quem tiver o link pode usá-lo. Cada convite vale por cinco minutos e admite uma pessoa. Gere um novo link para cada convidado, até 20 por sala.
4. O convidado abre o link, confirma o modo indicado, informa o apelido e escolhe **Entrar na sala**. No aplicativo instalado, também pode usar **Tenho um link** para colar o endereço completo. Não há senha nem código adicional no SkyLight.
5. Abra a lista de participantes no cabeçalho da conversa. No celular, alterne entre **Sala** e **Conversa**. Encerrar a sessão limpa a tela local. Quando o anfitrião sai, a sala deixa de funcionar.

O fragmento do link contém uma chave aleatória de 32 bytes. Ao abrir o convite, o app retira o fragmento da barra de endereços. A chave ainda pode estar na área de transferência ou no aplicativo pelo qual o convite foi enviado. Para invalidar um link pendente, escolha **Cancelar convite**.

O Supabase recebe um identificador derivado da chave e do modo de rede e os dados de negociação criptografados, incluindo o nome da comunidade. A chave e o conteúdo do chat ficam fora dessa troca. O anfitrião lê e retransmite as mensagens para a sala. Cada participante mantém até 300 mensagens em memória. Novos convidados recebem até 30 mensagens recentes.

## Escolha da rede

**P2P direto** é o padrão para computadores e celulares. Usa WebRTC e STUN para tentar uma conexão direta. Algumas combinações de NAT e firewall impedem essa conexão mesmo quando o servidor STUN responde nos dois lados. Não há um servidor TURN configurado.

**Radmin VPN** é uma opção para PCs Windows. Instale o [Radmin VPN](https://www.radmin-vpn.com/) separadamente em cada PC. Criem ou entrem na mesma rede no programa e confiram se os participantes estão online. Usem Chrome ou Edge atualizados. O anfitrião escolhe Radmin VPN ao criar a sala. O link seleciona o mesmo modo no outro PC. Para mudar de modo, crie outra sala.

- Se o navegador ocultar o adaptador, o app oferece a opção **Permitir microfone e tentar de novo**. A permissão pode fazer o navegador mostrar as interfaces de rede. A captura para imediatamente, sem gravação ou envio de áudio. A permissão pode continuar válida no navegador. É possível revogá-la nas configurações do site.
- A detecção usa a faixa IPv4 26.x.x.x normalmente atribuída pelo Radmin VPN. O navegador não informa o nome do adaptador nem comprova que o programa está instalado. Se o endereço continuar oculto ou a faixa for outra, o convite ficará indisponível nesse modo.
- Chat e chamadas negociam somente endereços locais UDP dessa faixa, sem consultar o STUN público. O app verifica o par selecionado pelo WebRTC e encerra a conexão se a rota mudar para fora da faixa. O sistema operacional e a VPN controlam o transporte. O modo não cria uma VPN nem altera rotas ou regras do Windows.
- Se a conexão falhar, confira se os PCs aparecem online um para o outro e se o firewall permite o navegador nessa rede. Mantenha a proteção do Windows ativa. A troca de convites nos dois modos requer internet.

## Quando a conexão falha

- Se faltar a confirmação de entrada, o convidado repete a apresentação até três vezes pelo canal aberto. Essas tentativas não consomem outro convite.
- Durante uma interrupção, o convidado mantém o rascunho local. Se o canal voltar em até 20 segundos, o envio é reativado. Se ele fechar ou não se recuperar, peça outro convite ao anfitrião.
- Para voltar à mesma sala, abra um link novo ou cole o endereço completo. Ao confirmar a entrada, o histórico local é substituído pelas mensagens recentes da sala.
- É possível sair enquanto o serviço de convites está respondendo. Convites criados até a versão 0.6.0 são incompatíveis com o novo formato. Atualize todos os participantes e gere novos links.

## Instalação e chamadas

Abra [SkyLight](https://superb-croissant-2636e0.netlify.app) e use **Instalar**. Em um PC com Windows 10 ou 11 de 64 bits, **Baixar para Windows** oferece o [aplicativo nativo em beta](desktop/README.md). A versão 0.9.1 requer o WebView2 e ainda não tem assinatura digital. Feche o SkyLight antes de atualizar. O download do instalador é opcional e fica fora do cache offline.

A opção **Instalar pelo navegador** é um aplicativo web progressivo (PWA). O sistema abre uma janela própria usando o motor de navegação já instalado. No Chrome ou Edge para computador e Android, use o comando de instalação. No Safari do iPhone e iPad, escolha Compartilhar → Adicionar à Tela de Início. No Safari para macOS use Arquivo → Adicionar ao Dock. O aplicativo pode ser desinstalado pelo sistema ou pelo navegador.

Após a primeira carga online, a interface pode abrir offline. O cache guarda somente arquivos estáticos da interface. Convites precisam de internet. O anfitrião pode abrir a lista de participantes, escolher **Remover** e confirmar. O participante desconectado precisa de outro convite.

Na conversa, toque no telefone. As pessoas entram na chamada sem transmitir. Cada uma pode ligar microfone, câmera e tela separadamente. Clique na imagem para ampliar. O botão **Sair** encerra apenas a chamada. O navegador pode solicitar permissão a cada uso. Se o módulo de chamadas estiver indisponível, o chat de texto continua funcionando.

As chamadas aceitam até seis pessoas. O anfitrião encaminha a sinalização das chamadas pelo canal de dados. O áudio e o vídeo trafegam entre os pares com mídia ativa. Participantes na mesma chamada podem conhecer os endereços de rede uns dos outros. O consumo de banda e processamento aumenta com o número de pessoas transmitindo. Quem entra em uma chamada em curso pode receber as transmissões ativas.

## Controles da chamada

- **Falar / Silenciar** liga ou desliga seu microfone. O atalho **Alt+M** funciona com o SkyLight em foco, inclusive na transmissão ampliada, fora dos campos de texto. O microfone riscado em vermelho indica que a pessoa está com a entrada desligada. A borda verde identifica participantes da chamada mesmo em silêncio.
- A **seta ao lado de Falar ou Silenciar** abre a escolha do microfone. Se os nomes estiverem ocultos, permita um acesso breve para listar as entradas. Essa amostra termina imediatamente e não é transmitida. Selecione o headset ou microfone dedicado e clique em **Usar microfone**. A troca mantém o estado de silêncio. Durante a fala, a entrada antiga só é liberada depois que a nova abre. O identificador fica salvo localmente. Se o navegador mudar o identificador ou o aparelho for desconectado, escolha a entrada novamente ou volte ao padrão.
- O **alto-falante** de cada pessoa silencia a voz dela somente no seu aparelho. **Vozes** silencia todas as vozes recebidas e **Ouvir** restaura as preferências individuais. O som da tela e a música têm controles próprios.
- **Alterar foto** na área da sala atualiza o avatar para os participantes durante a conversa e a transmissão. O app cria uma miniatura JPEG de 96 × 96 e salva apenas essa miniatura no armazenamento local. Ela é compartilhada automaticamente nas próximas salas desse navegador ou instalação. Use **Remover foto** para apagar a cópia local. As fotos dos demais participantes ficam na memória da sessão.
- O **clipe** no chat permite selecionar arquivo, foto ou vídeo de até 32 MB. O remetente oferece o anexo aos presentes. Só quem clicar em **Baixar** recebe o conteúdo. O anfitrião encaminha blocos de até 48 KiB entre convidados e pode ler os dados. O receptor monta um arquivo por vez em memória. É possível cancelar ou retirar um anexo. As ofertas expiram ao sair, ao desaparecerem do histórico ou após outros 24 anexos. Retirar uma oferta não apaga arquivos já baixados. Só abra arquivos de fontes confiáveis.
- Na chamada, a **nota musical** abre a fila do anfitrião, com até 20 itens. Arquivos de áudio locais autorizados tocam pela chamada, sem ativar o microfone. O anfitrião pode pausar, avançar ou limpar a fila. Cada ouvinte pode silenciar a música. Os links oficiais de YouTube, Spotify, SoundCloud e Apple Music abrem na plataforma de origem. A reprodução dos links depende de cada participante e não é sincronizada pelo SkyLight.

## Compartilhar um vídeo com som

1. No Chrome ou Edge para computador, abra o vídeo em outra guia. Na chamada, clique em **Tela** e escolha **720p · 60 fps** para movimento ou **1080p · 30 fps** para priorizar detalhes. Essas opções são metas. Para documentos, escolha **Texto**.
2. Mantenha **Incluir áudio da tela** marcado e clique em **Escolher o que compartilhar**. Escolha a guia do vídeo e habilite o áudio dela no seletor do navegador. O áudio de uma janela ou da tela inteira depende do sistema e pode incluir notificações. **Evitar retorno das vozes** solicita ao navegador que separe o áudio do SkyLight. A chamada permanece audível. Se a separação não for confirmada ao compartilhar o monitor ou uma janela, o SkyLight descarta o áudio misturado antes do envio e mantém a imagem. Clique em **Adicionar áudio de uma guia**, selecione a guia do vídeo e marque o áudio dela. **Parar áudio da guia** encerra somente esse som. A seleção de áudio separado requer um navegador compatível. Desmarcar a proteção permite transmitir o áudio do sistema com risco de repetir as vozes.
3. Se o navegador entregar só imagem, escolha **Escolher outra fonte** para tentar novamente ou **Continuar sem áudio**. Você pode usar **Trocar fonte** a qualquer momento. Até confirmar uma nova escolha, a tela anterior continua visível. Para interromper o envio imediatamente, clique em **Tela**.
4. Reproduza o vídeo com som. **Áudio selecionado** indica uma faixa disponível. Com um ouvinte conectado, **Tela com áudio** indica que o navegador registrou sinal de áudio na origem e envio de dados. Alguns navegadores não informam o nível. Se aparecer **Sem sinal de áudio**, confira o volume e o som da guia, depois use **Trocar fonte** se necessário.
5. O ouvinte pode clicar em **Ativar áudio recebido** se o navegador bloquear a reprodução. Clique uma vez para ampliar. Dê dois cliques ou use o botão no canto da transmissão para maximizar. Use **Restaurar** para voltar. Sem suporte a tela cheia, o vídeo ocupa a janela disponível. Na imagem ampliada, use **Silenciar tela** ou **Ativar som da tela**. O microfone permanece independente. Ao parar a tela, o app encerra também a faixa de áudio compartilhada.
6. Abra **Detalhes** para ver os parâmetros de captura, a resolução enviada, os quadros por segundo, o codificador e limites de CPU ou rede por participante. Clique em **Atualizar dados** para uma nova leitura. A tela precisa ter movimento para medir a taxa efetiva. Para testar 60 fps, use um vídeo a 60 fps em uma guia de pelo menos 1280 × 720.

O app consulta a API Media Capabilities no início da primeira chamada da página. Se houver uma opção fluida e eficiente, ele prioriza esse codec para a tela e mantém as alternativas do WebRTC. O navegador e o driver decidem se usam hardware. A informação de eficiência energética não comprova uso da GPU. No Chrome, consulte também `chrome://gpu` e `chrome://webrtc-internals`. O primeiro mostra capacidades gerais e o segundo oferece estatísticas da conexão ativa.

Para usar todas as correções, atualize o anfitrião e os convidados para a versão Web 0.8.2 ou posterior. Para atualizar a versão instalada, abra com internet, aguarde o carregamento, feche todas as abas e janelas do SkyLight e reabra. Verifique a versão no rodapé. No app para Windows, use **Tenho um link** para entrar com o convite recebido.

## Consumo e privacidade

- Sem bibliotecas de interface em produção, telemetria, notificações em segundo plano, cadastro ou banco local de mensagens.
- O app cria conexões de mídia só quando pelo menos uma das duas pessoas transmite. As capturas param ao desligar o recurso, sair da chamada ou encerrar a sessão.
- O compartilhamento solicita 1280 × 720 a 60 fps por padrão e oferece 1920 × 1080 a 30 fps. O emissor tenta manter a resolução, com teto de 6 Mbit/s de vídeo por destinatário. O navegador ajusta a qualidade e a taxa efetiva conforme a origem, a rede e a capacidade de codificação. Aumentar a quantidade de participantes também aumenta o consumo. Se faltar fluidez, desligue a câmera ou use **Econômico** (960 × 540 a 24 fps).
- Em máquinas com até quatro núcleos lógicos ou até 4 GiB informados, a preferência da câmera é 320 × 180 a 12 fps e **Texto** usa até 1024 × 640 a 6 fps. Nos demais dispositivos, câmera até 640 × 360 a 18 fps e **Texto** até 1440 × 900 a 12 fps.
- Os filtros de voz são desativados na captura da tela. Com ouvintes conectados, o app verifica localmente se a faixa da tela tem sinal. Se encontrar silêncio, repete a leitura a cada dez segundos até identificar som. As leituras param ao detectar sinal ou encerrar o compartilhamento. As estatísticas detalhadas são consultadas sob demanda. Não são gravadas nem enviadas a terceiros.
- O teste de repouso mede a página por cinco segundos após a instalação do cache. Registra memória usada pelo JavaScript, tempo de tarefas do renderizador, requisições e gravações em Storage.setItem e IndexedDB.add/put. Não mede RAM total, CPU do sistema ou gravações físicas do navegador.

## Desenvolvimento e publicação

Use Node.js 24.5 ou superior, npm e zip. Execute `npm install --no-package-lock --ignore-scripts --no-audit --no-fund` e `npm run serve` para iniciar na porta 4173. Reinicie o servidor após editar os arquivos. Ao alterar os arquivos do aplicativo, atualize a versão do cache em `sw.js`. Feche as janelas antigas para ativar a versão nova.

Para testar, pare o servidor manual e execute `npx playwright install --with-deps chromium` e `npm test`. Os testes usam WebRTC real com dispositivos simulados, sem acessar equipamentos pessoais. A sinalização é simulada por padrão. O fluxo SkyLight QA com `live_signal` testa também o Supabase real. Os testes em uma máquina não comprovam conectividade entre redes distintas.

`npm run package` monta o ZIP com a lista explícita de arquivos em `qa/files.mjs` e os cabeçalhos de segurança. Com autorização de publicação, gh autenticado e NETLIFY_AUTH_TOKEN no ambiente, `npm run publicar` verifica se o commit corresponde à main aprovada no GitHub Actions, confere o destino, publica no Netlify, compara os arquivos e dispara a verificação pública. Acompanhe o resultado do fluxo SkyLight QA na main com `public_site`. Ele valida a instalação, o chat e a chamada na URL publicada. Para conferir o conteúdo sem publicar, use `npm run verificar`.

Em caso de regressão, abra Deploys no Netlify e restaure a publicação anterior indicada pelo comando. Nunca armazene credenciais privadas no repositório. Preserve os arquivos originais em `historico/`.
