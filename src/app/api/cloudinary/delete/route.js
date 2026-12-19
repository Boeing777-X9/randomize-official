import { v2 as cloudinary } from 'cloudinary';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/supabase/serverAuth';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export async function POST(request)
{
  try
  {
    const adminCheck = await requireAdmin(request, 'gallery');
    if (!adminCheck.ctx)
    {
      return NextResponse.json(
        { error: adminCheck.error || 'Unauthorized' },
        { status: adminCheck.status }
      );
    }

    const { publicId } = await request.json();

    if (!publicId || typeof publicId !== 'string')
    {
      return NextResponse.json({ error: 'Missing publicId' }, { status: 400 });
    }

    const result = await cloudinary.uploader.destroy(publicId);

    if (result.result !== 'ok' && result.result !== 'not found')
    {
      return NextResponse.json({ error: 'Cloudinary deletion failed', result }, { status: 500 });
    }

    return NextResponse.json({ success: true, result });
  }
  catch (err)
  {
    console.error('Cloudinary delete route error:', err);
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}
