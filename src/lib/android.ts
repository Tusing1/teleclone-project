import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';

export const android = Capacitor.getPlatform() === 'android';
// Share only features that have matching iOS implementations. FCM stays Android-only.
export const ios = Capacitor.getPlatform() === 'ios';
export const nativeDevice = android || ios;
export const device = registerPlugin<{
  protectChatKey(options:{scope:string; input:string; opening:boolean}):Promise<{output:string}>;
  shareLink(options:{url:string;copy:boolean}):Promise<void>;
  openMeet(options:{code:string}):Promise<void>;
  onWifi():Promise<{allowed:boolean}>;
  appLock(options:{enabled?:boolean}):Promise<{enabled:boolean;available:boolean}>;
  reminder(options:{owner:string;id:string;time:number}):Promise<void>;
  cancelReminders(options:{owner:string}):Promise<void>;
  mute(options:{owner:string;chat:string;until:number}):Promise<void>;
  shareProfile(options:{code:string;quiz?:boolean;copy?:boolean;invite?:boolean}):Promise<void>;
  status(): Promise<{configured:boolean; allowed:boolean; owner:string; renew:boolean}>;
  token(options:{prompt:boolean}): Promise<{token:string}>;
  activate(options:{owner:string}): Promise<void>;
  disable(): Promise<void>;
  output(options:{route:string}):Promise<{route:string; options:string[]}>;
  dismissRead(options:{owner:string;chat:string;event:string}):Promise<void>;
  callCue(options:{owner:string;chat:string;event:string}):Promise<void>;
  notificationSettings():Promise<void>;
  playback(options:{stop:true}|{title:string; playing:boolean; duration:number; position:number; speed:number}):Promise<void>;
  addListener(event:'player'|'callControl',cb:(event:{action:string;position:number})=>void):Promise<PluginListenerHandle>;
  audio(options:{active:boolean;listen?:boolean}): Promise<void>;
  consume(): Promise<{owner?:string; chat?:string; call?:string}>;
  addListener(event:'renew'|'open', cb:()=>void): Promise<PluginListenerHandle>;
}>('StudyDevice');

// Serialize token refresh, account changes and opt-out on this installation.
let pending = Promise.resolve();
export function alerts(owner:string | undefined, mode:'enable'|'disable'|'refresh') {
  if (!android) return Promise.resolve();
  const task = pending.then(async () => {
    const status = await device.status();
    if (status.owner && (status.owner !== owner || mode === 'disable' || !status.allowed)) {
      const previous = localStorage.getItem('alertInstallation');
      localStorage.removeItem('alertInstallation');
      const disabling = device.disable();
      if (owner === status.owner && previous) {
        await supabase.from('android_devices').delete().eq('user_id', owner).eq('id',previous)
          .abortSignal(AbortSignal.timeout(5000));
      }
      await disabling;
      if (mode !== 'enable') return;
    }
    if (!owner || mode === 'disable' || (mode === 'refresh' && !status.owner)) return;
    const id = localStorage.getItem('alertInstallation') || crypto.randomUUID();
    const {token} = await device.token({prompt:mode === 'enable'});
    const {error} = await supabase.from('android_devices').upsert({id,user_id:owner,token})
      .abortSignal(AbortSignal.timeout(10000));
    if (error) throw new Error('Could not register this phone. Try again when connected.');
    localStorage.setItem('alertInstallation',id);
    await device.activate({owner});
  });
  pending = task.catch(()=>{});
  return task;
}
