// Injected only by the unsigned build after sync. Never part of the distributed assets.
(() => {
  const scene=window.studyGramScene;
  if(!['inbox','channel','connect','settings'].includes(scene)) return;
  const id=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const time=mins=>new Date(Date.now()-mins*60000).toISOString();
  const me=id(1);
  const names=['Amara Kato','Maya Okello','Sam Kizza','Joel Amani','Lina Namuli','Elijah Kato'];
  const people=names.map((full_name,i)=>({id:id(i+31),user_id:id(i+1),full_name,username:full_name.split(' ')[0].toLowerCase(),avatar_url:null,
    interests:['Health sciences','Anatomy'],created_at:time(5000),updated_at:time(120),last_seen:time(30)}));
  const user={id:me,email:'amara@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:time(5000)};
  const rows=[
    ['channel','Anatomy Studio','Quick recap before our next class',2,3],
    ['direct',1,'I saved the notes for our study session.',6,1],
    ['group','Clinical Skills','Let’s practise the handover in pairs.',16,0],
    ['direct',2,'That diagram makes so much sense now!',28,0],
    ['channel','Study Resources','New revision pack for this week',52,6],
    ['group','Library Crew','Table by the window at 4?',80,0],
    ['direct',4,'Ready for the practice quiz?',103,0],
    ['channel','Weekly Challenges','Ten questions to test your memory',202,0],
    ['direct',3,'See you after the tutorial.',299,0]
  ];
  const inbox=rows.map(([type,name,content,ago,unreadCount],i)=>{
    const chat=id(100+i),peer=typeof name==='number'?name:1;
    const participants=(type==='direct'?[people[0],people[peer]]:people).map((profile,n)=>({
      id:id(500+i*10+n),user_id:profile.user_id,role:n===1?'owner':'member',conversation_id:chat,profile,joined_at:time(5000)
    }));
    return {id:chat,type,name:typeof name==='string'?name:null,created_at:time(4900),updated_at:time(ago),
      participants,unreadCount,subscriber_count:82,created_by:people[peer].user_id,is_archived:false,
      lastMessage:{id:id(200+i),conversation_id:chat,sender_id:people[peer].user_id,message_type:'text',content,created_at:time(ago)}};
  });
  const posts=[
    'Quick recap before our next class\n\nTrace the blood flow from the right atrium all the way back to the left atrium. Which vessels carry it to the lungs?',
    'Study tip\n\nDraw the four chambers from memory, then use a different colour for each side of the heart.',
    'Today’s focus  ·  The heart\n\nWe’ll start with the chambers, move on to valves and finish with a short practice quiz.',
    'Welcome to Anatomy Studio! Save the topics you want to revisit before Friday’s session.'
  ].map((content,i)=>({...inbox[0].lastMessage,id:id(200-i),content,created_at:time([2,14,26,60][i]),updated_at:time(2),view_count:38+i*4}));
  const session={access_token:'fictional.simulator.only',refresh_token:'simulator-only',token_type:'bearer',expires_in:3600,
    expires_at:Math.floor(Date.now()/1000)+3600,user};
  localStorage.clear();
  localStorage.setItem('sb-studygram-auth-token',JSON.stringify(session));
  const original=window.fetch.bind(window);
  window.fetch=async(input,opts={})=>{
    const u=new URL(typeof input==='string'?input:input.url||input,location.href);
    if(u.protocol===location.protocol && u.host===location.host || ['data:','blob:'].includes(u.protocol))return original(input,opts);
    if(u.hostname!=='studygram.invalid') throw Error('External access disabled for simulator');
    const table=u.pathname.split('/').pop();
    const headers=new Headers(opts.headers||input.headers);
    const single=headers.get('accept')?.includes('object');
    const body={user,token:session,profiles:[people[0]],study_directory:people,study_inbox:inbox,
      messages:posts,conversation_participants:inbox[0].participants,conversations:[inbox[0]]}[table]??[];
    const one=u.searchParams;
    const probe=one.get('id')==='eq.'+id(888);
    const peer=one.get('id')==='eq.'+id(101)||one.get('conversation_id')==='eq.'+id(101);
    const rows=table==='calls' && probe ? [{id:id(888),conversation_id:id(101),call_type:'voice',
      started_at:time(0),started_by:id(2),is_active:true}] :
      table==='conversations' && peer ? [inbox[1]] :
      table==='conversation_participants' && peer ? [inbox[1].participants[0]] :
      table==='study_directory' && one.get('user_id')==='eq.'+id(2) ? [people[1]] : body;
    const records=Array.isArray(rows)&&single?rows[0]??null:rows;
    return new Response(JSON.stringify(records),{status:200,headers:{'content-type':'application/json'}});
  };
  window.WebSocket=class IsolatedSocket extends EventTarget {
    static OPEN=1;readyState=0;send(){} close(){this.readyState=3;}
    constructor(){super();setTimeout(()=>{this.readyState=1;this.onopen?.({});},20);}
    addEventListener(...a){super.addEventListener(...a);}
  };
  const checkPrompt=setInterval(()=>{
    const dialog=document.querySelector('[role=dialog]');
    if(!dialog?.querySelector('[aria-label="Decline call"]') || !dialog.querySelector('[aria-label="Accept call"]') ||
       !dialog.innerText.includes('Maya Okello'))return;
    clearInterval(checkPrompt);
    window.webkit?.messageHandlers?.studyGramReady?.postMessage('fallback');
  },300);
  const button=label=>document.querySelector('[aria-label^="'+label+'"]');
  let sent=false;
  const timer=setInterval(()=>{
    const body=document.body?.innerText||'';
    if(!sent && body.includes('Anatomy Studio') && body.includes('Maya Okello')){
      const actions={channel:[...document.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent==='Anatomy Studio'),
        connect:button('Connect'),settings:button('Open settings')};
      if(scene!=='inbox' && !actions[scene])return;
      sent=true;actions[scene]?.click();
    }
    if(!sent||!body.includes({channel:'Trace the blood',inbox:'Maya Okello',connect:'study well',settings:'Storage and downloads'}[scene]))return;
    clearInterval(timer);
    document.fonts.ready.then(()=>setTimeout(()=>window.webkit?.messageHandlers?.studyGramReady?.postMessage(scene),1400));
  },300);
})();
