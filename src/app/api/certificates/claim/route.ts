import { NextResponse } from 'next/server';
import { getServiceSupabase } from '@/lib/supabase/serverAuth';

export async function POST(req: Request)
{
  try
  {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const regNo = String(formData.get('regNo') || '').trim();
    const email = String(formData.get('email') || '').trim();

    if (!file || !regNo || !email)
    {
      return NextResponse.json(
        { error: 'Missing required certificate fields.' },
        { status: 400 }
      );
    }

    if (file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024)
    {
      return NextResponse.json(
        { error: 'Invalid certificate file.' },
        { status: 400 }
      );
    }

    const supabase = getServiceSupabase();

    // Verify recipient eligibility before accepting storage upload or DB update
    const { data: verifiedRows, error: verifyError } = await supabase.rpc(
      'verify_certificate_recipient',
      {
        p_reg_no: regNo,
        p_email: email,
      }
    );

    if (verifyError || !verifiedRows || verifiedRows.length === 0)
    {
      return NextResponse.json(
        { error: 'Recipient verification failed.' },
        { status: 403 }
      );
    }

    const participant = verifiedRows[0];
    const safeName = (
      participant.registration_number ||
      participant.full_name.replace(/\s+/g, '_')
    ).replace(/[^a-zA-Z0-9_-]/g, '_');

    const storagePath = `ml-workshop-2026/${safeName}_ML_Workshop_Certificate.pdf`;
    const fileBuffer = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from('certificates')
      .upload(storagePath, fileBuffer, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (uploadError)
    {
      return NextResponse.json({ error: uploadError.message }, { status: 500 });
    }

    const { data: publicUrlData } = supabase.storage
      .from('certificates')
      .getPublicUrl(storagePath);

    if (publicUrlData?.publicUrl)
    {
      await supabase
        .from('event_registrations')
        .update({
          certificate_url: publicUrlData.publicUrl,
          certificate_issued_at: new Date().toISOString(),
        })
        .eq('id', participant.id);
    }

    return NextResponse.json({
      success: true,
      certificateUrl: publicUrlData?.publicUrl || null,
    });
  }
  catch (err: any)
  {
    return NextResponse.json(
      { error: err.message || 'Certificate claim failed.' },
      { status: 500 }
    );
  }
}
