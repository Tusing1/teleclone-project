-- Review separately before deploying. Test old clients, saved chats and a new DM.
begin;
alter policy "Authenticated users can read public keys" on public.user_encryption_keys to authenticated
using (user_id=(select auth.uid()) or exists(
 select 1 from public.conversation_participants peer
 join public.conversations c on c.id=peer.conversation_id
 join public.conversation_participants me on me.conversation_id=c.id
 where peer.user_id=user_encryption_keys.user_id and me.user_id=(select auth.uid()) and c.type='direct'
));
alter policy "Anyone can view interest categories" on public.interest_categories to authenticated
using ((select auth.uid()) is not null);
commit;
