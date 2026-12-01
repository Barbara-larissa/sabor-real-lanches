import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Payment, Preference } from 'mercadopago';

// Synthetic test-only environment. No production credentials or remote requests.
process.env.MP_ACCESS_TOKEN = 'fixture-payment-only';
process.env.MP_WEBHOOK_SECRET = 'fixture-webhook-only';
process.env.SUPABASE_URL = 'https://database.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-server-only';
process.env.SUPABASE_PUBLISHABLE_KEY = 'fixture-public';
const { app } = await import('./server.js');
const realFetch = globalThis.fetch;
const reference = 'PEDIDO-11111111-1111-4111-8111-111111111111';

test('rotas reais: proteção, persistência simulada e confirmação sem pagamento real', async t => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  let row, writes = 0, paymentReads = 0;
  let role = 'admin';
  let payment = { id: 123, status: 'approved', currency_id: 'BRL', external_reference: reference, transaction_amount: 27 };
  const oldGet = Payment.prototype.get, oldSearch = Payment.prototype.search, oldCreate = Preference.prototype.create;
  Payment.prototype.get = async () => { paymentReads++; return payment; };
  Payment.prototype.search = async () => ({ results: [payment] });
  Preference.prototype.create = async () => ({ init_point: 'https://checkout.invalid' });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    assert.equal(u.hostname, 'database.invalid', 'test must never reach external services');
    if (u.pathname === '/auth/v1/user') return Response.json({ id: '22222222-2222-4222-8222-222222222222' });
    if (u.pathname.endsWith('/user_roles')) return Response.json(role ? [{ role }] : []);
    if (init.method === 'POST') {
      row = { id: '33333333-3333-4333-8333-333333333333', ...JSON.parse(init.body) };
      return Response.json([row]);
    }
    if (init.method === 'PATCH') {
      if (u.searchParams.get('status_pagamento') === 'eq.pending' && row.status_pagamento !== 'pending') return Response.json([]);
      Object.assign(row, JSON.parse(init.body)); writes++;
      return Response.json([row]);
    }
    return Response.json(row ? [row] : []);
  };
  const call = (path, body, headers = {}, method = 'POST') => realFetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const signed = id => ({
    'x-request-id': 'fixture-request',
    'x-signature': `ts=1704908010,v1=${createHmac('sha256', 'fixture-webhook-only').update(`id:${id};request-id:fixture-request;ts:1704908010;`).digest('hex')}`,
  });
  try {
    await t.test('GET pedidos, PATCH preparo e PUT cardápio bloqueiam anônimos', async () => {
      assert.equal((await call('/pedidos', null, {}, 'GET')).status, 401);
      assert.equal((await call('/pedidos/' + reference + '/preparo', { status_preparo: 'recebido' }, {}, 'PATCH')).status, 401);
      assert.equal((await call('/cardapio/X-Salada', { preco: 1 }, {}, 'PUT')).status, 401);
      assert.equal(writes, 0);
    });
    await t.test('usuário sem papel admin é bloqueado na API real', async () => {
      role = null;
      assert.equal((await call('/pedidos', null, { Authorization: 'Bearer fixture-session' }, 'GET')).status, 403);
      role = 'admin';
    });
    await t.test('checkout grava pedido pendente com identificador único e preço oficial', async () => {
      const response = await call('/criar-preferencia', { items: [{ name: 'X-Salada', quantity: 1, price: 0.01 }], cliente: { endereco: 'Rua de teste - CEP: 86000-010' } });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.match(result.external_reference, /^PEDIDO-[0-9a-f-]{36}$/);
      assert.equal(row.status_pagamento, 'pending');
      assert.equal(result.total, row.total);
      assert.equal(row.items[0].unit_price, 20);
      // Fixture for subsequent controlled notifications.
      row.external_reference = reference; row.total = 27;
    });
    await t.test('webhook inválido não consulta Mercado Pago nem altera pedidos', async () => {
      assert.equal((await call('/webhook?data.id=123', { type: 'payment', data: { id: '123' } })).status, 401);
      assert.equal(paymentReads, 0); assert.equal(writes, 0);
    });
    await t.test('webhook sem configuração é indisponível e não libera acesso', async () => {
      const saved = process.env.MP_WEBHOOK_SECRET; delete process.env.MP_WEBHOOK_SECRET;
      try {
        assert.equal((await call('/webhook?data.id=123', {}, signed('123'))).status, 503);
      } finally { process.env.MP_WEBHOOK_SECRET = saved; }
    });
    await t.test('pagamento pendente e divergências de valor, moeda e referência nunca aprovam', async () => {
      for (const patch of [{ id: 456 }, { status: 'pending' }, { transaction_amount: 1 }, { currency_id: 'USD' }, { external_reference: 'PEDIDO-outro' }]) {
        const saved = payment; payment = { ...saved, ...patch };
        await call('/webhook?data.id=123', { data: { id: '999' } }, signed('123'));
        assert.equal(row.status_pagamento, 'pending'); assert.equal(writes, 0);
        payment = saved;
      }
    });
    await t.test('assinatura legítima usa id assinado e notificações duplicadas escrevem uma vez', async () => {
      await call('/webhook?data.id=123', { type: 'payment', data: { id: '999' } }, signed('123'));
      await call('/webhook?data.id=123', {}, signed('123'));
      assert.equal(row.status_pagamento, 'approved'); assert.equal(row.payment_id, '123'); assert.equal(writes, 1);
    });
    await t.test('retorno ignora status approved e só responde aprovado após verificação do servidor', async () => {
      row.status_pagamento = 'pending'; payment = { ...payment, status: 'pending' };
      let response = await call('/confirmar-pagamento?status=approved', { external_reference: reference, status: 'approved' });
      assert.equal((await response.json()).approved, false);
      payment = { ...payment, status: 'approved' };
      response = await call('/confirmar-pagamento', { external_reference: reference });
      assert.deepEqual(await response.json(), { approved: true });
    });
    await t.test('admin lê e atualiza preparo no mesmo armazenamento', async () => {
      const response = await call('/pedidos', null, { Authorization: 'Bearer fixture-session' }, 'GET');
      assert.equal(response.status, 200); assert.equal((await response.json())[0].external_reference, reference);
      assert.equal((await call('/pedidos/' + reference + '/preparo', { status_preparo: 'em_producao' }, { Authorization: 'Bearer fixture-session' }, 'PATCH')).status, 200);
      assert.equal(row.status_preparo, 'em_producao');
    });
  } finally {
    globalThis.fetch = realFetch; Payment.prototype.get = oldGet; Payment.prototype.search = oldSearch; Preference.prototype.create = oldCreate;
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
});