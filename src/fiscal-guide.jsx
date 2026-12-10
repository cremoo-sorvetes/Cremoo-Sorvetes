import React from 'react';

const goias = 'https://goias.gov.br/economia/nfc-e-nota-fiscal-do-consumidor-eletronica/';
const credentialing = 'https://goias.gov.br/economia/consultas-e-servicos-2/';
const paymentRules = 'https://goias.gov.br/economia/wp-content/uploads/sites/45/2026/05/Orientacoes_Integracao-Meios-de-Pgto-1.pdf';
const nativeGuide = 'https://github.com/cremoo-sorvetes/Cremoo-Sorvetes/blob/main/fiscal-service/README.md';
const focusGuide = 'https://doc.focusnfe.com.br/reference/ambiente';

function GuideLink({ href, children }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}

export function FiscalGuide({ native }) {
  return <details className="fiscal-guide">
    <summary>Como configurar e testar</summary>
    <ol>
      <li>
        <strong>Separe os dados do estabelecimento</strong>
        <p>Confirme com a contabilidade o credenciamento para NFC-e em Goiás, a inscrição estadual, o CNPJ do estabelecimento,
          o regime tributário (CRT), o município e seu código IBGE de sete dígitos, a natureza da operação e a tributação do cardápio.
          Tenha em mãos o certificado digital A1, a senha e os dados do CSC e de seu identificador para o ambiente usado.</p>
        <p><GuideLink href={goias}>Orientações oficiais de NFC-e</GuideLink> · <GuideLink href={credentialing}>Credenciamento e CSC</GuideLink></p>
      </li>
      <li>
        <strong>Conecte {native ? 'o emissor próprio' : 'a Focus NFe'} em homologação</strong>
        {native ? <>
          <p>O serviço fiscal roda em um host Docker com HTTPS e armazenamento persistente. A implantação de testes da MooBerry
            precisa apontar para esse serviço e usar um Supabase separado. A inscrição estadual, o endereço fiscal, a série,
            o próximo número e o CSC são configurados no serviço fiscal.</p>
          <p>No painel de testes, selecione <b>Emissor próprio → Homologação</b>. Preencha os dados do emitente, escolha o arquivo
            A1 (.pfx ou .p12) e informe a senha. Clique em <b>Gravar certificado A1</b> e depois em <b>Consultar status da SEFAZ</b>.
            O código 107 indica serviço disponível. A autorização de uma venda é o teste que confirma a emissão.</p>
          <p><GuideLink href={nativeGuide}>Guia técnico de implantação e variáveis</GuideLink></p>
        </> : <>
          <p>Na Focus NFe, cadastre o estabelecimento com o A1, sua senha e o CSC do ambiente. Neste painel,
            selecione <b>Focus NFe → Homologação</b> e cole o token de homologação. Preencha CNPJ, CRT, município,
            código IBGE e natureza da operação com os mesmos dados do cadastro fiscal.</p>
          <p><GuideLink href={focusGuide}>Ambientes da Focus NFe</GuideLink></p>
        </>}
      </li>
      <li>
        <strong>Preencha canais, pagamentos e tributação</strong>
        <ul>
          <li><b>PDV.</b> Selecione o tipo de Pix usado no balcão. Para as vendas integradas pela Point, preencha os CNPJs
            fiscais do Mercado Pago para Pix e cartão, conforme informado pelo próprio gateway. Valide com a contabilidade
            o uso da opção de pagamentos externos antes de habilitá-la.</li>
          <li><b>Delivery local.</b> Informe o CPF ou CNPJ do responsável fiscal pelo transporte, a modalidade de frete
            e os CNPJs fiscais do Mercado Pago para Pix e cartão em produção. Confira a configuração do Checkout Pro
            em <b>Configurações → Gateways</b>.</li>
          <li><b>Modelos fiscais e produtos.</b> Use <b>Novo modelo fiscal</b> para reutilizar os dados entre itens com a mesma tributação.
            Aplique o modelo aos produtos correspondentes e confira NCM, CFOP, origem e CST ou CSOSN do ICMS, CST de PIS e COFINS.
            Preencha CEST, GTIN e cBenef quando aplicável. Revise os adicionais vendidos avulsos e clique em <b>Salvar configuração fiscal</b>
            para gravar as alterações.</li>
        </ul>
        <p><GuideLink href={paymentRules}>Orientações de Goiás sobre a integração de pagamentos</GuideLink></p>
      </li>
      <li>
        <strong>Confirme o fluxo em homologação</strong>
        <p>Selecione o canal de teste, marque <b>Ativar emissão automática</b> e salve. Faça uma nova venda de teste no PDV
          com pagamento em dinheiro para validar primeiro a emissão. Abra <b>Emissões recentes</b> e procure o número do pedido.
          Confirme o status <b>Autorizada</b>, confira chave, protocolo, itens, totais e forma de pagamento no XML e abra o DANFE.</p>
        <p>O teste em dinheiro valida o emissor. Para validar o fluxo completo de Pix, cartão ou delivery, a venda também precisa
          passar pela confirmação do gateway. A integração atual da MooBerry exige credenciais de produção do Mercado Pago.
          Trate os testes fiscais e os testes de pagamentos como etapas distintas.</p>
        {native && <p>Confira a impressão na bobina usada pela loja, 58 ou 80 mm. Ainda no ambiente de testes,
          valide a reconsulta da mesma venda, o cancelamento e a exportação do XML.</p>}
      </li>
      <li>
        <strong>Ative a produção e acompanhe os primeiros pedidos</strong>
        {native ? <p>Use uma segunda instância fiscal com URL HTTPS, token, chave de criptografia e volume próprios.
          A Vercel de produção também precisa acessar o serviço de homologação para conferir uma NFC-e autorizada do mesmo CNPJ.
          No painel real, selecione <b>Produção · notas reais</b>, grave o A1 no serviço de produção, confira a conexão e marque a confirmação de emissão real.</p>
          : <p>O painel exige uma NFC-e autorizada em homologação para o mesmo CNPJ registrada no banco da instalação.
            Selecione <b>Produção · notas reais</b> e informe o token de produção da Focus NFe.</p>}
        <p>Após a validação, habilite os canais desejados e salve. A emissão passa a valer para novas vendas confirmadas.
          No PDV, confira a impressão após a autorização. No delivery, confira o envio da nota pelo pedido já pago e autorizado
          em produção. O envio por e-mail depende da Resend configurada em <b>Configurações → Marketing</b>.</p>
        {native && <p>Valide com a contabilidade se a operação exige IBS/CBS ou outra regra fora dos perfis implementados.
          O emissor próprio cobre CSOSN 102, 103, 300 e 400 e CST de PIS/COFINS de 04 a 09. Consulte os limites no guia técnico.</p>}
      </li>
    </ol>
    <h3>Se uma nota não for autorizada</h3>
    <ul>
      <li><b>Na fila ou Aguardando consulta.</b> Atualize a lista e use <b>Consultar ou tentar novamente</b> no mesmo pedido
        quando o botão estiver disponível.</li>
      <li><b>Requer correção.</b> Leia o código e a mensagem do emissor. Corrija o dado indicado, salve e tente novamente no mesmo pedido.</li>
      <li><b>Pagamento eletrônico pendente.</b> Confira se o pagamento consta como confirmado na conta correta do Mercado Pago
        e se o gateway disponibilizou a autorização fiscal. A confirmação do pagamento e a autorização da nota são etapas distintas.</li>
    </ul>
  </details>;
}
