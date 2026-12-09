export const pointMethods = { Pix: 'qr', 'Cartão de débito': 'debit_card', 'Cartão de crédito': 'credit_card' };
export const pointInProgress = order => ['starting', 'pending'].includes(order?.pointPayment?.state);
