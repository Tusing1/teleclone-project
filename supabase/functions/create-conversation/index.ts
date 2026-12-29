import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { readSmallJson } from '../_shared/requestBody.ts'
import { z } from 'npm:zod@4.6.7'
import { canCreateDirectChat } from '../_shared/securityRules.ts'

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

    // Create client with service role to bypass RLS
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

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
    if (type === 'direct' && memberIds?.length) {
      if (memberIds.length !== 1 || (participantId && participantId !== memberIds[0])) return new Response(JSON.stringify({ error: 'Direct chats require one peer' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      participantId = memberIds[0]
    }
    if (!type && !participantId) return new Response(JSON.stringify({ error: 'Conversation type required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    console.log('Creating conversation:', { type, name, userId: user.id, enableDiscussion, participantId })

    // Handle participantId - create direct 1:1 conversation (for friend requests)
    if (participantId) {
      if (participantId === user.id || (type && type !== 'direct')) return new Response(JSON.stringify({ error: 'Invalid peer' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      const [friend, outgoing, incoming] = await Promise.all([
        supabaseAdmin.from('friend_requests').select('id').eq('status','accepted').or(`and(sender_id.eq.${user.id},receiver_id.eq.${participantId}),and(sender_id.eq.${participantId},receiver_id.eq.${user.id})`).limit(1),
        supabaseAdmin.from('user_swipes').select('id').eq('swiper_id',user.id).eq('swiped_id',participantId).eq('direction','right').limit(1),
        supabaseAdmin.from('user_swipes').select('id').eq('swiper_id',participantId).eq('swiped_id',user.id).eq('direction','right').limit(1)
      ])
      if (friend.error || outgoing.error || incoming.error || !canCreateDirectChat(Boolean(friend.data?.length),Boolean(outgoing.data?.length),Boolean(incoming.data?.length))) {
        return new Response(JSON.stringify({ error: 'An accepted friendship or mutual connection is required' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      console.log('Creating direct conversation with participant:', participantId)
      
      // Check if a direct conversation already exists between these two users
      const { data: userConversations } = await supabaseAdmin
        .from('conversation_participants')
        .select('conversation_id')
        .eq('user_id', user.id)

      if (userConversations && userConversations.length > 0) {
        const conversationIds = userConversations.map(p => p.conversation_id)
        
        // Get all direct conversations
        const { data: directConversations } = await supabaseAdmin
          .from('conversations')
          .select('id')
          .in('id', conversationIds)
          .eq('type', 'direct')

        if (directConversations) {
          // Check each direct conversation to see if it includes the participant
          for (const conv of directConversations) {
            const { data: participants, count } = await supabaseAdmin
              .from('conversation_participants')
              .select('user_id', { count: 'exact' })
              .eq('conversation_id', conv.id)

            // Direct 1:1 conversation = exactly 2 participants
            if (count === 2 && participants) {
              const participantIds = participants.map(p => p.user_id)
              if (participantIds.includes(user.id) && participantIds.includes(participantId)) {
                console.log('Direct conversation already exists:', conv.id)
                return new Response(JSON.stringify({ id: conv.id }), {
                  status: 200,
                  headers: { ...corsHeaders, 'Content-Type': 'application/json' }
                })
              }
            }
          }
        }
      }

      // Create new direct conversation
      const { data: newConv, error: convError } = await supabaseAdmin
        .from('conversations')
        .insert({ type: 'direct', created_by: user.id })
        .select()
        .single()

      if (convError) {
        console.error('Error creating direct conversation:', convError)
        return new Response(JSON.stringify({ error: convError.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      // Add both participants
      const { error: partError } = await supabaseAdmin
        .from('conversation_participants')
        .insert([
          { conversation_id: newConv.id, user_id: user.id, role: 'member' },
          { conversation_id: newConv.id, user_id: participantId, role: 'member' }
        ])

      if (partError) {
        console.error('Error adding participants:', partError)
        await supabaseAdmin.from('conversations').delete().eq('id', newConv.id)
        return new Response(JSON.stringify({ error: 'Failed to add participants' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      console.log('Direct conversation created:', newConv.id)
      return new Response(JSON.stringify({ id: newConv.id }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    let discussionId = null

    // For "saved" type or self-chat, create "Message Yourself" conversation
    if (type === 'saved' || (type === 'direct' && (!memberIds || memberIds.length === 0))) {
      // Check if self-chat already exists
      const { data: allUserConversations, error: lookupError } = await supabaseAdmin
        .from('conversation_participants')
        .select('conversation_id')
        .eq('user_id', user.id)

      if (lookupError) throw lookupError

      let existingSelfChatId: string | null = null

      if (allUserConversations && allUserConversations.length > 0) {
        const conversationIds = allUserConversations.map(p => p.conversation_id)
        
        // Get all direct conversations
        const { data: directConversations, error: directLookupError } = await supabaseAdmin
          .from('conversations')
          .select('id, created_at')
          .in('id', conversationIds)
          .eq('type', 'direct')
          .order('created_at', { ascending: true })

        if (directLookupError) throw directLookupError

        if (directConversations) {
          for (const conv of directConversations) {
            const { data: participants, count, error: participantLookupError } = await supabaseAdmin
              .from('conversation_participants')
              .select('*', { count: 'exact' })
              .eq('conversation_id', conv.id)

            if (participantLookupError) throw participantLookupError

            // Self-chat = direct conversation with only the current user
            if (count === 1 && participants?.[0]?.user_id === user.id) {
              if (!existingSelfChatId) {
                existingSelfChatId = conv.id
              }
            }
          }
        }
      }

      // Opening Saved must never merge/delete existing chats. The previous cleanup
      // deleted duplicates even when moving their messages failed. Any future
      // consolidation must be a separately verified, transactional operation.

      if (existingSelfChatId) {
        console.log('Self-chat already exists:', existingSelfChatId)
        return new Response(JSON.stringify({ id: existingSelfChatId }), {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      // Create new self-chat conversation
      const { data: selfChat, error: selfChatError } = await supabaseAdmin
        .from('conversations')
        .insert({ type: 'direct', name: null, created_by: user.id })
        .select()
        .single()

      if (selfChatError) {
        console.error('Self-chat creation error:', selfChatError)
        return new Response(JSON.stringify({ error: selfChatError.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      // Add only the current user as participant
      const { error: partError } = await supabaseAdmin
        .from('conversation_participants')
        .insert({ conversation_id: selfChat.id, user_id: user.id, role: 'owner' })

      if (partError) {
        console.error('Error adding participant to self-chat:', partError)
        await supabaseAdmin.from('conversations').delete().eq('id', selfChat.id)
        return new Response(JSON.stringify({ error: 'Failed to create self-chat' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      console.log('Self-chat created:', selfChat.id)
      return new Response(JSON.stringify({ id: selfChat.id }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // For channels with discussion enabled, create discussion group first
    if (type === 'channel' && enableDiscussion) {
      const { data: discussion, error: discError } = await supabaseAdmin
        .from('conversations')
        .insert({
          type: 'group',
          name: `${name} Discussion`,
          description: `Discussion group for ${name} channel`,
          created_by: user.id
        })
        .select()
        .single()

      if (discError) {
        console.error('Discussion creation error:', discError)
      } else {
        discussionId = discussion.id
        console.log('Discussion group created:', discussionId)

        // Add owner to discussion
        await supabaseAdmin
          .from('conversation_participants')
          .insert({ conversation_id: discussionId, user_id: user.id, role: 'owner' })
      }
    }

    // Create the main conversation (channel or group)
    const { data: conversation, error: convError } = await supabaseAdmin
      .from('conversations')
      .insert({
        type,
        name: name || null,
        description: description || null,
        created_by: user.id,
        linked_discussion_id: discussionId
      })
      .select()
      .single()

    if (convError) {
      console.error('Conversation creation error:', convError)
      return new Response(JSON.stringify({ error: convError.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    console.log('Conversation created:', conversation.id)

    // Add participants
    const participants = [
      { conversation_id: conversation.id, user_id: user.id, role: 'owner' }
    ]

    // Also add to discussion group if it exists
    const discussionParticipants = discussionId ? [
      { conversation_id: discussionId, user_id: user.id, role: 'owner' }
    ] : []

    if (memberIds && memberIds.length > 0) {
      memberIds.forEach((id: string) => {
        participants.push({ conversation_id: conversation.id, user_id: id, role: 'member' })
        // Also add to discussion group
        if (discussionId) {
          discussionParticipants.push({ conversation_id: discussionId, user_id: id, role: 'member' })
        }
      })
    }

    const { error: participantError } = await supabaseAdmin
      .from('conversation_participants')
      .insert(participants)

    if (participantError) {
      console.error('Participant error:', participantError)
    }

    // Add members to discussion group
    if (discussionParticipants.length > 1) {
      const { error: discPartError } = await supabaseAdmin
        .from('conversation_participants')
        .insert(discussionParticipants.slice(1)) // Owner already added above

      if (discPartError) {
        console.error('Discussion participant error:', discPartError)
      }
    }

    console.log('Participants added successfully')

    return new Response(JSON.stringify({ 
      id: conversation.id,
      discussionId 
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (error: unknown) {
    console.error('Error:', error)
    const message = error instanceof Error ? error.message : 'Unknown error'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
