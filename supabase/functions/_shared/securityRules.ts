export function canSyncDiscussion(callerRole: string | null | undefined, self: boolean, action: string) {
  return callerRole === 'owner' || callerRole === 'admin' || (Boolean(callerRole) && self && action === 'add');
}
export function canCreateDirectChat(acceptedFriend: boolean, outgoingLike: boolean, incomingLike: boolean) {
  return acceptedFriend || (outgoingLike && incomingLike);
}
