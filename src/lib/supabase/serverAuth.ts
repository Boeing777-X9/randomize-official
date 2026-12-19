import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function getServiceSupabase(): SupabaseClient
{
  return createClient(supabaseUrl, supabaseServiceKey || supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function extractBearerToken(req: Request): string | null
{
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer '))
  {
    const token = authHeader.slice(7).trim();
    return token || null;
  }
  return null;
}

export async function getAuthenticatedUser(
  req: Request
): Promise<{ user: User; token: string; userClient: SupabaseClient } | null>
{
  const token = extractBearerToken(req);
  if (!token)
  {
    return null;
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: { user }, error } = await userClient.auth.getUser(token);
  if (error || !user || !user.email)
  {
    return null;
  }

  return { user, token, userClient };
}

export interface AdminContext
{
  user: User;
  email: string;
  permissions: string[];
  token: string;
  userClient: SupabaseClient;
  adminClient: SupabaseClient;
}

export async function requireAdmin(
  req: Request,
  requiredPermission?: string
): Promise<{ ctx?: AdminContext; status: number; error?: string }>
{
  const auth = await getAuthenticatedUser(req);
  if (!auth)
  {
    return { status: 401, error: 'Authentication required.' };
  }

  const emailNormalized = auth.user.email!.trim().toLowerCase();
  const adminClient = getServiceSupabase();

  // Prefer service role client; falls back to userClient if service key is absent
  const lookupClient = supabaseServiceKey ? adminClient : auth.userClient;

  const { data: adminRecord, error } = await lookupClient
    .from('admins')
    .select('email, permissions')
    .ilike('email', emailNormalized)
    .maybeSingle();

  if (error || !adminRecord)
  {
    return { status: 403, error: 'Forbidden: Admin access required.' };
  }

  const permissions = Array.isArray(adminRecord.permissions)
    ? adminRecord.permissions
    : [];

  if (requiredPermission && !permissions.includes(requiredPermission))
  {
    return {
      status: 403,
      error: `Forbidden: Missing '${requiredPermission}' permission.`,
    };
  }

  return {
    status: 200,
    ctx: {
      user: auth.user,
      email: emailNormalized,
      permissions,
      token: auth.token,
      userClient: auth.userClient,
      adminClient,
    },
  };
}
