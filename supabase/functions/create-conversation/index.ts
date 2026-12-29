import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { readSmallJson } from '../_shared/requestBody.ts'
import { z } from 'npm:zod@4.6.7'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'No authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Verify the user's token
    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: { user }, error: userError } = await supabaseUser.auth.getUser()
    if (userError || !user) {
      console.error('Auth error:', userError)
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const body = await readSmallJson(req, corsHeaders)
    if (body instanceof Response) return body
    const parsed = z.object({
      type: z.enum(['direct','group','channel','saved']).optional(), name: z.string().max(200).optional(),
      description: z.string().max(2000).optional(), memberIds: z.array(z.string().uuid()).max(100).optional(),
      enableDiscussion: z.boolean().optional(), participantId: z.string().uuid().optional()
    }).safeParse(body.value)
    if (!parsed.success) return new Response(JSON.stringify({ error: 'Invalid conversation request' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    const { type, name, description, memberIds, enableDiscussion } = parsed.data
    let { participantId } = parsed.data
    if ((type === 'direct' || participantId) && memberIds?.length) {
      if (memberIds.length !== 1 || (participantId && participantId !== memberIds[0])) return new Response(JSON.stringify({ error: 'Direct chats require one peer' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      participantId = memberIds[0]
    }
    if (!type && !participantId) return new Response(JSON.stringify({ error: 'Conversation type required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    // The database derives the actor from this session. Serialized lookup and
    // creation keep older clients from racing the in-app direct and saved flows.
    if (participantId) {
      if (participantId === user.id || (type && type !== 'direct')) {
        return Response.json({error:'Invalid peer'}, {status:400, headers:corsHeaders})
      }
      const {data, error} = await supabaseUser.rpc('study_direct_chat', {peer:participantId})
      if (error || !data) return Response.json({error:'Chat unavailable'}, {status:403, headers:corsHeaders})
      return Response.json({id:data}, {headers:corsHeaders})
    }
    if (type === 'saved' || type === 'direct') {
      const {data, error} = await supabaseUser.rpc('get_or_create_saved_messages')
      if (error || !data) return Response.json({error:'Saved Messages unavailable'}, {status:500, headers:corsHeaders})
      return Response.json({id:data}, {headers:corsHeaders})
    }

    if (type !== 'group' && type !== 'channel') return Response.json({error:'Invalid room type'}, {status:400,headers:corsHeaders})
    // Use the caller session, with database-enforced contact and block checks.
    const {data: room, error: roomError} = await supabaseUser.rpc('study_create_room', {
      kind:type, title:name ?? '', details:description ?? null, peers:memberIds ?? [],
      discussion:type === 'channel' && enableDiscussion === true
    })
    if (roomError || !room?.id) return Response.json({error:'Choose accepted contacts and a room name'}, {status:403,headers:corsHeaders})
    return Response.json({id:room.id, discussionId:room.discussionId ?? null}, {status:200,headers:corsHeaders})
  } catch {
    const message = 'Could not create conversation'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
