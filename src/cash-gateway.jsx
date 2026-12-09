import React, { useState } from 'react';
import { money } from './store';
import { cloudRequest } from './cloud-client';

export function DepositBoleto({ shift }) {
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  async function download() {
    setPdfBusy(true);
    setPdfError('');
    try {
      const { file } = await cloudRequest('/api/cash-gateway/pdf', { id: shift.id });
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(file), char => char.charCodeAt(0))], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'boleto-caixa-' + shift.businessDay + '.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setPdfError(failure.message); }
    finally { setPdfBusy(false); }
  }
  if (shift.deposit === undefined) return <p className="muted">Contagem de cédulas indisponível neste fechamento antigo.</p>;
  if (!shift.deposit) return <p className="muted">Sem cédulas disponíveis para depósito após reservar o fundo de caixa.</p>;
  const boleto = shift.boleto;
  return <section className="deposit-boleto" aria-label="Depósito do caixa">
    <strong>Depósito em cédulas · {money(shift.deposit)}</strong>
    {boleto ? <>
      <small>Boleto histórico · Vencimento {boleto.dueDate?.split('-').reverse().join('/')}</small>
      {boleto.provider === 'Stone' ? <button className="button outline" disabled={pdfBusy} onClick={download}>Baixar boleto em PDF</button>
        : <a className="button outline" href={boleto.pdfUrl} target="_blank" rel="noopener noreferrer">Abrir boleto em PDF</a>}
      {pdfError && <p className="error" role="alert">{pdfError}</p>}
    </> : <p className="muted">Gere o boleto de depósito na opção Adicionar dinheiro da sua conta Mercado Pago.</p>}
  </section>;
}
