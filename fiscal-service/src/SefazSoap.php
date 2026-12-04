<?php
declare(strict_types=1);

use NFePHP\Common\Soap\SoapBase;
use NFePHP\Common\Soap\SoapInterface;

final class SefazSoap extends SoapBase implements SoapInterface
{
    public function send($url, $operation = '', $action = '', $soapver = SOAP_1_2, $parameters = [], $namespaces = [], $request = '', $soapheader = null)
    {
        $target = parse_url($url);
        $host = fiscalTpAmb() === 1 ? 'nfe.sefaz.go.gov.br' : 'homolog.sefaz.go.gov.br';
        if (($target['scheme'] ?? '') !== 'https' || ($target['host'] ?? '') !== $host
            || isset($target['user']) || isset($target['port'])) {
            throw new RuntimeException('Endpoint SEFAZ fora do ambiente configurado.');
        }
        $envelope = $this->makeEnvelopeSoap($request, $namespaces, $soapver, $soapheader);
        $handle = curl_init($url);
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $envelope,
            CURLOPT_HTTPHEADER => ['Content-Type: application/soap+xml; charset=utf-8; action="' . $action . '"'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSLCERT_BLOB => (string)$this->certificate,
            CURLOPT_SSLKEY_BLOB => (string)$this->certificate->privateKey,
        ]);
        $response = curl_exec($handle);
        if (!is_string($response) || curl_getinfo($handle, CURLINFO_RESPONSE_CODE) !== 200) {
            throw new RuntimeException('A SEFAZ não confirmou a comunicação TLS.');
        }
        $dom = fiscalDom($response);
        $xpath = new DOMXPath($dom);
        $xml = $xpath->query('/*[namespace-uri()="http://www.portalfiscal.inf.br/nfe"] | /*[local-name()="Envelope"]/*[local-name()="Body"]//*[namespace-uri()="http://www.portalfiscal.inf.br/nfe"]')->item(0);
        if ($xml === null) throw new RuntimeException('Resposta da SEFAZ fora do formato esperado.');
        return $dom->saveXML($xml);
    }
}
