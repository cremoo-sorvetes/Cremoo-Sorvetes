<?php
declare(strict_types=1);

use NFePHP\NFe\Make;
use NFePHP\NFe\Tools;

const SCHEMA_SET = 'PL_010_V1.30';
const HM_BUYER = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const HM_ITEM = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

function fiscalEnvironment(): string
{
    $mode = getenv('FISCAL_ENVIRONMENT');
    if ($mode === false || $mode === 'homologation') return 'homologation';
    if ($mode === 'production') return 'production';
    throw new DomainException('Configure um ambiente fiscal válido no serviço.');
}

function fiscalTpAmb(): int
{
    return fiscalEnvironment() === 'production' ? 1 : 2;
}

function fiscalDom(string $xml): DOMDocument
{
    $dom = new DOMDocument();
    if (stripos($xml, '<!DOCTYPE') !== false || !@$dom->loadXML($xml, LIBXML_NONET)) {
        throw new RuntimeException('XML fiscal inválido.');
    }
    return $dom;
}

function xpathText(DOMXPath $xpath, string $path, ?DOMNode $node = null): string
{
    return trim($xpath->evaluate('string(' . $path . ')', $node));
}

function makeNfce(array $invoice, array $issuer, int $number, Tools $tools): string
{
    if (($invoice['cnpj_emitente'] ?? '') !== $issuer['cnpj']
        || ($invoice['codigo_municipio_emitente'] ?? '') !== $issuer['municipality']
        || !in_array((string)($invoice['regime_tributario_emitente'] ?? ''), ['1', '4'], true)) {
        throw new DomainException('Confira CNPJ, município e CRT. O emissor próprio aceita os perfis implementados do Simples Nacional e MEI.');
    }
    $make = new Make();
    $make->taginfNFe((object)['versao' => '4.00']);
    $localDelivery = ($invoice['presenca_comprador'] ?? '') === '4';
    $now = new DateTimeImmutable('now', new DateTimeZone('America/Sao_Paulo'));
    $make->tagide((object)[
        'cUF' => 52, 'cNF' => str_pad((string)random_int(1, 99999999), 8, '0', STR_PAD_LEFT),
        'natOp' => $invoice['natureza_operacao'], 'mod' => 65, 'serie' => $issuer['series'], 'nNF' => $number,
        'dhEmi' => $now->format(DATE_ATOM), 'tpNF' => 1, 'idDest' => 1, 'cMunFG' => $issuer['municipality'],
        'tpImp' => 4, 'tpEmis' => 1, 'tpAmb' => fiscalTpAmb(), 'finNFe' => 1, 'indFinal' => 1,
        'indPres' => $localDelivery ? 4 : 1, 'indIntermed' => $localDelivery ? 0 : null, 'procEmi' => 0, 'verProc' => 'MooBerry 1.0',
    ]);
    $make->tagemit((object)[
        'CNPJ' => $issuer['cnpj'], 'xNome' => $issuer['name'], 'IE' => $issuer['ie'], 'CRT' => $invoice['regime_tributario_emitente'],
    ]);
    $make->tagenderEmit((object)[
        'xLgr' => $issuer['street'], 'nro' => $issuer['number'], 'xBairro' => $issuer['district'],
        'cMun' => $issuer['municipality'], 'xMun' => $issuer['city'], 'CEP' => $issuer['cep'], 'UF' => 'GO', 'cPais' => 1058, 'xPais' => 'BRASIL',
    ]);
    if (!empty($invoice['cpf_destinatario'])) {
        $make->tagdest((object)[
            'CPF' => $invoice['cpf_destinatario'],
            'xNome' => fiscalTpAmb() === 2 ? HM_BUYER : ($invoice['nome_destinatario'] ?? null),
            'indIEDest' => 9,
        ]);
        if ($localDelivery) {
            $make->tagenderDest((object)[
                'xLgr' => $invoice['logradouro_destinatario'], 'nro' => $invoice['numero_destinatario'],
                'xCpl' => $invoice['complemento_destinatario'] ?? null, 'xBairro' => $invoice['bairro_destinatario'],
                'cMun' => $invoice['codigo_municipio_destinatario'], 'xMun' => $invoice['municipio_destinatario'],
                'CEP' => $invoice['cep_destinatario'], 'UF' => 'GO', 'cPais' => 1058, 'xPais' => 'BRASIL',
            ]);
        }
    } elseif ($localDelivery) {
        throw new DomainException('Identifique o destinatário para o delivery.');
    }
    if (empty($invoice['items']) || empty($invoice['formas_pagamento'])) {
        throw new DomainException('A nota exige produtos e pagamentos.');
    }
    foreach ($invoice['items'] as $index => $line) {
        $item = $index + 1;
        $csosn = (string)($line['icms_situacao_tributaria'] ?? '');
        $pis = (string)($line['pis_situacao_tributaria'] ?? '');
        $cofins = (string)($line['cofins_situacao_tributaria'] ?? '');
        if (!in_array($csosn, ['102', '103', '300', '400'], true)
            || !preg_match('/^0[4-9]$/', $pis) || !preg_match('/^0[4-9]$/', $cofins)) {
            throw new DomainException('O perfil tributário deste item exige um grupo ainda não homologado no emissor próprio.');
        }
        $make->tagprod((object)[
            'item' => $item, 'cProd' => $line['codigo_produto'], 'xProd' => fiscalTpAmb() === 2 && $item === 1 ? HM_ITEM : $line['descricao'],
            'cEAN' => $line['codigo_barras_comercial'] ?? 'SEM GTIN', 'cEANTrib' => $line['codigo_barras_tributavel'] ?? 'SEM GTIN',
            'NCM' => $line['codigo_ncm'], 'CFOP' => $line['cfop'], 'uCom' => $line['unidade_comercial'],
            'qCom' => $line['quantidade_comercial'], 'vUnCom' => $line['valor_unitario_comercial'], 'vProd' => $line['valor_bruto'],
            'uTrib' => $line['unidade_tributavel'], 'qTrib' => $line['quantidade_tributavel'], 'vUnTrib' => $line['valor_unitario_tributavel'],
            'vFrete' => (float)$line['valor_frete'] > 0 ? $line['valor_frete'] : null,
            'vDesc' => (float)$line['valor_desconto'] > 0 ? $line['valor_desconto'] : null,
            'cBenef' => $line['codigo_beneficio_fiscal'] ?? null, 'indTot' => 1,
        ]);
        if (!empty($line['cest'])) {
            $make->tagCEST((object)['item' => $item, 'CEST' => $line['cest']]);
        }
        $make->tagimposto((object)['item' => $item]);
        $make->tagICMSSN((object)['item' => $item, 'orig' => $line['icms_origem'], 'CSOSN' => $csosn]);
        $make->tagPIS((object)['item' => $item, 'CST' => $pis]);
        $make->tagCOFINS((object)['item' => $item, 'CST' => $cofins]);
    }
    $make->tagICMSTot((object)[
        'vProd' => $invoice['valor_produtos'], 'vFrete' => $invoice['valor_frete'],
        'vDesc' => $invoice['valor_desconto'], 'vNF' => $invoice['valor_total'],
    ]);
    $make->tagtransp((object)['modFrete' => $invoice['modalidade_frete']]);
    if ($localDelivery) {
        $make->tagtransporta((object)['CNPJ' => $invoice['cnpj_transportador'] ?? null, 'CPF' => $invoice['cpf_transportador'] ?? null]);
    }
    $make->tagpag((object)[]);
    foreach ($invoice['formas_pagamento'] as $payment) {
        $make->tagdetPag((object)[
            'tPag' => $payment['forma_pagamento'], 'vPag' => $payment['valor_pagamento'],
            'tpIntegra' => $payment['tipo_integracao'] ?? null, 'CNPJ' => $payment['cnpj_credenciadora'] ?? null,
            'cAut' => $payment['numero_autorizacao'] ?? null,
        ]);
    }
    $xml = $tools->signNFe($make->getXML());
    $schema = __DIR__ . '/../vendor/nfephp-org/sped-nfe/schemes/' . SCHEMA_SET . '/nfe_v4.00.xsd';
    if (!is_file($schema) || !@fiscalDom($xml)->schemaValidate($schema)) {
        throw new DomainException('O XML não passou pela validação do schema oficial.');
    }
    return $xml;
}
