import { supabase } from '@/integrations/supabase/client';

export async function isAdmin() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return false;
  const { data: roles, error: roleError } = await supabase.from('user_roles')
    .select('role').eq('user_id', data.user.id).eq('role', 'admin').limit(1);
  return !roleError && roles?.some(role => role.role === 'admin') === true;
}
