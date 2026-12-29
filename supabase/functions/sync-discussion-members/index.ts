import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { readSmallJson } from '../_shared/requestBody.ts'
import { z } from 'npm:zod@4.6.7'

// This function syncs channel members to their linked discussion groups
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    // SECURITY: Verify the request has a valid authorization header
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      console.error('Missing authorization header')
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Create a client with the user's token to verify authentication
    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    // Verify the user is authenticated
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser()
    if (userError || !user) {
      console.error('Invalid user token:', userError)
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const body = await readSmallJson(req, corsHeaders)
    if (body instanceof Response) return body
    const parsed = z.object({ channelId: z.string().uuid(), userId: z.string().uuid().optional(), action: z.enum(['add','remove','sync_all']) }).safeParse(body.value)
    if (!parsed.success || (parsed.data.action !== 'sync_all' && !parsed.data.userId)) {
      return new Response(JSON.stringify({ error: 'Invalid sync request' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }
    const { channelId, userId, action } = parsed.data
    // The caller's authenticated database session resolves the target and
    // checks both memberships inside the same transaction as the write.
    const {data, error} = await supabaseUser.rpc('study_sync_discussion', {
      room: channelId, peer: userId ?? null, operation: action
    })
    if (error || data !== true) return Response.json({error:'Discussion unavailable'}, {status:403, headers:corsHeaders})

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (error: unknown) {
    console.error('Error:', error)
    const message = 'Could not sync discussion'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
