# Cremoo Sorvetes

Delivery, PDV, caixa, estoque e relatórios da Cremoo. A aplicação usa Vercel Functions e Supabase. Para desenvolvimento local com as funções, execute `npm ci` e `vercel dev` com as variáveis de um projeto Supabase configuradas.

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

## E-mails da CREMOO

- No Supabase, em **Authentication → Emails**, configure o [SMTP da Resend](https://supabase.com/docs/guides/auth/auth-smtp) com um domínio verificado e mantenha a confirmação de cadastro habilitada. Configure a **Site URL** com o endereço público da loja para carregar a marca nos e-mails.
- Em **Email Templates**, copie [signup.html](supabase/templates/signup.html) para **Confirm signup**, com o assunto `Seu código de cadastro CREMOO`. Copie [recovery.html](supabase/templates/recovery.html) para **Reset password**, com o assunto `Seu código de recuperação CREMOO`. Preserve `{{ .Token }}`, que o Supabase substitui pelo código de uso único.
- Em **Configurações → Marketing**, visualize e baixe os dez modelos. Para uma prévia personalizada, selecione um cliente com e-mail confirmado e adesão em **Meu perfil → Preferências de e-mail**. Configure `CREMOO_PUBLIC_URL` na Vercel se a loja usar um domínio próprio. Esse domínio aparece nos links e nas imagens do e-mail.
- A segmentação usa pedidos concluídos no PDV ou pagos no delivery, tempo desde a última compra, intervalo entre dias de compra e produtos que se repetem. Faixa etária, gênero e relacionamento são opcionais e vêm do perfil informado pelo cliente.
- Em **Configurações → Marketing → Campanhas automáticas**, escolha o modelo, o assunto, a mensagem e o cupom de cada comportamento. Assunto e mensagem aceitam `{nome}`, `{favorito}`, `{dias}` e `{pedidos}`. O painel permite revisar a campanha de um cliente antes de habilitar o envio.
- Para ativar, configure a Resend, o `CRON_SECRET` do agendamento e o `CREMOO_MARKETING_SECRET` com pelo menos 32 caracteres aleatórios na Vercel. Habilite os tipos desejados e o envio automático no painel. A rotina diária processa até cinco tentativas por execução e só inclui contas com e-mail confirmado e adesão atual. Links assinados permitem descadastro.
- Em **Cupons de desconto**, defina porcentagem ou valor fixo, mínimo em produtos, vencimento e público. Cada código pode ser usado uma vez por conta no delivery. Um cupom exclusivo é validado no servidor com a conta logada; pedidos cancelados ou expirados liberam o uso.
- Em **Clientes**, consulte o comportamento, o produto mais pedido e o último celular identificado ao finalizar um delivery. A identificação é a família do aparelho e, quando disponibilizado pelo navegador, o modelo. O sistema não usa número de telefone, identificador de aparelho ou resolução de tela para identificá-lo.

## Atividade diária no Supabase

O Cron da Vercel faz uma consulta leve ao banco uma vez por dia na implantação de produção. Ele usa `CRON_SECRET`, configurado no ambiente **Production** da Vercel. O agendamento reduz o risco de pausa no plano Free. A garantia contra pausa por inatividade depende de um [plano pago do Supabase](https://supabase.com/docs/guides/platform/free-project-pausing). Se o projeto estiver pausado, retome-o pelo painel do Supabase.

## Pagamentos e dados

- O delivery cobra exclusivamente pela Stone / Pagar.me. Em **Configurações → Gateways → Stone Connect**, escolha **Produção**, informe o StoneCode e a Secret Key Pagar.me e clique em **Testar conexão e salvar**. A conta precisa ter acesso a links de pagamento por Pix e cartão. No Pagar.me, configure os eventos `order.paid`, `order.payment_failed` e `order.canceled` em `https://SEU-DOMINIO/api/delivery-payment/stone-webhook?token=SEU_TOKEN`. O sistema confirma o resultado consultando a API.
- Em **Configurações → Gateways → Stone Banking**, selecione o ambiente e informe o `account_id` da Conta Stone e o prazo do boleto. Cadastre na Vercel `CREMOO_STONE_BANKING_SANDBOX_CLIENT_ID` e `CREMOO_STONE_BANKING_SANDBOX_PRIVATE_KEY` para teste, ou `CREMOO_STONE_BANKING_PRODUCTION_CLIENT_ID` e `CREMOO_STONE_BANKING_PRODUCTION_PRIVATE_KEY` para operações reais. A chave é o PEM privado RSA correspondente à chave pública registrada na [Stone OpenBank](https://docs.openbank.stone.com.br/docs/guias/token-de-acesso/).
- Com Banking configurado, o fechamento emite boletos de depósito pela Stone. Em **Clientes**, o administrador pode confirmar o envio por Pix dos saldos vencidos de entregadores e das comissões de influencers. Consulte o repasse pendente até a Stone confirmar a liquidação. Pix de sandbox fica fora do saldo real.
- Valide o checkout em uma implantação e banco de testes separados com `CREMOO_STONE_ALLOW_SANDBOX_CHECKOUT=1`. Confira Pix, crédito, webhook e estoque antes de ativar o checkout no site real. Valide também a emissão, registro e exportação de boleto e a sequência de criação, confirmação e liquidação do Pix de repasse.
- Em **Configurações → Marketing → Resend**, informe um remetente de domínio verificado e uma chave com permissão de envio. A validação envia uma mensagem de teste para o simulador da Resend.
- O catálogo e os registros começam vazios. Cadastre os produtos, acompanhamentos e estoque reais no painel da loja. Registros antigos do navegador não são importados automaticamente.
- Débito e crédito em maquininha integrada no PDV ainda dependem da operadora e do modelo do terminal. Pagamentos externos continuam disponíveis no PDV.

## Emissão fiscal em Goiás

No PDV, com o emissor próprio, aguarde a autorização da NFC-e e use **Imprimir notinha e comanda**. O PDF coloca o DANFE primeiro e a comanda de preparo depois. Com a Focus NFe, abra a notinha oficial e, em seguida, **Ver comanda de copa**. Os formatos de bobina são 58 mm e 80 mm. Cadastre as etapas em **Cardápio → Produtos → Instruções de preparo**. Cada pedido guarda as etapas vigentes no momento da compra. Em **Pedidos**, filtre por PDV ou Delivery e abra o pedido para consultar a nota e o envio.

A [migração de e-mails fiscais](supabase/migrations/202612040004_fiscal_delivery_email.sql) cria a fila de envio das próximas NFC-e autorizadas do delivery. Configure a Resend em **Marketing** e os CNPJs fiscais de Pix e crédito fornecidos pela Stone em **Configurações → Fiscal**. O e-mail transacional vai para o endereço confirmado da conta, com PDF do emissor próprio ou link do DANFE oficial da Focus.

O [emissor próprio opcional](fiscal-service/README.md) oferece ambientes separados de homologação e produção. A emissão real depende da implantação do serviço fiscal, da validação em homologação e da ativação no painel. A configuração da Focus NFe continua disponível no mesmo submenu fiscal.

Em um Supabase existente, aplique a [migração da fila fiscal](supabase/migrations/202612030002_fiscal_payment_outbox.sql) no SQL Editor antes de ativar a emissão. Em **Configurações → Emissão fiscal · SEFAZ GO**, abra **Como configurar e testar**. Registre o certificado e o CSC por ambiente na Focus NFe.

O sistema usa NFC-e modelo 65 para balcão e delivery local quando aplicável. Valide os códigos fiscais e cada canal em homologação. A emissão de produção consulta o pagamento da Stone e usa o identificador retornado para a forma correspondente. Consulte rejeições em **Emissões recentes**. A rotina diária consulta emissões com falha temporária.
