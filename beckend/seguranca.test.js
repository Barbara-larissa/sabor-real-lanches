import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { assinaturaValida, protegerAdmin } from './seguranca.js';

// Explicit test fixture, never a production credential.
const secret = 'fixture-webhook-only';
const signed = (id = '123') => ({
  'x-request-id': 'fixture-request',
  'x-signature': `ts=1704908010,v1=${createHmac('sha256', secret).update(`id:${id};request-id:fixture-request;ts:1704908010;`).digest('hex')}`,
});

test('assinatura oficial válida é aceita', () => {
  assert.equal(assinaturaValida(signed(), { 'data.id': '123' }, secret), true);
});
test('webhook sem assinatura não é autenticado', () => {
  assert.equal(assinaturaValida({}, { 'data.id': '123' }, secret), false);
});
test('assinatura adulterada é rejeitada', () => {
  assert.equal(assinaturaValida({ ...signed(), 'x-signature': 'ts=1704908010,v1=' + '0'.repeat(64) }, { 'data.id': '123' }, secret), false);
});
test('id adulterado ou vindo somente do corpo não passa assinatura', () => {
  assert.equal(assinaturaValida(signed(), { 'data.id': '456' }, secret), false);
  assert.equal(assinaturaValida(signed(), {}, secret), false);
});
test('segredo ausente e assinatura malformada são rejeitados', () => {
  assert.equal(assinaturaValida(signed(), { 'data.id': '123' }, undefined), false);
  assert.equal(assinaturaValida({ ...signed(), 'x-signature': 'ts=x,v1=y' }, { 'data.id': '123' }, secret), false);
});

async function access(authorization, responses) {
  let calls = 0, status = 200, allowed = false;
  const middleware = protegerAdmin({ url: 'https://auth.invalid', publicKey: 'fixture-public', request: async () => {
    const response = responses[calls++];
    if (!response) throw new Error('unexpected auth call');
    return response;
  } });
  const req = { headers: authorization ? { authorization } : {} };
  const res = { status(value) { status = value; return this; }, json() {} };
  await middleware(req, res, () => { allowed = true; });
  return { status, allowed, calls };
}
const user = { id: '11111111-1111-4111-8111-111111111111' };
test('administrador sem autenticação recebe 401 sem acessar banco', async () => {
  assert.deepEqual(await access(undefined, []), { status: 401, allowed: false, calls: 0 });
});
test('token inválido recebe 401', async () => {
  assert.equal((await access('Bearer fixture-invalid', [new Response('{}', { status: 401 })])).status, 401);
});
test('usuário autenticado sem papel admin recebe 403', async () => {
  assert.deepEqual(await access('Bearer fixture-session', [Response.json(user), Response.json([])]), { status: 403, allowed: false, calls: 2 });
});
test('admin confirmado pelo Supabase tem acesso', async () => {
  assert.deepEqual(await access('Bearer fixture-session', [Response.json(user), Response.json([{ role: 'admin' }])]), { status: 200, allowed: true, calls: 2 });
});
test('erro ao verificar papel não libera acesso', async () => {
  assert.equal((await access('Bearer fixture-session', [Response.json(user), new Response('{}', { status: 500 })])).status, 503);
});