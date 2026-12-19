import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getServiceSupabase,
  requireAdmin,
} from '@/lib/supabase/serverAuth';

export async function GET(req: Request)
{
  try
  {
    const { searchParams } = new URL(req.url);
    const emailParam = searchParams.get('email')?.toLowerCase().trim();

    if (emailParam)
    {
      const auth = await getAuthenticatedUser(req);
      if (!auth)
      {
        return NextResponse.json(
          { error: 'Authentication required.' },
          { status: 401 }
        );
      }

      const callerEmail = auth.user.email!.toLowerCase().trim();
      const supabase = getServiceSupabase();

      // Only admins may inspect another user's email; regular users can only check their own
      if (emailParam !== callerEmail)
      {
        const adminCheck = await requireAdmin(req);
        if (!adminCheck.ctx)
        {
          return NextResponse.json(
            { error: 'Forbidden: You can only check your own application.' },
            { status: 403 }
          );
        }
      }

      const { data: existingApp, error } = await supabase
        .from('build_applications')
        .select('application_id, full_name, role, preference_1, preference_2')
        .ilike('personal_email', emailParam)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error)
      {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      return NextResponse.json({ existingApplication: existingApp || null });
    }

    // Full list dump requires verified admin credentials
    const adminCheck = await requireAdmin(req);
    if (!adminCheck.ctx)
    {
      return NextResponse.json(
        { error: adminCheck.error || 'Unauthorized' },
        { status: adminCheck.status }
      );
    }

    const { data, error } = await adminCheck.ctx.adminClient
      .from('build_applications')
      .select('*')
      .order('created_at', { ascending: false });

    if (error)
    {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ data: data || [] });
  }
  catch (error: any)
  {
    return NextResponse.json(
      { error: error.message || 'Failed to fetch applications' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request)
{
  try
  {
    const auth = await getAuthenticatedUser(req);
    if (!auth)
    {
      return NextResponse.json(
        { error: 'You must be signed in with your Google account to submit this form.' },
        { status: 401 }
      );
    }

    const cleanEmail = auth.user.email!.toLowerCase().trim();
    const supabase = getServiceSupabase();

    const body = await req.json();
    const {
      fullName,
      registrationNumber,
      outlookEmail,
      phoneNumber,
      role,
      projectPreference1,
      projectPreference2,
      techStack,
      githubLink,
      projectReason
    } = body;

    // 0. Prevent multiple submissions from the same verified Google account
    const { data: existingSubmission, error: checkError } = await supabase
      .from('build_applications')
      .select('application_id, full_name, role, preference_1, preference_2')
      .ilike('personal_email', cleanEmail)
      .limit(1)
      .maybeSingle();

    if (checkError)
    {
      console.error('Supabase duplicate check error:', checkError);
    }

    if (existingSubmission)
    {
      return NextResponse.json(
        {
          error: 'You have already submitted an application using this Google account.',
          alreadySubmitted: true,
          existingApplication: existingSubmission
        },
        { status: 409 }
      );
    }

    // Validation
    if (!fullName?.trim() || !registrationNumber?.trim() || !outlookEmail?.trim() || !phoneNumber?.trim())
    {
      return NextResponse.json({ error: 'Please provide all required personal details.' }, { status: 400 });
    }

    if (!role?.trim())
    {
      return NextResponse.json({ error: 'Please select your role.' }, { status: 400 });
    }

    if (!projectPreference1 || !projectPreference2)
    {
      return NextResponse.json({ error: 'Please select both project preferences.' }, { status: 400 });
    }

    if (projectPreference1 === projectPreference2)
    {
      return NextResponse.json({ error: 'Project Preference 1 and 2 cannot be identical.' }, { status: 400 });
    }

    if (!techStack?.trim() || !githubLink?.trim() || !projectReason?.trim())
    {
      return NextResponse.json({ error: 'Please fill in your tech stack, GitHub link, and project motivation.' }, { status: 400 });
    }

    const cleanOutlook = outlookEmail.toLowerCase().trim();
    const cleanRegNo = registrationNumber.toUpperCase().trim();

    const applicationId = `BLD_${cleanRegNo}_${Date.now()}`;

    // 1. Record into build_applications table
    const { error: insertError } = await supabase.from('build_applications').insert({
      application_id: applicationId,
      full_name: fullName.trim(),
      registration_number: cleanRegNo,
      outlook_email: cleanOutlook,
      personal_email: cleanEmail,
      phone_number: phoneNumber.trim(),
      role: role.trim(),
      preference_1: projectPreference1,
      preference_2: projectPreference2,
      tech_stack: techStack.trim(),
      github_link: githubLink.trim(),
      why_project: projectReason.trim(),
      created_at: new Date().toISOString()
    });

    if (insertError)
    {
      console.error('Supabase build_applications insert error:', insertError);
      return NextResponse.json(
        { error: 'Database submission failed: ' + insertError.message },
        { status: 500 }
      );
    }

    // 2. Sync only the verified caller's own directory record (never match by unverified regNo alone)
    try
    {
      const { data: existingUser } = await supabase
        .from('randomize_directory')
        .select('randomize_id')
        .ilike('email', cleanEmail)
        .maybeSingle();

      if (existingUser?.randomize_id)
      {
        await supabase
          .from('randomize_directory')
          .update({
            name: fullName.trim(),
            phone_number: phoneNumber.trim(),
            outlook_email: cleanOutlook,
            registration_number: cleanRegNo
          })
          .eq('randomize_id', existingUser.randomize_id);
      }
    }
    catch (dirErr)
    {
      console.warn('Directory sync note:', dirErr);
    }

    return NextResponse.json({
      success: true,
      applicationId,
      fullName: fullName.trim(),
      message: 'Your Build with Us application has been recorded successfully.'
    });
  }
  catch (error: any)
  {
    console.error('Build submission error:', error);
    return NextResponse.json(
      { error: error.message || 'An unexpected error occurred while submitting. Please try again.' },
      { status: 500 }
    );
  }
}
