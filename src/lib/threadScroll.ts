// Keep the header, composer and enclosing application stationary. A browser
// scrollIntoView also moves overflow-hidden ancestors such as the chat shell.
export function scrollToLatest(list:HTMLElement|null){
  if(list)list.scrollTop=list.scrollHeight;
}

export function centerMessage(message:HTMLElement,behavior:ScrollBehavior='instant'){
  const list=message.closest<HTMLElement>('[data-thread-scroll]');
  if(!list)return;
  const viewport=list.getBoundingClientRect();
  const row=message.getBoundingClientRect();
  const inset=Math.max(0,(list.clientHeight-row.height)/2);
  list.scrollTo({top:list.scrollTop+row.top-viewport.top-inset,behavior});
}
