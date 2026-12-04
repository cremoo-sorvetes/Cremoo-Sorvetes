<?php
declare(strict_types=1);

require __DIR__ . '/Nfce.php';

$mode = fiscalEnvironment();
$url = rtrim((string)(getenv('FISCAL_CREMOO_URL') ?: ($mode === 'homologation' ? getenv('FISCAL_CREMOO_TEST_URL') : '')), '/');
$target = parse_url($url);
$token = (string)getenv('FISCAL_API_TOKEN');
if (($target['scheme'] ?? '') !== 'https' || !isset($target['host']) || isset($target['user']) || isset($target['pass'])
    || isset($target['fragment']) || isset($target['query']) || strlen($token) < 32) {
    fwrite(STDERR, "Configure a URL HTTPS da loja deste ambiente e o token do serviço fiscal.\n");
    exit(1);
}

while (true) {
    $request = curl_init($url . '/api/fiscal?worker=native&mode=' . $mode);
    curl_setopt_array($request, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => '{}',
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $token, 'Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 20,
    ]);
    curl_exec($request);
    $status = curl_getinfo($request, CURLINFO_RESPONSE_CODE);
    unset($request);
    if ($status !== 200) fwrite(STDERR, "Fila fiscal indisponível (HTTP $status).\n");
    sleep($status === 200 ? 15 : 45);
}
