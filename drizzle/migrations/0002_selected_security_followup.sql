-- Only remediation for the selected Security tab findings.
-- AI usage counters are server-owned; clients may read their own row only.
DROP POLICY IF EXISTS "Users can insert their own AI usage" ON public.ai_usage;
DROP POLICY IF EXISTS "Users can update their own AI usage" ON public.ai_usage;
REVOKE INSERT, UPDATE ON public.ai_usage FROM PUBLIC, anon, authenticated;

-- Ownership alone must not outlive access to the conversation that shared a file.
ALTER POLICY "Read attachments shared with this account" ON storage.objects
TO authenticated
USING (bucket_id='study-files' AND study_privacy.read_attachment(name));

-- Direct-call recording follows the same host-only rule already shown in the UI.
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
 IF kind='direct' AND actor<>OLD.started_by AND (
   NEW.is_recording IS DISTINCT FROM OLD.is_recording
   OR NEW.recording_title IS DISTINCT FROM OLD.recording_title
   OR NEW.recording_url IS DISTINCT FROM OLD.recording_url
   OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
 ) THEN RAISE EXCEPTION 'Only the call host can manage recording' USING ERRCODE='42501'; END IF;
 IF NOT OLD.is_active AND (NEW.is_active OR NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN RAISE EXCEPTION 'Ended call times cannot change' USING ERRCODE='42501'; END IF;
 END IF;
 IF NEW.is_active THEN NEW.ended_at:=NULL; ELSIF TG_OP='INSERT' OR OLD.is_active THEN NEW.ended_at:=now(); END IF;
 RETURN NEW;
END $$;
