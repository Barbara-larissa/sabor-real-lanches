import { useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { isAdmin } from '@/lib/admin/auth';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/auth')({
  head: () => ({ meta: [
    { title: 'Entrar no painel | Sabor Real Lanches' },
    { name: 'description', content: 'Acesso seguro de administradores da Sabor Real Lanches.' },
    { property: 'og:title', content: 'Entrar no painel | Sabor Real Lanches' },
    { property: 'og:description', content: 'Acesso administrativo da Sabor Real Lanches.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex, nofollow' },
  ] }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <main className="min-h-screen bg-background text-foreground flex items-center justify-center px-5">
    <form className="w-full max-w-sm space-y-5" onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError('');
      try {
        const result = await supabase.auth.signInWithPassword({ email, password });
        if (result.error) { setError('E-mail ou senha inválidos.'); return; }
        if (!(await isAdmin())) { setError('Esta conta não tem permissão de administrador.'); return; }
        await navigate({ to: '/admin' });
      } catch { setError('Não foi possível entrar. Tente novamente.'); }
      finally { setBusy(false); }
    }}>
      <h1 className="font-display text-3xl text-brand-yellow">Sabor Real</h1>
      <h2 className="text-xl font-bold">Acesso administrativo</h2>
      <label className="block">E-mail<input className="mt-2 w-full rounded-md border border-input bg-surface p-3" type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label className="block">Senha<input className="mt-2 w-full rounded-md border border-input bg-surface p-3" type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</Button>
      <Button type="button" variant="ghost" className="w-full" onClick={() => navigate({ to: '/' })}>Voltar ao site</Button>
    </form>
  </main>;
}