import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/supabase/serverAuth';

function extractStoragePath(url: string, bucket: string): string | null
{
  if (!url)
  {
    return null;
  }

  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx !== -1)
  {
    return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
  }

  const signedMarker = `/storage/v1/object/sign/${bucket}/`;
  const sIdx = url.indexOf(signedMarker);
  if (sIdx !== -1)
  {
    return decodeURIComponent(url.slice(sIdx + signedMarker.length).split('?')[0]);
  }

  return null;
}

export async function GET(req: Request)
{
  try
  {
    const adminCheck = await requireAdmin(req);
    if (!adminCheck.ctx)
    {
      return NextResponse.json(
        { error: adminCheck.error || 'Unauthorized' },
        { status: adminCheck.status }
      );
    }

    const { email, adminClient } = adminCheck.ctx;

    const { data, error } = await adminClient.rpc('get_admin_membership_applications', {
      p_admin_email: email,
    });

    if (error)
    {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const apps = Array.isArray(data) ? data : [];

    // Generate short-lived signed URLs for membership receipts so receipts remain viewable when bucket is private
    const pathSet = new Set<string>();
    for (const app of apps)
    {
      const path = extractStoragePath(app.payment_screenshot_url, 'membership-receipts');
      if (path)
      {
        pathSet.add(path);
      }
    }

    const signedUrlMap = new Map<string, string>();
    const paths = Array.from(pathSet);
    if (paths.length > 0)
    {
      const { data: signedList } = await adminClient.storage
        .from('membership-receipts')
        .createSignedUrls(paths, 900);

      if (Array.isArray(signedList))
      {
        for (const item of signedList)
        {
          if (item.path && item.signedUrl)
          {
            signedUrlMap.set(item.path, item.signedUrl);
          }
        }
      }
    }

    const enriched = apps.map((app: any) =>
    {
      const path = extractStoragePath(app.payment_screenshot_url, 'membership-receipts');
      const signed = path ? signedUrlMap.get(path) : null;
      return signed ? { ...app, payment_screenshot_url: signed } : app;
    });

    return NextResponse.json({ data: enriched });
  }
  catch (err: any)
  {
    return NextResponse.json(
      { error: err.message || 'Failed to fetch membership applications.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request)
{
  try
  {
    const adminCheck = await requireAdmin(req);
    if (!adminCheck.ctx)
    {
      return NextResponse.json(
        { error: adminCheck.error || 'Unauthorized' },
        { status: adminCheck.status }
      );
    }

    const { email, adminClient } = adminCheck.ctx;
    const { action, applicationId } = await req.json();

    if (!applicationId || (action !== 'approve' && action !== 'reject'))
    {
      return NextResponse.json(
        { error: 'Invalid action or applicationId.' },
        { status: 400 }
      );
    }

    const rpcName =
      action === 'approve'
        ? 'approve_membership_application'
        : 'reject_membership_application';

    const { data, error } = await adminClient.rpc(rpcName, {
      p_application_id: applicationId,
      p_admin_email: email,
    });

    if (error)
    {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }

    return NextResponse.json({ success: true, data });
  }
  catch (err: any)
  {
    return NextResponse.json(
      { error: err.message || 'Action failed.' },
      { status: 500 }
    );
  }
}
