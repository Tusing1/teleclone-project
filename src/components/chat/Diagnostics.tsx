import {useEffect,useState} from 'react';
import {toast} from 'sonner';
import {issueLabels,diagnostics,sharing,setSharing,clearReports,listenReports} from '@/lib/diagnostics';
import {Switch} from '@/components/ui/switch';
import {Button} from '@/components/ui/button';

export function Diagnostics(){
  const [items,setItems]=useState(diagnostics);
  const [on,toggle]=useState(sharing);
  useEffect(()=>listenReports(()=>setItems(diagnostics())),[]);
  return <section className="space-y-4">
    <div className="flex items-center gap-3">
      <label htmlFor="share-issues" className="flex-1 font-semibold">Share error reports on this device</label>
      <Switch id="share-issues" checked={on} onCheckedChange={next=>{
        if(setSharing(next))toggle(next);else toast.error('Could not save this setting on your device.');
      }}/>
    </div>
    <p className="text-sm leading-relaxed text-muted-foreground">Help us find crashes and frozen screens. New reports send only the issue type, platform and app version. Cloudflare handles the connection and can see your IP address. No messages, account IDs or file names are sent.</p>
    <div className="flex items-center justify-between gap-3 border-t pt-3"><h3 className="font-semibold">On this device</h3>
      {items.length>0 && <Button size="sm" variant="outline" onClick={clearReports}>Clear history</Button>}
    </div>
    <p className="text-xs text-muted-foreground">Up to 20 recent issues from the last 30 days. Changing sharing won’t upload past entries.</p>
    {items.length===0 && <p className="rounded-2xl bg-secondary p-4">No recent issues recorded.</p>}
    {items.map(({time,kind,version})=><div key={time+kind} className="flex items-center justify-between gap-2">
      <div><strong>{issueLabels[kind]}</strong><div className="text-xs text-muted-foreground">{new Date(time).toLocaleString()}</div></div>
      <span className="text-xs text-muted-foreground">{version}</span>
    </div>)}
  </section>;
}
