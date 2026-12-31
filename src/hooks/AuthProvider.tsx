import { startNotes,forgetPending } from '@/lib/localNotes';
import { clearRecent, startRecent } from '@/lib/recentChats';
import { toast } from 'sonner';
import {appleAlerts} from '@/lib/applePush';
import { nativeDevice, ios, alerts, device } from '@/lib/android';
import { disconnectDevice } from '@/lib/encryptionSession';
import { publicOrigin } from '@/lib/mobile';
import { useState, useEffect, useRef, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Profile } from '@/types/chat';
import type { StudyDetails } from '@/lib/studyDetails';
import { uploadProfilePicture } from '@/lib/profilePicture';

import {AuthContext} from './useAuth';

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  // Offline access is local only. Never treat a saved ID as a live Supabase login.
  const [connected,setConnected]=useState(navigator.onLine);
  const marker='studygram:last-signed-in';
  const [lastOwner,setLastOwner]=useState<string|undefined>(()=>{
    if(!nativeDevice)return;
    try{return localStorage.getItem(marker)||undefined;}catch{return;}
  });
  const remember=(id?:string)=>{
    if(!nativeDevice)return;
    setLastOwner(id);
    try{if(id)localStorage.setItem(marker,id);else localStorage.removeItem(marker);}catch{ /* Local storage may be disabled. */ }
  };
  useEffect(()=>{
    const check=()=>setConnected(navigator.onLine);
    window.addEventListener('online',check);window.addEventListener('offline',check);
    return ()=>{window.removeEventListener('online',check);window.removeEventListener('offline',check);};
  },[]);
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const activeUser = useRef<string>();
  const profileRevision = useRef(0);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let loadedId: string | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        const next=session?.user?.id;
        if (activeUser.current && activeUser.current!==next) {
          void clearRecent(activeUser.current);
          void forgetPending(activeUser.current).catch(()=>{});
          if(nativeDevice) void device.cancelReminders({owner:activeUser.current}).catch(()=>{});
          queryClient.clear();
        }
        if(next){startRecent(next);startNotes(next);}
        if(event==='SIGNED_OUT')remember();
        else if(session?.user)remember(session.user.id);
        activeUser.current = session?.user?.id;
        setSession(session);
        setUser(session?.user ?? null);

        setLoading(false);
        if (session?.user && loadedId === session.user.id && event !== "USER_UPDATED") return;
        if (loadedId !== next) {
          profileRevision.current++;
          setProfile(null);
        }
        loadedId = next;
        if (session?.user) {
          setTimeout(() => {
            if (loadedId === session.user.id) void fetchProfile(session.user.id);
          }, 0);
        } else {
          queryClient.clear(); // Never retain another account’s plaintext message cache.
        }
      }
    );

    return () => subscription.unsubscribe();
  }, [queryClient]);

  const fetchProfile = async (userId: string, updateLastSeen = true) => {
    const revision = ++profileRevision.current;
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (!error && data && userId === activeUser.current && revision === profileRevision.current) {
      setProfile(data as Profile);
      if (!updateLastSeen) return;
      // Last seen is historical; live presence is never inferred from a login flag.
      await supabase
        .from('profiles')
        .update({ last_seen: new Date().toISOString() })
        .eq('user_id', userId);
    }
  };

  const refreshProfile = async (saved?: Profile) => {
    if (!saved) {
      if (user) await fetchProfile(user.id, false);
      return;
    }
    if (saved.user_id !== activeUser.current) return;
    // A slower read started during an auth metadata update must not roll back this save.
    profileRevision.current++;
    setProfile(saved);
    void queryClient.invalidateQueries({ queryKey: ['conversations', saved.user_id] });
    void queryClient.invalidateQueries({ queryKey: ['messages', saved.user_id], refetchType: 'none' });
  };

  useEffect(() => {
    const reload = () => {
      if (activeUser.current && navigator.onLine && document.visibilityState === 'visible') {
        void fetchProfile(activeUser.current, false);
      }
    };
    document.addEventListener('visibilitychange', reload);
    window.addEventListener('online', reload);
    return () => {
      document.removeEventListener('visibilitychange', reload);
      window.removeEventListener('online', reload);
    };
  }, []);

  const signUp = async (email: string, password: string, username: string, fullName?: string, studyDetails?: StudyDetails, avatar?:File) => {
    const redirectUrl = `${publicOrigin()}/`;

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          username,
          full_name: fullName || username,
          ...(studyDetails ? { study_details: studyDetails } : {}),
        }
      }
    });

    if(!error && avatar){
      if(data.session && data.user){
        try{
          const avatar_url = await uploadProfilePicture(data.user.id, avatar);
          const updated = await supabase.from('profiles').update({avatar_url}).eq('user_id',data.user.id).select('*').single();
          if (updated.error || updated.data.avatar_url !== avatar_url) throw new Error('Picture was not saved.');
          await refreshProfile(updated.data as Profile);
        }catch{toast.info('Account created. Add your picture from Edit profile.');}
      }else toast.info('Confirm your email and add your picture from Edit profile.');
    }
    return { error: error as Error | null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    return { error: error as Error | null };
  };

  const signOut = async () => {
    remember();
    if(user) void clearRecent(user.id);
    await Promise.allSettled([ios ? appleAlerts(user?.id,'disable') : alerts(user?.id,'disable'),user && disconnectDevice(user.id)]);
    if (user) {
      await supabase
        .from('profiles')
        .update({ is_online: false, last_seen: new Date().toISOString() })
        .eq('user_id', user.id);
    }
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ offlineOwner: !connected && !user ? lastOwner : undefined, user, session, profile, loading, signUp, signIn, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}
