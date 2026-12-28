import { clearRecent, startRecent } from '@/lib/recentChats';
import { toast } from 'sonner';
import { android, alerts } from '@/lib/android';
import { disconnectDevice } from '@/lib/encryptionSession';
import { publicOrigin } from '@/lib/mobile';
import { useState, useEffect, useRef, createContext, useContext, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Profile } from '@/types/chat';
import type { StudyDetails } from '@/lib/studyDetails';

interface AuthContextType {
  offlineOwner?:string;
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signUp: (email: string, password: string, username: string, fullName?: string, studyDetails?: StudyDetails, avatar?:File) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  // Offline access is local only. Never treat a saved ID as a live Supabase login.
  const [connected,setConnected]=useState(navigator.onLine);
  const marker='studygram:last-signed-in';
  const [lastOwner,setLastOwner]=useState<string|undefined>(()=>{
    if(!android)return;
    try{return localStorage.getItem(marker)||undefined;}catch{return;}
  });
  const remember=(id?:string)=>{
    if(!android)return;
    setLastOwner(id);
    try{if(id)localStorage.setItem(marker,id);else localStorage.removeItem(marker);}catch{}
  };
  useEffect(()=>{
    const check=()=>setConnected(navigator.onLine);
    window.addEventListener('online',check);window.addEventListener('offline',check);
    return ()=>{window.removeEventListener('online',check);window.removeEventListener('offline',check);};
  },[]);
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const activeUser = useRef<string>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let loadedId: string | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        const next=session?.user?.id;
        if (activeUser.current && activeUser.current!==next) {
          void clearRecent(activeUser.current);
          queryClient.clear();
        }
        if(next) startRecent(next);
        if(event==='SIGNED_OUT')remember();
        else if(session?.user)remember(session.user.id);
        activeUser.current = session?.user?.id;
        setSession(session);
        setUser(session?.user ?? null);
        
        setLoading(false);
        if (session?.user && loadedId === session.user.id && event !== "USER_UPDATED") return;
        loadedId = session?.user?.id;
        setProfile(null);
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
  }, []);

  const fetchProfile = async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (!error && data && userId === activeUser.current) {
      setProfile(data as Profile);
      // Last seen is historical; live presence is never inferred from a login flag.
      await supabase
        .from('profiles')
        .update({ last_seen: new Date().toISOString() })
        .eq('user_id', userId);
    }
  };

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
          const suffix=({'image/jpeg':'jpg','image/webp':'webp','image/png':'png','image/gif':'gif'} as Record<string,string>)[avatar.type];
          if(!suffix)throw new Error('Unsupported picture');
          const path=`${data.user.id}/avatars/${crypto.randomUUID()}.${suffix}`;
          const bucket=supabase.storage.from('chat-media');
          const result=await bucket.upload(path,avatar);
          if(result.error)throw result.error;
          const updated=await supabase.from('profiles').update({avatar_url:bucket.getPublicUrl(path).data.publicUrl}).eq('user_id',data.user.id);
          if(updated.error)throw updated.error;
          await fetchProfile(data.user.id);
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
    await Promise.allSettled([alerts(user?.id,'disable'),user && disconnectDevice(user.id)]);
    if (user) {
      await supabase
        .from('profiles')
        .update({ is_online: false, last_seen: new Date().toISOString() })
        .eq('user_id', user.id);
    }
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ offlineOwner: !connected && !user ? lastOwner : undefined, user, session, profile, loading, signUp, signIn, signOut, refreshProfile: async () => { if (user) await fetchProfile(user.id); } }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
