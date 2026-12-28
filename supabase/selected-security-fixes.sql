-- Only remediation for the selected Security tab findings.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT _user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

-- Internal helper is not callable through the public API. A channel ban overrides
-- both direct discussion membership and inherited channel access.
CREATE OR REPLACE FUNCTION public.security_member(target_user uuid, target_conversation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT target_user IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.channel_banned_users b WHERE b.user_id = target_user
   AND (b.conversation_id = target_conversation OR EXISTS (
     SELECT 1 FROM public.conversations c WHERE c.id = b.conversation_id AND c.linked_discussion_id = target_conversation))
 ) AND (EXISTS (SELECT 1 FROM public.conversation_participants p WHERE p.user_id = target_user AND p.conversation_id = target_conversation)
 OR EXISTS (SELECT 1 FROM public.conversations c JOIN public.conversation_participants p ON p.conversation_id = c.id
 WHERE c.linked_discussion_id = target_conversation AND p.user_id = target_user));
$$;
REVOKE ALL ON FUNCTION public.security_member(uuid,uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_conversation_member(_user_id uuid, _conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT auth.uid() IS NOT NULL AND (_user_id = auth.uid() OR public.security_member(auth.uid(), _conversation_id))
 AND public.security_member(_user_id, _conversation_id);
$$;
CREATE OR REPLACE FUNCTION public.has_user_relationship(_viewer_id uuid, _profile_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT _viewer_id = auth.uid() AND (
 _viewer_id = _profile_user_id OR EXISTS (SELECT 1 FROM public.conversation_participants a
 JOIN public.conversation_participants b ON a.conversation_id = b.conversation_id
 WHERE a.user_id = _viewer_id AND b.user_id = _profile_user_id AND public.security_member(_viewer_id,a.conversation_id))
 OR EXISTS (SELECT 1 FROM public.user_matches WHERE (user1_id = _viewer_id AND user2_id = _profile_user_id) OR (user2_id = _viewer_id AND user1_id = _profile_user_id))
 OR EXISTS (SELECT 1 FROM public.friend_requests WHERE (sender_id = _viewer_id AND receiver_id = _profile_user_id) OR (receiver_id = _viewer_id AND sender_id = _profile_user_id)));
$$;
-- Preserve each policy's condition, but do not invoke authenticated-only helpers for anon.
ALTER POLICY "Members can view banned users" ON public.channel_banned_users TO authenticated;
ALTER POLICY "Members can view invite links" ON public.channel_invite_links TO authenticated;
ALTER POLICY "Users can view participants of their conversations" ON public.conversation_participants TO authenticated;
ALTER POLICY "Users can view conversations they participate in" ON public.conversations TO authenticated;
ALTER POLICY "Users can view related profiles" ON public.profiles TO authenticated;
ALTER POLICY "Admins can update all purchases" ON public.token_purchases TO authenticated;
ALTER POLICY "Admins can view all purchases" ON public.token_purchases TO authenticated;
ALTER POLICY "Admins can manage roles" ON public.user_roles TO authenticated;
ALTER POLICY "Admins can view all roles" ON public.user_roles TO authenticated;
ALTER POLICY "Admins can update any user tokens" ON public.study_tokens TO authenticated;
ALTER POLICY "Admins can create transactions for users" ON public.token_transactions TO authenticated;
ALTER POLICY "Members can view scheduled calls" ON public.scheduled_calls TO authenticated;
ALTER POLICY "Members can view invite link uses" ON public.invite_link_uses TO authenticated;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role), public.is_conversation_member(uuid,uuid), public.has_user_relationship(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role), public.is_conversation_member(uuid,uuid), public.has_user_relationship(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.get_invite_by_code(invite_code text)
RETURNS SETOF public.channel_invite_links LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF auth.uid() IS NULL THEN RETURN; END IF;
 RETURN QUERY SELECT l.* FROM public.channel_invite_links l
 WHERE l.code = invite_code AND l.is_active AND (l.expires_at IS NULL OR l.expires_at > now())
 AND (l.max_uses IS NULL OR l.uses_count < l.max_uses)
 AND EXISTS (SELECT 1 FROM public.conversation_participants p WHERE p.conversation_id=l.conversation_id AND p.user_id=l.created_by AND p.role IN ('owner','admin'))
 AND NOT EXISTS (SELECT 1 FROM public.channel_banned_users b WHERE b.conversation_id=l.conversation_id AND b.user_id=auth.uid());
END $$;
CREATE OR REPLACE FUNCTION public.get_invite_details(invite_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.channel_invite_links; c record;
BEGIN
 SELECT * INTO l FROM public.get_invite_by_code(invite_code); IF l.id IS NULL THEN RETURN NULL; END IF;
 SELECT id,name,type,description,avatar_url,subscriber_count INTO c FROM public.conversations WHERE id=l.conversation_id;
 RETURN jsonb_build_object('invite',jsonb_build_object('id',l.id,'conversation_id',l.conversation_id,'is_active',l.is_active,'expires_at',l.expires_at,'max_uses',l.max_uses,'uses_count',l.uses_count),
 'conversation',to_jsonb(c),'is_member',public.security_member(auth.uid(),l.conversation_id));
END $$;
CREATE OR REPLACE FUNCTION public.join_channel_with_invite_code(invite_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.channel_invite_links; actor uuid := auth.uid();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to join' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM public.channel_invite_links WHERE code=invite_code FOR UPDATE;
 IF l.id IS NULL OR NOT l.is_active OR (l.expires_at IS NOT NULL AND l.expires_at <= now()) OR (l.max_uses IS NOT NULL AND l.uses_count >= l.max_uses)
 OR NOT EXISTS (SELECT 1 FROM public.conversation_participants WHERE conversation_id=l.conversation_id AND user_id=l.created_by AND role IN ('owner','admin'))
 OR EXISTS (SELECT 1 FROM public.channel_banned_users WHERE conversation_id=l.conversation_id AND user_id=actor)
 THEN RAISE EXCEPTION 'This invitation is unavailable' USING ERRCODE='42501'; END IF;
 IF public.security_member(actor,l.conversation_id) THEN RETURN jsonb_build_object('success',true,'conversation_id',l.conversation_id,'already_member',true); END IF;
 INSERT INTO public.conversation_participants(conversation_id,user_id,role) VALUES(l.conversation_id,actor,'member');
 INSERT INTO public.invite_link_uses(invite_link_id,user_id) VALUES(l.id,actor);
 UPDATE public.channel_invite_links SET uses_count=uses_count+1 WHERE id=l.id;
 RETURN jsonb_build_object('success',true,'conversation_id',l.conversation_id);
END $$;
REVOKE EXECUTE ON FUNCTION public.get_invite_by_code(text),public.get_invite_details(text),public.join_channel_with_invite_code(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_invite_by_code(text),public.get_invite_details(text),public.join_channel_with_invite_code(text) TO authenticated,service_role;
ALTER POLICY "Members can view invite link uses" ON public.invite_link_uses TO authenticated
 USING (EXISTS (SELECT 1 FROM public.channel_invite_links l WHERE l.id=invite_link_id AND public.conversation_actor_role(l.conversation_id) IN ('owner','admin')));
DROP POLICY "Users can record their own link use" ON public.invite_link_uses;
REVOKE INSERT ON public.invite_link_uses FROM anon,authenticated;

CREATE OR REPLACE FUNCTION public.security_membership_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 UPDATE public.conversations SET subscriber_count=coalesce(subscriber_count,0)+1 WHERE id=NEW.conversation_id AND type='channel'; RETURN NEW;
 ELSE
 UPDATE public.conversations SET subscriber_count=greatest(coalesce(subscriber_count,0)-1,0) WHERE id=OLD.conversation_id AND type='channel'; RETURN OLD;
 END IF;
END $$;
CREATE TRIGGER security_membership_count AFTER INSERT OR DELETE ON public.conversation_participants FOR EACH ROW EXECUTE FUNCTION public.security_membership_count();
-- Backfill counts as part of installing the server-owned counter.
UPDATE public.conversations c SET subscriber_count=(SELECT count(*) FROM public.conversation_participants p WHERE p.conversation_id=c.id) WHERE c.type='channel';

CREATE OR REPLACE FUNCTION public.security_ban_audit()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF current_user='authenticated' THEN NEW.banned_by:=auth.uid(); NEW.banned_at:=now(); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER security_ban_audit BEFORE INSERT ON public.channel_banned_users FOR EACH ROW EXECUTE FUNCTION public.security_ban_audit();

CREATE OR REPLACE FUNCTION public.security_friend_request()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
 IF NEW.sender_id IS DISTINCT FROM auth.uid() OR NEW.sender_id=NEW.receiver_id OR NEW.status IS DISTINCT FROM 'pending' OR NEW.responded_at IS NOT NULL
 THEN RAISE EXCEPTION 'Invalid friend request' USING ERRCODE='42501'; END IF;
 NEW.created_at:=now();
 ELSE
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.sender_id IS DISTINCT FROM OLD.sender_id OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
 OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.message IS DISTINCT FROM OLD.message OR OLD.receiver_id IS DISTINCT FROM auth.uid()
 OR OLD.status IS DISTINCT FROM 'pending' OR NEW.status NOT IN ('accepted','rejected') OR NEW.status IS NULL
 THEN RAISE EXCEPTION 'Invalid friend request response' USING ERRCODE='42501'; END IF;
 NEW.responded_at:=now();
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER security_friend_request BEFORE INSERT OR UPDATE ON public.friend_requests FOR EACH ROW EXECUTE FUNCTION public.security_friend_request();
ALTER POLICY "Users can send friend requests" ON public.friend_requests TO authenticated WITH CHECK (sender_id=(select auth.uid()) AND status='pending' AND sender_id<>receiver_id);
ALTER POLICY "Receivers can update request status" ON public.friend_requests TO authenticated USING (receiver_id=(select auth.uid())) WITH CHECK(receiver_id=(select auth.uid()));

CREATE OR REPLACE FUNCTION public.security_match()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF auth.uid() IS NULL OR auth.uid() NOT IN (NEW.user1_id,NEW.user2_id) OR NEW.user1_id=NEW.user2_id
 OR NOT EXISTS(SELECT 1 FROM public.user_swipes WHERE swiper_id=NEW.user1_id AND swiped_id=NEW.user2_id AND direction='right')
 OR NOT EXISTS(SELECT 1 FROM public.user_swipes WHERE swiper_id=NEW.user2_id AND swiped_id=NEW.user1_id AND direction='right')
 OR (NEW.conversation_id IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM public.conversations WHERE id=NEW.conversation_id AND type='direct')
 OR NOT public.security_member(NEW.user1_id,NEW.conversation_id) OR NOT public.security_member(NEW.user2_id,NEW.conversation_id)))
 THEN RAISE EXCEPTION 'Mutual interest is required' USING ERRCODE='42501'; END IF;
 NEW.matched_at:=now(); RETURN NEW;
END $$;
CREATE TRIGGER security_match BEFORE INSERT ON public.user_matches FOR EACH ROW EXECUTE FUNCTION public.security_match();

CREATE OR REPLACE FUNCTION public.guard_call_control()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid:=auth.uid(); kind text;
BEGIN
 IF actor IS NULL THEN RETURN NEW; END IF;
 SELECT type INTO kind FROM public.conversations WHERE id=NEW.conversation_id;
 IF TG_OP='INSERT' THEN
 IF NEW.started_by IS DISTINCT FROM actor OR NOT public.security_member(actor,NEW.conversation_id) THEN RAISE EXCEPTION 'Invalid call host' USING ERRCODE='42501'; END IF;
 IF kind IN ('channel','group') AND NOT EXISTS(SELECT 1 FROM public.conversation_participants WHERE conversation_id=NEW.conversation_id AND user_id=actor AND role IN ('owner','admin')) THEN RAISE EXCEPTION 'Only administrators can start this call' USING ERRCODE='42501'; END IF;
 NEW.started_at:=now();
 ELSE
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id OR NEW.started_by IS DISTINCT FROM OLD.started_by OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN RAISE EXCEPTION 'Call identity and start time cannot change' USING ERRCODE='42501'; END IF;
 IF kind<>'direct' AND actor<>OLD.started_by AND NOT EXISTS(SELECT 1 FROM public.conversation_participants WHERE conversation_id=OLD.conversation_id AND user_id=actor AND role IN ('owner','admin')) THEN RAISE EXCEPTION 'Only the host or administrator can manage this call' USING ERRCODE='42501'; END IF;
 IF NOT OLD.is_active AND (NEW.is_active OR NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN RAISE EXCEPTION 'Ended call times cannot change' USING ERRCODE='42501'; END IF;
 END IF;
 IF NEW.is_active THEN NEW.ended_at:=NULL; ELSIF TG_OP='INSERT' OR OLD.is_active THEN NEW.ended_at:=now(); END IF;
 RETURN NEW;
END $$;
ALTER POLICY signals_select ON public.call_signals USING (((to_user=(select auth.uid())) OR (from_user=(select auth.uid()))) AND EXISTS(SELECT 1 FROM public.calls c WHERE c.id=call_id AND c.is_active AND public.is_conversation_member((select auth.uid()),c.conversation_id)));
-- Own history remains visible; former attendee details are private to the host/admins.
ALTER POLICY participants_select ON public.call_participants USING (EXISTS(SELECT 1 FROM public.calls c WHERE c.id=call_id AND public.is_conversation_member((select auth.uid()),c.conversation_id)
 AND (user_id=(select auth.uid()) OR c.started_by=(select auth.uid()) OR public.conversation_actor_role(c.conversation_id) IN ('owner','admin') OR (c.is_active AND left_at IS NULL))));
ALTER POLICY "Members can view scheduled calls" ON public.scheduled_calls TO authenticated USING(public.is_conversation_member((select auth.uid()),conversation_id) AND (NOT is_cancelled OR public.conversation_actor_role(conversation_id) IN ('owner','admin')));

CREATE OR REPLACE FUNCTION public.record_message_view(p_message_id uuid,p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m record; inserted integer;
BEGIN
 IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Invalid viewer' USING ERRCODE='42501'; END IF;
 SELECT sender_id,conversation_id INTO m FROM public.messages WHERE id=p_message_id;
 IF m.sender_id IS NULL OR NOT public.security_member(auth.uid(),m.conversation_id) THEN RAISE EXCEPTION 'Message unavailable' USING ERRCODE='42501'; END IF;
 IF m.sender_id=auth.uid() THEN RETURN false; END IF;
 INSERT INTO public.message_views(message_id,user_id) VALUES(p_message_id,auth.uid()) ON CONFLICT(message_id,user_id) DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 IF inserted=1 THEN UPDATE public.messages SET view_count=coalesce(view_count,0)+1 WHERE id=p_message_id; END IF;
 RETURN inserted=1;
END $$;
CREATE OR REPLACE FUNCTION public.increment_view_count(message_id uuid,viewer_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.record_message_view(message_id,viewer_id); END $$;
REVOKE EXECUTE ON FUNCTION public.record_message_view(uuid,uuid),public.increment_view_count(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_message_view(uuid,uuid),public.increment_view_count(uuid,uuid) TO authenticated,service_role;
-- Only the atomic view-recording function may create receipts.
DROP POLICY "Members can record their own receipts" ON public.message_views;
REVOKE INSERT ON public.message_views FROM authenticated,anon;
CREATE OR REPLACE FUNCTION public.security_message_views()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF current_user='authenticated' AND ((TG_OP='INSERT' AND coalesce(NEW.view_count,0)<>0) OR (TG_OP='UPDATE' AND NEW.view_count IS DISTINCT FROM OLD.view_count))
 THEN RAISE EXCEPTION 'View counts are managed automatically' USING ERRCODE='42501'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER security_message_views BEFORE INSERT OR UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.security_message_views();

DROP POLICY "Users can insert their own tokens" ON public.study_tokens;
DROP POLICY "Users can update their own tokens" ON public.study_tokens;
ALTER POLICY "Admins can update any user tokens" ON public.study_tokens TO authenticated USING((select public.has_role((select auth.uid()),'admin'))) WITH CHECK((select public.has_role((select auth.uid()),'admin')));
DROP POLICY "Users can insert their own token transactions" ON public.token_transactions;
ALTER POLICY "Admins can create transactions for users" ON public.token_transactions TO authenticated WITH CHECK((select public.has_role((select auth.uid()),'admin')));
DROP POLICY "Users can update their own premium status" ON public.premium_unlocks;
DROP POLICY "Users can update their premium" ON public.premium_unlocks;
REVOKE INSERT,UPDATE ON public.premium_unlocks FROM authenticated,anon;

ALTER POLICY "Authenticated users can upload media" ON storage.objects TO authenticated
 WITH CHECK(bucket_id='chat-media' AND owner_id=(select auth.uid()::text) AND (storage.foldername(name))[1]=(select auth.uid()::text));
-- This restricts enumeration without changing existing public media URLs.
ALTER POLICY "Anyone can view chat media" ON storage.objects TO authenticated
 USING(bucket_id='chat-media' AND (owner_id=(select auth.uid()::text) OR (storage.foldername(name))[1]=(select auth.uid()::text)));
