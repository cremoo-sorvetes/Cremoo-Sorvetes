# MooBerry Sorvetes

Delivery, PDV, caixa, estoque e relatórios da MooBerry. A aplicação usa Vercel Functions e Supabase. Para desenvolvimento local com as funções, execute `npm ci` e `vercel dev` com as variáveis de um projeto Supabase configuradas.

## Supabase

1. Use o [projeto Cremoo Sorvetes](https://supabase.com/dashboard/project/gifftytaeyktyjylrqgf), já criado com as [migrações](supabase/migrations) aplicadas. Para recriar a estrutura em outro projeto, execute os arquivos da pasta em ordem. O acesso às tabelas é reservado às funções do servidor.
2. Em **Authentication → URL Configuration**, configure a **Site URL** com o domínio HTTPS da Vercel. Inclua esse endereço nas URLs permitidas para retorno da confirmação por e-mail.
3. Ative o provedor **Email**. Após criar o usuário da equipe em **Authentication → Users**, atribua a função administrativa pelo SQL Editor. Substitua o e-mail pelo da conta criada.

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
  || '{"cremoo_role":"admin"}'::jsonb
where lower(email) = lower('equipe@exemplo.com');
```

A equipe acessa `/#/finance` com essa conta. Contas criadas pelo delivery têm acesso ao próprio perfil e histórico. Na versão hospedada, o cliente entra na conta para finalizar o pedido.

Para habilitar **Delivery em tempo real** em um banco existente, execute as migrações de [atividade](supabase/migrations/202612040001_delivery_activity.sql), [presença](supabase/migrations/202612040002_delivery_presence.sql) e [cidades](supabase/migrations/202612040003_delivery_cities.sql). Sessões ativas têm uma aba do delivery visível. Se a conexão cair, a presença expira após 35 segundos sem sinal. O funil e o ranking de cidades usam as sessões iniciadas no dia em `America/Sao_Paulo`. O ranking usa a cidade aproximada informada pela Vercel. A liquidação entra na conversão quando o gateway confirma o pagamento em produção. A contagem de acessos começa a partir da instalação.

## Vercel

Importe `cremoo-sorvetes/Cremoo-Sorvetes` com a branch `main` e a raiz padrão. Use **Vite** e **Node.js 22.x**. Configure as variáveis antes do primeiro deploy.

| Variável | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | URL do projeto Supabase |
| `VITE_SUPABASE_ANON_KEY` | Chave pública `publishable` ou `anon` |
| `SUPABASE_URL` | A mesma URL do projeto |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave de servidor `secret` ou `service_role` |
| `CREMOO_STONE_WEBHOOK_TOKEN` | Segredo dedicado de pelo menos 32 caracteres, usado pelo webhook do Pagar.me |
| `CRON_SECRET` | Segredo aleatório exclusivo do agendamento diário, com pelo menos 32 caracteres |

As variáveis com prefixo `VITE_` são públicas. Mantenha as demais somente nas configurações da Vercel.

## Proteção das operações

- As operações de checkout e cupom usam limites por conta e por IP, e a maioria das ações administrativas usa limite por conta. O servidor responde com `429` e o tempo de espera quando a cota é excedida. Os contadores ficam na tabela existente `cremoo_gateway`, com identificadores protegidos por HMAC e limpeza diária de registros expirados. `CREMOO_RATE_LIMIT_SECRET` é opcional. Se omitido, a chave de serviço do Supabase fica restrita ao servidor e é usada para esse HMAC.
- O login usa os [limites nativos do Supabase Auth](https://supabase.com/docs/guides/auth/rate-limits). Para acrescentar a verificação contra bots, configure o [Cloudflare Turnstile no Supabase](https://supabase.com/docs/guides/auth/auth-captcha) e defina a chave pública `VITE_TURNSTILE_SITE_KEY` na Vercel. A chave secreta do Turnstile fica no Supabase. Valide cadastro, login, recuperação e reenvio na implantação de testes antes de ativar no projeto real.
- A política de conteúdo permite Supabase, Turnstile, Google Fonts e o serviço de CEP por geolocalização usados no projeto. Se o domínio da API do Supabase for alterado para um domínio próprio, atualize a política em `vercel.json` na mesma implantação.

## E-mails da MooBerry

- No Supabase, em **Authentication → Emails**, configure o [SMTP da Resend](https://supabase.com/docs/guides/auth/auth-smtp) com um domínio verificado e mantenha a confirmação de cadastro habilitada. Configure a **Site URL** com o endereço público da loja para carregar a marca nos e-mails.
- Em **Email Templates**, copie [signup.html](supabase/templates/signup.html) para **Confirm signup**, com o assunto `Seu código de cadastro MooBerry`. Copie [recovery.html](supabase/templates/recovery.html) para **Reset password**, com o assunto `Seu código de recuperação MooBerry`. Preserve `{{ .Token }}`, que o Supabase substitui pelo código de uso único.
- Em **Configurações → Marketing**, visualize e baixe os dez modelos. Para uma prévia personalizada, selecione um cliente com e-mail confirmado e adesão em **Meu perfil → Preferências de e-mail**. Configure `CREMOO_PUBLIC_URL` na Vercel se a loja usar um domínio próprio. Esse domínio aparece nos links e nas imagens do e-mail.
- A segmentação usa pedidos concluídos no PDV ou pagos no delivery, tempo desde a última compra, intervalo entre dias de compra e produtos que se repetem. Faixa etária, gênero e relacionamento são opcionais e vêm do perfil informado pelo cliente.
- Em **Configurações → Marketing → Campanhas automáticas**, escolha o modelo, o assunto, a mensagem e o cupom de cada comportamento. Assunto e mensagem aceitam `{nome}`, `{favorito}`, `{dias}` e `{pedidos}`. O painel permite revisar a campanha de um cliente antes de habilitar o envio.
- Para ativar, configure a Resend, o `CRON_SECRET` do agendamento e o `CREMOO_MARKETING_SECRET` com pelo menos 32 caracteres aleatórios na Vercel. Habilite os tipos desejados e o envio automático no painel. A rotina diária processa até cinco tentativas por execução e só inclui contas com e-mail confirmado e adesão atual. Links assinados permitem descadastro.
- Em **Cupons de desconto**, defina porcentagem ou valor fixo, mínimo em produtos, vencimento e público. Cada código pode ser usado uma vez por conta no delivery. Um cupom exclusivo é validado no servidor com a conta logada; pedidos cancelados ou expirados liberam o uso.
- Em **Clientes**, consulte o comportamento, o produto mais pedido e o último celular identificado ao finalizar um delivery. A identificação é a família do aparelho e, quando disponibilizado pelo navegador, o modelo. O sistema não usa número de telefone, identificador de aparelho ou resolução de tela para identificá-lo.

## Atividade diária no Supabase

O Cron da Vercel faz uma consulta leve ao banco uma vez por dia na implantação de produção. Ele usa `CRON_SECRET`, configurado no ambiente **Production** da Vercel. O agendamento reduz o risco de pausa no plano Free. A garantia contra pausa por inatividade depende de um [plano pago do Supabase](https://supabase.com/docs/guides/platform/free-project-pausing). Se o projeto estiver pausado, retome-o pelo painel do Supabase.

## Pagamentos e dados

- Em **Configurações → Gateways**, vincule o Mercado Pago. Use o Access Token de produção e a assinatura secreta do webhook da aplicação correspondente a cada canal. As credenciais são armazenadas no servidor.
- No Checkout Pro com API de Orders, configure o evento de Orders na URL `/api/delivery-payment/mercado-webhook`. O checkout abre o Mercado Pago para Pix ou cartão de crédito.
- Para a Point Smart 2, vincule o terminal à loja e ao caixa, configure o modo PDV e reinicie a maquininha. Informe o ID completo do terminal no painel MooBerry e use `/api/delivery-payment/point-webhook` para as notificações de Orders da aplicação Point. O PDV registra o pagamento após consultar o resultado no Mercado Pago.
- O fechamento calcula as cédulas disponíveis. Gere o boleto de depósito na conta Mercado Pago. Boletos já emitidos continuam no histórico.
- Em **Configurações → Marketing → Resend**, informe um remetente de domínio verificado e uma chave com permissão de envio. A validação envia uma mensagem de teste para o simulador da Resend.
- O catálogo e os registros começam vazios. Cadastre os produtos, acompanhamentos e estoque reais no painel da loja. Registros antigos do navegador não são importados automaticamente.
- Dinheiro e registros de pagamentos externos continuam disponíveis no PDV.

## PDV para Windows

- Em **Lojas**, cadastre o nome do operador e um token de nove dígitos. Para operadores já cadastrados por e-mail, use **Definir token**. Depois do primeiro login no aplicativo Windows, autorize o computador no painel.
- Em **Lojas e cidades atendidas**, cadastre cada unidade e informe uma cidade por linha no formato `Cidade/UF`. Vincule os computadores e, se usar cobrança interna, informe a Point dessa loja vinculada à conta Mercado Pago configurada. Uma cidade pertence a uma única loja.
- O PDV usa um caixa por loja. Um computador ainda sem loja tem um caixa próprio e não altera o atendimento do delivery. Os registros anteriores continuam na administração. Fechar o delivery pelo PDV pausa novos pedidos apenas nas cidades da loja. O checkout valida a cidade e a UF do endereço, e o cadastro fiscal em produção continua seguindo a configuração do emissor.
- O PDV exige internet. O instalador usa o Microsoft Edge WebView2 Runtime.
- O TI habilita a [Área de Trabalho Remota](https://learn.microsoft.com/windows-server/remote/remote-desktop-services/remotepc/remote-desktop-allow-access) nos PCs corporativos com Windows Pro, Enterprise ou Education, mantém NLA ativa e concede acesso às contas Windows de suporte. O PC precisa estar ligado e acessível pela LAN ou VPN da empresa. O certificado do host deve ser confiável no computador de suporte e corresponder ao endereço configurado.
- Em **Lojas → Computadores**, autorize o PC e use **Configurar acesso remoto**. Informe o IP privado ou o nome DNS do PC. Para aceitar nomes, configure `CREMOO_RDP_DNS_SUFFIX` na Vercel com o domínio corporativo permitido. **Conectar por RDP** baixa o perfil para abrir no cliente do Windows. O MooBerry registra quem gerou o perfil, e o Windows registra as sessões efetivamente abertas.
- O suporte entra com a própria conta Windows, com as permissões concedidas pelo TI. O RDP pode bloquear a tela local ou interromper uma sessão do caixa, então combine a janela de manutenção. Remover o endereço em **Lojas** impede novos downloads pelo painel. Para revogar acesso remoto, o TI remove a permissão no Windows ou na rede corporativa.
- Para recompilar o instalador no Windows, execute `./windows/build.ps1`.

## Comissões e saques via Pix

1. Execute a [migração de cliques e saques](supabase/migrations/202612100001_partner_withdrawals.sql) no SQL Editor do Supabase.
2. No Vault do Supabase, crie `partner_withdrawals_url` com a origem HTTPS da loja e `partner_withdrawals_secret` com o mesmo valor do `CRON_SECRET` da produção na Vercel. A rotina consulta a fila a cada cinco minutos e libera os pedidos agendados a partir das 6h30 de domingo, no horário de Brasília.
3. Habilite [Payouts em produção no Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/payouts/go-to-production). Registre a chave pública Ed25519 com o Mercado Pago e configure o Access Token da aplicação Payouts em `MERCADO_PAGO_PAYOUTS_ACCESS_TOKEN` e a chave privada PEM em `MERCADO_PAGO_PAYOUTS_PRIVATE_KEY`. Configure essas variáveis somente no ambiente Production da Vercel.
4. Em **Clientes → Saques em aberto**, abra o cargo do parceiro para adiantar o Pix ou consultar o status. A solicitação reserva o saldo e usa a chave registrada naquele momento. O saldo só entra como pago após a confirmação do provedor. Se uma operação ficar em conciliação, consulte a referência do saque no Mercado Pago antes de fazer qualquer outro repasse.

Em **Função**, os indicadores usam pedidos atribuídos e pagos no delivery. Clientes são distintos no período, e a contagem de cliques começa após a instalação da migração e do app atualizado.

## Emissão fiscal em Goiás

No PDV, com o emissor próprio, aguarde a autorização da NFC-e e use **Imprimir notinha e comanda**. O PDF coloca o DANFE primeiro e a comanda de preparo depois. Com a Focus NFe, abra a notinha oficial e, em seguida, **Ver comanda de copa**. Os formatos de bobina são 58 mm e 80 mm. Cadastre as etapas em **Cardápio → Produtos → Instruções de preparo**. Cada pedido guarda as etapas vigentes no momento da compra. Em **Pedidos**, filtre por PDV ou Delivery e abra o pedido para consultar a nota e o envio.

A [migração de e-mails fiscais](supabase/migrations/202612040004_fiscal_delivery_email.sql) cria a fila de envio das próximas NFC-e autorizadas do delivery. Configure a Resend em **Marketing** e os CNPJs fiscais de Pix e cartão fornecidos pelo Mercado Pago em **Configurações → Fiscal**. O e-mail transacional vai para o endereço confirmado da conta, com PDF do emissor próprio ou link do DANFE oficial da Focus.

O [emissor próprio opcional](fiscal-service/README.md) oferece ambientes separados de homologação e produção. A emissão real depende da implantação do serviço fiscal, da validação em homologação e da ativação no painel. A configuração da Focus NFe continua disponível no mesmo submenu fiscal.

Em **Configurações → Fiscal**, selecione o emissor e abra **Como configurar e testar**. O passo a passo acompanha o emissor selecionado e explica quais campos preencher, como validar a autorização em homologação e o que conferir antes de habilitar as notas reais.

Em um **Supabase novo**, aplique primeiro a estrutura base do projeto. Em um banco existente, aplique apenas as migrações fiscais ainda pendentes, na ordem [fila fiscal](supabase/migrations/202612030002_fiscal_payment_outbox.sql) e [e-mails fiscais](supabase/migrations/202612040004_fiscal_delivery_email.sql). A ampliação do tutorial não altera o banco.

O sistema usa NFC-e modelo 65 para balcão e delivery local quando aplicável. Valide os códigos fiscais e cada canal em homologação. A emissão de produção usa o código de autorização fiscal disponibilizado pelo Mercado Pago. Consulte pendências e rejeições em **Emissões recentes**. A rotina diária consulta emissões com falha temporária.

## Coleta e entrega

1. Em **Pedidos do delivery**, vincule um entregador ativo e avance o pedido pago até **Pronto para coleta**. Use **Via de coleta** para imprimir o nome, o endereço e o código de retirada. A opção de reimpressão da notinha inclui essa via operacional quando aplicável e mantém o DANFE oficial em sua própria página.
2. Na aba **Função**, o entregador confirma a retirada com o código da via. Os links de Waze e Maps usam as coordenadas salvas no pedido quando a precisão estimada é de até 50 m. Nos demais casos, os aplicativos recebem o endereço disponível.
3. O cliente encontra o segundo código em **Pedidos**, no pedido que saiu para entrega. A confirmação no destino registra o horário e lança o valor da entrega no saldo existente do entregador.

Os códigos são gerados no servidor. A variável opcional `CREMOO_COURIER_CODE_SECRET` permite usar um segredo dedicado. Mantenha esse valor estável enquanto houver pedidos com códigos impressos ou em uso. Na ausência da variável, o servidor deriva os códigos da chave de serviço do Supabase.
