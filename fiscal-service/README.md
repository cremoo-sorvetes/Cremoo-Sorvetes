# Emissor próprio da MooBerry

O serviço é opcional. A Focus NFe continua disponível em **Configurações → Fiscal**. O serviço próprio usa PHP, NFePHP e SOAP com autenticação mútua para acessar a SEFAZ GO. Na opção **Emissor próprio**, o campo **Ambiente** permite escolher homologação ou produção para NFC-e modelo 65.

## Implantação para homologação

1. Suba o Dockerfile em um host próprio. Use uma única instância com volume privado e persistente montado em `/var/lib/cremoo-fiscal`. Publique o serviço atrás de um proxy HTTPS. O serviço PHP embutido atende o piloto e não deve ser exposto diretamente na internet.
2. Configure os segredos e dados abaixo no host. Guarde a chave de armazenamento separadamente dos backups. O SQLite contém o controle de série, números, documentos e respostas fiscais criptografadas.
3. Use um Supabase separado e uma implantação de testes da MooBerry. Configure na Vercel `CREMOO_FISCAL_NATIVE_URL`, `CREMOO_FISCAL_NATIVE_TOKEN` com o mesmo valor de `FISCAL_API_TOKEN` e `CREMOO_FISCAL_NATIVE_ALLOW_SHOP_TESTS=1`.
4. Em **Configurações → Fiscal → Emissor próprio**, carregue o A1 de homologação, consulte o status da SEFAZ e configure os produtos com a contabilidade. A ativação exige a confirmação de serviço disponível no mesmo CNPJ. As notas já encaminhadas à Focus permanecem associadas à Focus.
5. Em um segundo processo, execute `php src/worker.php` com o mesmo `FISCAL_API_TOKEN` e `FISCAL_CREMOO_URL` apontando para a origem HTTPS da implantação de testes. Ele consulta a fila do Supabase pela API da Vercel e retoma as tentativas pendentes.
6. Valide emissão, consulta após perda de resposta, cancelamento, inutilização e impressão. Use uma série de testes validada com a contabilidade. O PDF térmico da MooBerry usa o XML autorizado para montar o DANFE e está disponível em 58 mm e 80 mm. Use a largura correspondente no driver da impressora, com escala de 100%.

| Variável do serviço | Valor |
| --- | --- |
| `FISCAL_API_TOKEN` | Token aleatório com pelo menos 32 caracteres, compartilhado com o servidor Vercel de teste. |
| `FISCAL_STORAGE_KEY` | Chave aleatória de 32 bytes em Base64. Use `openssl rand -base64 32`. |
| `FISCAL_ISSUER_JSON` | Objeto com `cnpj`, `ie`, `name`, `municipality` (IBGE), `city`, `street`, `number`, `district`, `cep`, `series` e `firstNumber`. Use dados do estabelecimento credenciado. |
| `FISCAL_ENVIRONMENT` | `homologation` (padrão) ou `production`. Cada instância atende um único ambiente. |
| `FISCAL_CSC` e `FISCAL_CSC_ID` | Credenciais do ambiente selecionado. Preencha as duas em produção para o QR Code v2 usado pela versão instalada do NFePHP em Goiás. |
| `FISCAL_DATA_DIR` | Diretório de persistência. O padrão no container é `/var/lib/cremoo-fiscal`. |

## Implantação para notas reais

1. Conclua os testes de homologação pelo emissor próprio para o mesmo CNPJ da produção. Mantenha o histórico autorizado disponível no serviço de testes, com acesso autenticado pela Vercel.
2. Suba uma segunda instância privada atrás de HTTPS com `FISCAL_ENVIRONMENT=production`, em outra origem. Use token, chave de criptografia e volume persistente exclusivos de produção. Informe a série e o próximo número para esse estabelecimento com a contabilidade. Se migrar de outro emissor, confira a numeração já utilizada e conclua as emissões pendentes antes da troca.
3. Na implantação de produção da Vercel, configure `CREMOO_FISCAL_NATIVE_PRODUCTION_URL` e `CREMOO_FISCAL_NATIVE_PRODUCTION_TOKEN`. Configure também `CREMOO_FISCAL_NATIVE_URL` e `CREMOO_FISCAL_NATIVE_TOKEN` com os dados da homologação para verificar seu histórico. Reserve `CREMOO_FISCAL_NATIVE_ALLOW_SHOP_TESTS=1` à implantação de testes. Execute o worker de produção com `FISCAL_CREMOO_URL` apontando para a loja real.
4. No painel real, selecione **Emissor próprio → Produção · notas reais**. Instale o A1 do CNPJ credenciado e consulte a SEFAZ. Após a validação fiscal, marque a emissão automática, confirme o envio de notas reais e salve. A ativação afeta as próximas vendas confirmadas nos canais selecionados.

Os tipos tributários implementados são CSOSN 102, 103, 300 e 400 e CST de PIS/COFINS 04 a 09. Configure os códigos de cada produto com a contabilidade. Operações que exigem grupos adicionais dependem de implementação e homologação específicas.

Os grupos IBS/CBS, outros perfis tributários, o modelo 55 e a contingência offline ainda não são suportados pelo emissor próprio. O histórico disponibiliza o XML autorizado individual, e o painel exporta até 200 XMLs autorizados por mês em um ZIP, sujeito ao limite de tamanho. Respostas, protocolos e eventos do serviço ficam registrados no SQLite para auditoria e recuperação.
