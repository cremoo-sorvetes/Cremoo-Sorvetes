const endpoints = { sandbox: 'https://api-sandbox.asaas.com/v3', production: 'https://api.asaas.com/v3' };

export function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

export async function asaas(config, path, payload, request) {
  let response;
  try {
    response = await request(endpoints[config.mode] + path, {
      method: payload ? 'POST' : 'GET', redirect: 'error',
      headers: { 'User-Agent': 'Cremoo/1.0', access_token: config.key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: payload && JSON.stringify(payload), signal: AbortSignal.timeout(10_000)
    });
  } catch {
    throw failure(502, 'O Asaas não respondeu. Verifique a conexão e consulte o boleto novamente.');
  }
  if ([400, 401, 403, 404, 422, 429].includes(response.status)) {
    const message = response.status === 429 ? 'Limite de consultas do Asaas atingido. Aguarde e tente novamente.'
      : 'O Asaas recusou a solicitação. Confira a chave, o pagador, o ambiente e os limites de emissão da conta.';
    throw Object.assign(failure(422, message), { rejected: true });
  }
  if (!response.ok) throw failure(502, 'O Asaas não confirmou a solicitação. Consulte o boleto novamente.');
  try { return await response.json(); }
  catch { throw failure(502, 'O Asaas retornou uma resposta inválida. Consulte novamente.'); }
}
