import { createHmac, timingSafeEqual } from 'node:crypto';

// Official manifest: https://github.com/mercadopago/sdk-nodejs/blob/master/src/utils/webhook/index.ts
export function assinaturaValida(headers, query, secret) {
  if (!secret) return false;
  const id = query['data.id'];
  const requestId = headers['x-request-id'];
  const signature = headers['x-signature'];
  if (typeof id !== 'string' || !/^\d+$/.test(id) ||
      typeof requestId !== 'string' || !requestId || typeof signature !== 'string') return false;
  const parts = Object.fromEntries(signature.split(',').map(p => p.trim().split('=')));
  if (!/^\d+$/.test(parts.ts || '') || !/^[a-fA-F0-9]{64}$/.test(parts.v1 || '')) return false;
  const expected = createHmac('sha256', secret)
    .update(`id:${id};request-id:${requestId};ts:${parts.ts};`).digest();
  return timingSafeEqual(expected, Buffer.from(parts.v1, 'hex'));
}

export function protegerAdmin({ url, publicKey, request = (...args) => fetch(...args) }) {
  return async (req, res, next) => {
    const authorization = req.headers.authorization;
    if (!authorization || !/^Bearer \S+$/.test(authorization)) {
      return res.status(401).json({ error: 'Autenticação obrigatória.' });
    }
    if (!url || !publicKey) return res.status(503).json({ error: 'Autenticação não configurada.' });
    try {
      const headers = { apikey: publicKey, Authorization: authorization };
      const response = await request(`${url}/auth/v1/user`, { headers });
      if (!response.ok) return res.status(401).json({ error: 'Sessão inválida.' });
      const user = await response.json();
      if (typeof user.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user.id)) {
        return res.status(401).json({ error: 'Sessão inválida.' });
      }
      const roles = await request(`${url}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(user.id)}&role=eq.admin&select=role&limit=1`, { headers });
      if (!roles.ok) return res.status(503).json({ error: 'Não foi possível verificar permissões.' });
      const rows = await roles.json();
      if (!Array.isArray(rows) || !rows.some(row => row.role === 'admin')) {
        return res.status(403).json({ error: 'Acesso restrito a administradores.' });
      }
      req.adminUserId = user.id;
      return next();
    } catch {
      return res.status(503).json({ error: 'Serviço de autenticação indisponível.' });
    }
  };
}