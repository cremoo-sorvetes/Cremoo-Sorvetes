# Emissor próprio da CREMOO

O serviço é opcional. A Focus NFe continua disponível em **Configurações → Fiscal**. O serviço próprio usa PHP, NFePHP e SOAP com autenticação mútua para acessar a SEFAZ GO. O piloto permite exclusivamente NFC-e modelo 65 em homologação.

## Implantação para homologação

1. Suba o Dockerfile em um host próprio. Use uma única instância com volume privado e persistente montado em `/var/lib/cremoo-fiscal`. Publique o serviço atrás de um proxy HTTPS. O serviço PHP embutido atende o piloto e não deve ser exposto diretamente na internet.
2. Configure os segredos e dados abaixo no host. Guarde a chave de armazenamento separadamente dos backups. O SQLite contém o controle de série, números, documentos e respostas fiscais criptografadas.
3. Use um Supabase separado e uma implantação de testes da CREMOO. Configure na Vercel `CREMOO_FISCAL_NATIVE_URL`, `CREMOO_FISCAL_NATIVE_TOKEN` com o mesmo valor de `FISCAL_API_TOKEN` e `CREMOO_FISCAL_NATIVE_ALLOW_SHOP_TESTS=1`.
4. Em **Configurações → Fiscal → Emissor próprio**, carregue o A1 de homologação, consulte o status da SEFAZ e configure os produtos com a contabilidade. A ativação exige a confirmação de serviço disponível no mesmo CNPJ. As notas já encaminhadas à Focus permanecem associadas à Focus.
5. Em um segundo processo do mesmo container, execute `php src/worker.php` com o mesmo `FISCAL_API_TOKEN` e `FISCAL_CREMOO_TEST_URL` apontando para a origem HTTPS da implantação de testes. Ele consulta a fila do Supabase pela API da Vercel e retoma as tentativas pendentes.
6. Valide emissão, consulta após perda de resposta, cancelamento, inutilização e impressão. Use uma série de testes validada com a contabilidade. O PDF tem opções de 58 mm e 80 mm e pode ser impresso usando o driver da impressora.

| Variável do serviço | Valor |
| --- | --- |
| `FISCAL_API_TOKEN` | Token aleatório com pelo menos 32 caracteres, compartilhado com o servidor Vercel de teste. |
| `FISCAL_STORAGE_KEY` | Chave aleatória de 32 bytes em Base64. Use `openssl rand -base64 32`. |
| `FISCAL_ISSUER_JSON` | Objeto com `cnpj`, `ie`, `name`, `municipality` (IBGE), `city`, `street`, `number`, `district`, `cep`, `series` e `firstNumber`. Use dados do estabelecimento credenciado. |
| `FISCAL_CSC` e `FISCAL_CSC_ID` | Credenciais de homologação quando o leiaute selecionado as exigir. São dispensadas pelo NFePHP para QR Code v3. |
| `FISCAL_DATA_DIR` | Diretório de persistência. O padrão no container é `/var/lib/cremoo-fiscal`. |

Os tipos tributários implementados nesta etapa são os grupos do Simples Nacional sem cálculo de ICMS (CSOSN 102, 103, 300 e 400) e PIS/COFINS sem cálculo percentual (CST 04 a 09). O usuário deve configurar os códigos de cada produto. Operações que precisem de grupos fiscais adicionais exigem evolução do motor e homologação específica.

A promoção para produção, os grupos IBS/CBS e outros perfis tributários, o modelo 55 e a contingência offline ficam fora deste piloto. O histórico disponibiliza o XML autorizado individual, e o painel exporta até 200 XMLs autorizados por mês em um ZIP, sujeito ao limite de tamanho. Respostas, protocolos e eventos do serviço ficam registrados no SQLite para auditoria e recuperação.
