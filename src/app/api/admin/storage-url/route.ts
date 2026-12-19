import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/supabase/serverAuth';

const ALLOWED_BUCKETS = new Set(['resumes', 'membership-receipts', 'certificates']);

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

    const { url } = await req.json();
    if (!url || typeof url !== 'string')
    {
      return NextResponse.json({ error: 'Missing url' }, { status: 400 });
    }

    let targetBucket: string | null = null;
    let objectPath: string | null = null;

    for (const bucket of ALLOWED_BUCKETS)
    {
      const publicMarker = `/storage/v1/object/public/${bucket}/`;
      const pIdx = url.indexOf(publicMarker);
      if (pIdx !== -1)
      {
        targetBucket = bucket;
        objectPath = decodeURIComponent(url.slice(pIdx + publicMarker.length).split('?')[0]);
        break;
      }

      const signMarker = `/storage/v1/object/sign/${bucket}/`;
      const sIdx = url.indexOf(signMarker);
      if (sIdx !== -1)
      {
        targetBucket = bucket;
        objectPath = decodeURIComponent(url.slice(sIdx + signMarker.length).split('?')[0]);
        break;
      }
    }

    if (!targetBucket || !objectPath)
    {
      return NextResponse.json({ signedUrl: url });
    }

    const { data, error } = await adminCheck.ctx.adminClient.storage
      .from(targetBucket)
      .createSignedUrl(objectPath, 300);

    if (error || !data?.signedUrl)
    {
      return NextResponse.json(
        { error: error?.message || 'Failed to generate signed URL' },
        { status: 500 }
      );
    }

    return NextResponse.json({ signedUrl: data.signedUrl });
  }
  catch (err: any)
  {
    return NextResponse.json(
      { error: err.message || 'Failed to resolve storage URL' },
      { status: 500 }
    );
  }
}
