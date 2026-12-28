ALTER POLICY "System can create referrals" ON public.user_referrals TO authenticated
 WITH CHECK (referred_id=(select auth.uid()) AND referrer_id<>referred_id);
CREATE OR REPLACE FUNCTION public.award_referral_tokens()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NEW.referrer_id IS NULL OR NEW.referred_id IS NULL OR NEW.referrer_id=NEW.referred_id
 THEN RAISE EXCEPTION 'Self-referrals cannot earn rewards' USING ERRCODE='42501'; END IF;
 UPDATE public.study_tokens SET balance=balance+50,total_earned=total_earned+50,updated_at=now() WHERE user_id=NEW.referrer_id;
 INSERT INTO public.token_transactions(user_id,amount,transaction_type,activity_type,description)
 VALUES(NEW.referrer_id,50,'earn','referral','Referred a new user');
 RETURN NEW;
END $$;
