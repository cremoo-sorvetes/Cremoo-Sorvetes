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

## Vercel

Importe `cremoo-sorvetes/Cremoo-Sorvetes` com a branch `main` e a raiz padrão. Use **Vite** e **Node.js 22.x**. Configure as variáveis antes do primeiro deploy.

| Variável | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | URL do projeto Supabase |
| `VITE_SUPABASE_ANON_KEY` | Chave pública `publishable` ou `anon` |
| `SUPABASE_URL` | A mesma URL do projeto |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave de servidor `secret` ou `service_role` |
| `CREMOO_DELIVERY_RETURN_URL` | URL HTTPS do delivery. Se omitida, usa o domínio de produção exposto pela Vercel |
| `CREMOO_ASAAS_WEBHOOK_TOKEN` | Token dedicado, compartilhado entre o webhook do Asaas e o servidor |
| `CRON_SECRET` | Segredo aleatório exclusivo do agendamento diário, com pelo menos 32 caracteres |

As variáveis com prefixo `VITE_` são públicas. Mantenha as demais somente nas configurações da Vercel.

## Atividade diária no Supabase

O Cron da Vercel faz uma consulta leve ao banco uma vez por dia na implantação de produção. Ele usa `CRON_SECRET`, configurado no ambiente **Production** da Vercel. O agendamento reduz o risco de pausa no plano Free. A garantia contra pausa por inatividade depende de um [plano pago do Supabase](https://supabase.com/docs/guides/platform/free-project-pausing). Se o projeto estiver pausado, retome-o pelo painel do Supabase.

## Pagamentos e dados

- No painel da loja, configure o Asaas em **Configurações → Gateways → Asaas**. O ambiente e a chave cadastrados também são usados no checkout online do delivery.
- Em **Configurações → Gateways → Stone Connect**, informe o StoneCode e a Secret Key correspondente. O teste consulta a API Pagar.me. A operação da maquininha no PDV exige habilitação pela Stone e integração transacional do terminal.
- Em **Configurações → Marketing → Resend**, informe um remetente de domínio verificado e uma chave com permissão de envio. A validação envia uma mensagem de teste para o simulador da Resend.
- No Asaas, aponte o webhook para `https://SEU-DOMINIO/api/delivery-payment/webhook` e ative `CHECKOUT_PAID`, `CHECKOUT_CANCELED` e `CHECKOUT_EXPIRED`. Informe o mesmo token dedicado cadastrado na Vercel. A URL precisa aceitar as chamadas do Asaas.
- Comece no ambiente **Sandbox**. Valide a criação de pedidos, a confirmação do pagamento e a emissão de boletos antes de usar credenciais de produção.
- O catálogo e os registros começam vazios. Cadastre os produtos, acompanhamentos e estoque reais no painel da loja. Registros antigos do navegador não são importados automaticamente.
- Débito e crédito em maquininha integrada no PDV ainda dependem da operadora e do modelo do terminal. Pagamentos externos continuam disponíveis no PDV.

## Emissão fiscal em Goiás

O [emissor próprio opcional](fiscal-service/README.md) oferece ambientes separados de homologação e produção. A emissão real depende da implantação do serviço fiscal, da validação em homologação e da ativação no painel. A configuração da Focus NFe continua disponível no mesmo submenu fiscal.

Em um Supabase existente, aplique a [migração da fila fiscal](supabase/migrations/202612030002_fiscal_payment_outbox.sql) no SQL Editor antes de ativar a emissão. Em **Configurações → Emissão fiscal · SEFAZ GO**, abra **Como configurar e testar**. Registre o certificado e o CSC por ambiente na Focus NFe.

O sistema usa NFC-e modelo 65 para balcão e delivery local quando aplicável. Valide os códigos fiscais e cada canal em homologação. O cartão do checkout online e o terminal do PDV dependem dos dados fiscais da operadora. Consulte rejeições e reenvie após corrigir em **Emissões recentes**. A rotina diária do Supabase também consulta emissões com falha temporária.
