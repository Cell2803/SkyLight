# SkyLight P2P 0.3.1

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

## Desenvolvimento e recuperação

O aplicativo é um único arquivo estático, `index.html`. Com Node.js 22 na raiz do repositório, execute `npm install --no-package-lock --ignore-scripts --no-audit --no-fund` e `npm run serve`. Acesse a porta local 4173 e reinicie o servidor após editar o HTML.

Para rodar a suíte, pare o servidor manual, instale o Chromium com `npx playwright install --with-deps chromium` e execute `npm test`. O Playwright inicia o servidor de teste. Os testes em `qa/` usam WebRTC real com sinalização simulada por padrão. A opção `live_signal` do fluxo manual em `.github/workflows/qa.yml` usa o serviço real nos testes de pareamento. Testes na mesma máquina não comprovam conectividade entre redes públicas distintas.

Para publicar, use somente o `index.html` aprovado na raiz do pacote. Não publicar automaticamente no Netlify antes da aprovação. Não armazenar credenciais privadas neste repositório. Preserve os arquivos originais em `historico/`.
