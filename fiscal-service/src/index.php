<?php
declare(strict_types=1);

use NFePHP\Common\Certificate;
use NFePHP\DA\NFe\Danfce;
use NFePHP\NFe\Complements;
use NFePHP\NFe\Tools;

require __DIR__ . '/../vendor/autoload.php';
require __DIR__ . '/Nfce.php';
require __DIR__ . '/SefazSoap.php';

ini_set('display_errors', '0');
ini_set('default_socket_timeout', '8');
umask(0077);

function jsonResponse(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function encryptFiscal(string $plain, string $key): string
{
    $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
    return base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, $key));
}

function decryptFiscal(string $value, string $key): string
{
    $bytes = base64_decode($value, true);
    $length = SODIUM_CRYPTO_SECRETBOX_NONCEBYTES;
    $plain = $bytes && strlen($bytes) >= $length + SODIUM_CRYPTO_SECRETBOX_MACBYTES
        ? sodium_crypto_secretbox_open(substr($bytes, $length), substr($bytes, 0, $length), $key) : false;
    if ($plain === false) {
        throw new RuntimeException('Arquivo fiscal indisponível.');
    }
    return $plain;
}

function issuerConfiguration(): array
{
    $data = json_decode(getenv('FISCAL_ISSUER_JSON') ?: '{}', true, 16, JSON_THROW_ON_ERROR);
    foreach (['cnpj', 'ie', 'name', 'municipality', 'city', 'street', 'number', 'district', 'cep', 'series', 'firstNumber'] as $field) {
        if (!isset($data[$field]) || !is_scalar($data[$field]) || trim((string)$data[$field]) === '') {
            throw new DomainException('Complete o cadastro do emitente no serviço fiscal.');
        }
    }
    $data['cnpj'] = (string)$data['cnpj'];
    $data['municipality'] = (string)$data['municipality'];
    if (!preg_match('/^\d{14}$/D', $data['cnpj']) || !preg_match('/^52\d{5}$/D', $data['municipality'])
        || !preg_match('/^\d{9}$/D', (string)$data['ie']) || !preg_match('/^\d{8}$/D', (string)$data['cep'])
        || filter_var($data['series'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 889]]) === false
        || filter_var($data['firstNumber'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 999999999]]) === false) {
        throw new DomainException('Confira CNPJ, IE, município, CEP, série e numeração no serviço fiscal.');
    }
    return $data;
}

function certificateData(string $pfx, string $password, array $issuer): array
{
    try { $cert = Certificate::readPfx($pfx, $password); }
    catch (Throwable) { throw new DomainException('Certificado A1 ou senha inválidos.'); }
    if ($cert->getCnpj() !== $issuer['cnpj'] || $cert->isExpired() || $cert->getValidFrom() > new DateTimeImmutable()) {
        throw new DomainException('O certificado está fora da validade ou pertence a outro CNPJ.');
    }
    return [$cert, ['cnpj' => $issuer['cnpj'], 'validUntil' => $cert->getValidTo()->format(DATE_ATOM)]];
}

function openTools(PDO $db, string $key, array $issuer): Tools
{
    $record = $db->query("SELECT value FROM settings WHERE name = 'certificate'")->fetchColumn();
    if (!$record) {
        throw new DomainException('Cadastre o certificado A1 no painel.');
    }
    $data = json_decode(decryptFiscal($record, $key), true, 8, JSON_THROW_ON_ERROR);
    [$cert] = certificateData(base64_decode($data['pfx'], true), $data['password'], $issuer);
    $csc = trim((string)getenv('FISCAL_CSC'));
    $cscId = trim((string)getenv('FISCAL_CSC_ID'));
    if (fiscalEnvironment() === 'production' && ($csc === '' || !preg_match('/^[0-9]{1,6}$/D', $cscId) || (int)$cscId === 0)) {
        throw new DomainException('Configure o CSC e o ID do CSC de produção para o QR Code da NFC-e.');
    }
    $tools = new Tools(json_encode([
        'tpAmb' => fiscalTpAmb(), 'razaosocial' => $issuer['name'], 'cnpj' => $issuer['cnpj'], 'siglaUF' => 'GO',
        'schemes' => SCHEMA_SET, 'versao' => '4.00', 'CSC' => $csc, 'CSCid' => $cscId,
    ], JSON_THROW_ON_ERROR), $cert);
    $tools->model(65);
    $tools->loadSoapClass(new SefazSoap($cert));
    return $tools;
}

