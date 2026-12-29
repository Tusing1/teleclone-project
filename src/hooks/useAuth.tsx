import {createContext,useContext} from 'react';
import type {User,Session} from '@supabase/supabase-js';
import type {Profile} from '@/types/chat';
import type {StudyDetails} from '@/lib/studyDetails';

interface AuthContextType {
  offlineOwner?:string;
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signUp: (email: string, password: string, username: string, fullName?: string, studyDetails?: StudyDetails, avatar?:File) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: (saved?: Profile) => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