function queryDoc(PDO $db, string $reference): array|false
{
    $stmt = $db->prepare('SELECT * FROM documents WHERE reference = ?');
    $stmt->execute([$reference]);
    return $stmt->fetch();
}

function outcome(array $row): array
{
    return ['environment' => fiscalEnvironment(), 'cnpj' => $row['issuer'], 'key' => $row['access_key'],
        'status' => $row['status'], 'code' => $row['code'], 'message' => $row['message'],
        'number' => $row['number'], 'series' => $row['series'], 'protocol' => $row['protocol']];
}

function archiveResponse(PDO $db, string $reference, string $event, string $xml, string $key): void
{
    $db->prepare('INSERT INTO events (reference, event, response) VALUES (?, ?, ?)')
        ->execute([$reference, $event, encryptFiscal($xml, $key)]);
}

function updateStatus(PDO $db, string $reference, string $status, string $code, string $message): array
{
    $db->prepare('UPDATE documents SET status = ?, code = ?, message = ? WHERE reference = ?')
        ->execute([$status, $code, $message, $reference]);
    return outcome(queryDoc($db, $reference));
}

function sendOrReconcile(PDO $db, Tools $tools, string $key, array $row, bool $new, ?array $corrected = null, ?array $issuer = null): array
{
    $ref = $row['reference'];
    $signedXml = decryptFiscal($row['signed_xml'], $key);
    $response = '';
    if (!$new) {
        $response = $tools->sefazConsultaChave($row['access_key']);
        archiveResponse($db, $ref, 'consulta', $response, $key);
        $lookup = new DOMXPath(fiscalDom($response));
        if (xpathText($lookup, '/*/*[local-name()="cStat"]') === '217'
            && xpathText($lookup, '/*/*[local-name()="tpAmb"]') === (string)fiscalTpAmb()) {
            if ($row['status'] === 'retry') $response = '';
            if ($row['status'] === 'blocked' && $corrected && $issuer) {
                $updated = makeNfce($corrected, $issuer, (int)$row['number'], $tools);
                $updatedPath = new DOMXPath(fiscalDom($updated));
                $access = substr(xpathText($updatedPath, '//*[local-name()="infNFe"]/@Id'), 3);
                if (!preg_match('/^\d{44}$/D', $access)) throw new DomainException('Chave de acesso inválida.');
                $db->beginTransaction();
                archiveResponse($db, $ref, 'xml-rejeitado', $signedXml, $key);
                $db->prepare("UPDATE documents SET status = 'retry', access_key = ?, signed_xml = ? WHERE reference = ?")
                    ->execute([$access, encryptFiscal($updated, $key), $ref]);
                $db->commit();
                $row = queryDoc($db, $ref);
                $signedXml = $updated;
                $response = '';
            }
        }
    }
    if ($response === '') {
        $response = $tools->sefazEnviaLote([$signedXml], str_pad((string)$row['number'], 15, '0', STR_PAD_LEFT), 1);
        archiveResponse($db, $ref, 'emissao', $response, $key);
    }
    $path = new DOMXPath(fiscalDom($response));
    if (xpathText($path, '/*/*[local-name()="tpAmb"]') !== (string)fiscalTpAmb()) {
        throw new RuntimeException('A resposta fiscal pertence a outro ambiente.');
    }
    $protocolNode = $path->query('//*[local-name()="protNFe"]/*[local-name()="infProt"]')->item(0);
    $code = xpathText($path, '/*/*[local-name()="cStat"]');
    if ($protocolNode !== null) {
        $code = xpathText($path, '*[local-name()="cStat"]', $protocolNode);
        $signedPath = new DOMXPath(fiscalDom($signedXml));
        $digest = xpathText($signedPath, '//*[local-name()="Signature"]//*[local-name()="DigestValue"]');
        $protocol = xpathText($path, '*[local-name()="nProt"]', $protocolNode);
        if (in_array($code, ['100', '120', '150'], true)
            && xpathText($path, '*[local-name()="tpAmb"]', $protocolNode) === (string)fiscalTpAmb()
            && xpathText($path, '*[local-name()="chNFe"]', $protocolNode) === $row['access_key']
            && $digest !== '' && $digest === xpathText($path, '*[local-name()="digVal"]', $protocolNode)
            && preg_match('/^\d{15}$/D', $protocol)) {
            $authorized = Complements::toAuthorize($signedXml, $response);
            $db->prepare("UPDATE documents SET status = 'authorized', code = ?, protocol = ?, authorized_xml = ?, message = 'Autorizada pela SEFAZ.' WHERE reference = ?")
                ->execute([$code, $protocol, encryptFiscal($authorized, $key), $ref]);
            return outcome(queryDoc($db, $ref));
        }
    }
    if (in_array($code, ['101', '151', '110', '301', '302'], true)) {
        return updateStatus($db, $ref, 'closed', $code, 'Documento encerrado pela SEFAZ.');
    }
    if ($code === '' || in_array($code, ['100', '103', '104', '105', '106', '108', '109', '120', '150', '217', '204', '539', '656', '999'], true)) {
        return updateStatus($db, $ref, 'retry', $code, 'Aguardando confirmação da SEFAZ.');
    }
    $message = $protocolNode ? xpathText($path, '*[local-name()="xMotivo"]', $protocolNode) : xpathText($path, '/*/*[local-name()="xMotivo"]');
    return updateStatus($db, $ref, 'blocked', $code, $message ?: 'A SEFAZ rejeitou o documento.');
}

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
try {
    $token = getenv('FISCAL_API_TOKEN');
    if (!$token || strlen($token) < 32 || !hash_equals('Bearer ' . $token, $_SERVER['HTTP_AUTHORIZATION'] ?? '')) {
        jsonResponse(['error' => 'Acesso restrito ao servidor da CREMOO.'], 401);
    }
    $mode = fiscalEnvironment();
    if (($_SERVER['HTTP_X_CREMOO_FISCAL_MODE'] ?? 'homologation') !== $mode) {
        jsonResponse(['error' => 'O endereço do serviço fiscal pertence a outro ambiente.'], 409);
    }
    $key = base64_decode(getenv('FISCAL_STORAGE_KEY') ?: '', true);
    if ($key === false || strlen($key) !== SODIUM_CRYPTO_SECRETBOX_KEYBYTES) {
        throw new DomainException('Configure a chave de armazenamento no serviço fiscal.');
    }
    $issuer = issuerConfiguration();
    $directory = getenv('FISCAL_DATA_DIR') ?: '/var/lib/cremoo-fiscal';
    $lock = fopen($directory . ($mode === 'production' ? '/issuer-production.lock' : '/issuer.lock'), 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
        jsonResponse(['error' => 'O emissor está processando outra operação.'], 503);
    }
    $database = $mode === 'production' ? '/fiscal-production.sqlite' : '/fiscal.sqlite';
    $db = new PDO('sqlite:' . $directory . $database, null, null, [PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $db->exec("CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS documents (reference TEXT PRIMARY KEY, issuer TEXT NOT NULL, series INTEGER NOT NULL,
        number INTEGER NOT NULL, access_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL, code TEXT, message TEXT,
        protocol TEXT, signed_xml TEXT NOT NULL, authorized_xml TEXT, UNIQUE(issuer,series,number));
        CREATE TABLE IF NOT EXISTS sequences (issuer TEXT NOT NULL, series INTEGER NOT NULL, last_number INTEGER NOT NULL, PRIMARY KEY(issuer,series));
        CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, reference TEXT, event TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, response TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS inutilized (issuer TEXT NOT NULL, series INTEGER NOT NULL, number INTEGER NOT NULL,
        PRIMARY KEY(issuer,series,number));");
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $method = $_SERVER['REQUEST_METHOD'];
    $raw = $method === 'POST' ? file_get_contents('php://input', false, null, 0, 1050000) : '';
    $body = $raw === '' ? [] : json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if ($path === '/certificate' && $method === 'POST') {
        $pfx = base64_decode((string)($body['pfx'] ?? ''), true);
        if (!$pfx || strlen($pfx) > 256000 || !is_string($body['password'] ?? null) || strlen($body['password']) > 200) {
            throw new DomainException('Confira o arquivo A1 e a senha.');
        }
        [, $details] = certificateData($pfx, $body['password'], $issuer);
        $record = encryptFiscal(json_encode(['pfx' => base64_encode($pfx), 'password' => $body['password']], JSON_THROW_ON_ERROR), $key);
        $db->prepare("INSERT INTO settings VALUES ('certificate', ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")->execute([$record]);
        jsonResponse($details);
    }
    if ($path === '/status' && $method === 'POST') {
        $tools = openTools($db, $key, $issuer);
        $xml = $tools->sefazStatus('GO', fiscalTpAmb());
        archiveResponse($db, '', 'status', $xml, $key);
        $decoded = new DOMXPath(fiscalDom($xml));
        if (xpathText($decoded, '/*/*[local-name()="tpAmb"]') !== (string)fiscalTpAmb()) throw new RuntimeException('Ambiente incorreto.');
        jsonResponse(['environment' => $mode, 'cnpj' => $issuer['cnpj'], 'serviceCode' => xpathText($decoded, '/*/*[local-name()="cStat"]')]);
    }
    if ($path === '/validation' && $method === 'GET' && $mode === 'homologation') {
        $statement = $db->prepare('SELECT 1 FROM documents WHERE issuer = ? AND protocol IS NOT NULL AND authorized_xml IS NOT NULL LIMIT 1');
        $statement->execute([$issuer['cnpj']]);
        jsonResponse(['environment' => $mode, 'cnpj' => $issuer['cnpj'], 'authorized' => (bool)$statement->fetchColumn()]);
    }
    if ($path === '/logs' && $method === 'GET') {
        jsonResponse(['events' => $db->query('SELECT id, reference, event, created_at FROM events ORDER BY id DESC LIMIT 50')->fetchAll()]);
    }
    if ($path === '/export' && $method === 'POST') {
        $month = (string)($body['month'] ?? '');
        if (!preg_match('/^20\d{2}-(?:0[1-9]|1[0-2])$/D', $month)) throw new DomainException('Informe o mês no formato AAAA-MM.');
        // Filter by the emission timestamp in the original signed document, including notes later cancelled.
        $stmt = $db->prepare("SELECT access_key, authorized_xml, reference FROM documents WHERE issuer = ? AND authorized_xml IS NOT NULL ORDER BY number");
        $stmt->execute([$issuer['cnpj']]);
        $file = tempnam(sys_get_temp_dir(), 'cremoo-xml-');
        if ($file === false) throw new RuntimeException('Falha ao preparar exportação.');
        try {
            $zip = new ZipArchive();
            if ($zip->open($file, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) throw new RuntimeException('Falha ao abrir exportação.');
            $count = 0;
            $total = 0;
            while ($row = $stmt->fetch()) {
                $xml = decryptFiscal($row['authorized_xml'], $key);
                $xpath = new DOMXPath(fiscalDom($xml));
                if (!str_starts_with(xpathText($xpath, '//*[local-name()="ide"]/*[local-name()="dhEmi"]'), $month)) continue;
                $total += strlen($xml);
                if ($total > 2400000 || ++$count > 200) throw new DomainException('Este mês excede o limite do ZIP no painel.');
                if (!$zip->addFromString($row['access_key'] . '-procNFe.xml', $xml)) throw new RuntimeException('Falha ao adicionar XML.');
            }
            $zip->close();
            if (!$count) throw new DomainException('Nenhum XML autorizado foi encontrado no mês selecionado.');
            header('Content-Type: application/zip');
            readfile($file);
        } finally { if (is_file($file)) unlink($file); }
        exit;
    }
    if ($path === '/inutilize' && $method === 'POST') {
        $first = filter_var($body['first'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => (int)$issuer['firstNumber'], 'max_range' => 999999999]]);
        $last = filter_var($body['last'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 999999999]]);
        $reason = trim((string)($body['justification'] ?? ''));
        if (!$first || !$last || $last < $first || $last - $first >= 1000 || strlen($reason) < 15 || strlen($reason) > 255) {
            throw new DomainException('Informe uma faixa válida de até mil números e uma justificativa de 15 a 255 caracteres.');
        }
        $used = $db->prepare('SELECT number FROM documents WHERE issuer = ? AND series = ? AND number BETWEEN ? AND ?');
        $used->execute([$issuer['cnpj'], $issuer['series'], $first, $last]);
        if ($used->fetch()) throw new DomainException('A faixa contém números reservados ou emitidos.');
        $db->beginTransaction();
        $reserve = $db->prepare('INSERT OR IGNORE INTO inutilized VALUES (?, ?, ?)');
        for ($number = $first; $number <= $last; $number++) $reserve->execute([$issuer['cnpj'], $issuer['series'], $number]);
        $db->commit();
        $response = openTools($db, $key, $issuer)->sefazInutiliza((int)$issuer['series'], $first, $last, $reason, fiscalTpAmb());
        archiveResponse($db, "$first-$last", 'inutilizacao', $response, $key);
        $decoded = new DOMXPath(fiscalDom($response));
        $code = xpathText($decoded, '//*[local-name()="infInut"]/*[local-name()="cStat"]');
        jsonResponse(['status' => $code === '102' && xpathText($decoded, '//*[local-name()="infInut"]/*[local-name()="tpAmb"]') === (string)fiscalTpAmb() ? 'closed' : 'blocked',
            'code' => $code, 'message' => xpathText($decoded, '//*[local-name()="infInut"]/*[local-name()="xMotivo"]')]);
    }
    if (!preg_match('~^/documents/(CREMOONFCE\d{1,16})(?:/(xml|pdf58|pdf80|cancel))?$~D', $path ?? '', $matches)) {
        jsonResponse(['error' => 'Operação fiscal indisponível.'], 404);
    }
    [, $reference] = $matches;
    $action = $matches[2] ?? '';
    $row = queryDoc($db, $reference);
    if ($row && $row['issuer'] !== $issuer['cnpj']) throw new DomainException('Troque para o certificado do emitente original.');
    if ($action === 'cancel' && $method === 'POST') {
        $reason = trim((string)($body['justification'] ?? ''));
        if (strlen($reason) < 15 || strlen($reason) > 255 || !$row || !in_array($row['status'], ['authorized', 'closed'], true)) {
            throw new DomainException('Informe uma justificativa de 15 a 255 caracteres para a NFC-e autorizada.');
        }
        if ($row['status'] === 'closed') jsonResponse(outcome($row));
        $tools = openTools($db, $key, $issuer);
        $response = $tools->sefazCancela($row['access_key'], $reason, $row['protocol']);
        archiveResponse($db, $reference, 'cancelamento', $response, $key);
        $decoded = new DOMXPath(fiscalDom($response));
        $scope = '//*[local-name()="retEvento"]/*[local-name()="infEvento"]';
        $code = xpathText($decoded, $scope . '/*[local-name()="cStat"]');
        $confirmed = in_array($code, ['135', '155'], true)
            && xpathText($decoded, $scope . '/*[local-name()="chNFe"]') === $row['access_key']
            && xpathText($decoded, $scope . '/*[local-name()="tpAmb"]') === (string)fiscalTpAmb();
        if ($confirmed) jsonResponse(updateStatus($db, $reference, 'closed', $code, 'Cancelamento autorizado pela SEFAZ.'));
        if ($code === '573') {
            $lookupXml = $tools->sefazConsultaChave($row['access_key']);
            archiveResponse($db, $reference, 'consulta-cancelamento', $lookupXml, $key);
            $lookup = new DOMXPath(fiscalDom($lookupXml));
            $scope = '/*/*[local-name()="cStat"]';
            if (in_array(xpathText($lookup, $scope), ['101','151'], true)
                && xpathText($lookup, '/*/*[local-name()="chNFe"]') === $row['access_key']
                && xpathText($lookup, '/*/*[local-name()="tpAmb"]') === (string)fiscalTpAmb()) {
                jsonResponse(updateStatus($db, $reference, 'closed', $code, 'Cancelamento confirmado por consulta à SEFAZ.'));
            }
        }
        jsonResponse(['status' => 'blocked', 'code' => $code, 'message' => xpathText($decoded, '//*[local-name()="retEvento"]/*[local-name()="infEvento"]/*[local-name()="xMotivo"]') ?: 'Cancelamento pendente de confirmação.']);
    }
    if ($action && $method === 'GET' && $row && $row['authorized_xml'] && $action !== 'cancel') {
        $xml = decryptFiscal($row['authorized_xml'], $key);
        if ($action === 'xml') {
            header('Content-Type: application/xml');
            echo $xml;
        } else {
            $danfe = new Danfce($xml);
            $danfe->setPaperWidth($action === 'pdf58' ? 58 : 80);
            header('Content-Type: application/pdf');
            echo $danfe->render();
        }
        exit;
    }
    if ($action || $method !== 'POST' || ($body['mode'] ?? '') !== $mode || !is_array($body['invoice'] ?? null)) {
        jsonResponse(['error' => 'Confira o ambiente e os dados da operação fiscal.'], 422);
    }
    if ($row && in_array($row['status'], ['authorized', 'closed'], true)) jsonResponse(outcome($row));
    if ($row && $row['status'] === 'blocked' && empty($body['retry'])) jsonResponse(outcome($row));
    $tools = openTools($db, $key, $issuer);
    if (!$row) {
        $current = $db->prepare('SELECT last_number FROM sequences WHERE issuer = ? AND series = ?');
        $current->execute([$issuer['cnpj'], $issuer['series']]);
        $candidate = max((int)$issuer['firstNumber'], (int)$current->fetchColumn() + 1);
        $skip = $db->prepare('SELECT number FROM inutilized WHERE issuer = ? AND series = ? AND number = ?');
        while (true) {
            $skip->execute([$issuer['cnpj'], $issuer['series'], $candidate]);
            if (!$skip->fetch()) break;
            $candidate++;
        }
        if ($candidate > 999999999) throw new DomainException('Numeração fiscal esgotada para esta série.');
        $xml = makeNfce($body['invoice'], $issuer, $candidate, $tools);
        $xpath = new DOMXPath(fiscalDom($xml));
        $access = substr(xpathText($xpath, '//*[local-name()="infNFe"]/@Id'), 3);
        if (!preg_match('/^\d{44}$/D', $access)) throw new DomainException('Chave de acesso inválida.');
        $db->beginTransaction();
        $db->prepare('INSERT INTO sequences VALUES (?, ?, ?) ON CONFLICT(issuer,series) DO UPDATE SET last_number=excluded.last_number')
            ->execute([$issuer['cnpj'], $issuer['series'], $candidate]);
        $db->prepare("INSERT INTO documents (reference, issuer, series, number, access_key, status, signed_xml) VALUES (?, ?, ?, ?, ?, 'retry', ?)")
            ->execute([$reference, $issuer['cnpj'], $issuer['series'], $candidate, $access, encryptFiscal($xml, $key)]);
        $db->commit();
        jsonResponse(sendOrReconcile($db, $tools, $key, queryDoc($db, $reference), true));
    }
    jsonResponse(sendOrReconcile($db, $tools, $key, $row, false, empty($body['retry']) ? null : $body['invoice'], $issuer));
} catch (DomainException | JsonException $error) {
    jsonResponse(['error' => $error->getMessage()], 422);
} catch (Throwable $error) {
    error_log('Fiscal: ' . get_class($error));
    jsonResponse(['error' => 'A operação fiscal ainda não pôde ser confirmada. Consulte novamente.'], 503);
}
