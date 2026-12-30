import { LaunchScreen } from '@/components/LaunchScreen';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useNavigate, useParams } from "react-router-dom";
import { AuthProvider } from "@/hooks/AuthProvider";
import { useAuth } from "@/hooks/useAuth";
import { ThemeProvider } from "@/hooks/useTheme";
import { GlobalAudioProvider } from "@/hooks/useGlobalAudio";
import { PresenceProvider } from '@/hooks/usePresence';
import { OutboxRunner } from '@/components/chat/Planner';
import { OfflineReader } from "./components/chat/OfflineReader";
import Index from "./pages/Index";
import { useState, lazy, Suspense } from "react";
import { InvitationEvents } from './components/chat/InvitationEvents';
const StudyQuiz=lazy(()=>import('./pages/StudyQuiz'));
const SharedProfile = lazy(() => import("./pages/SharedProfile"));
import Auth from "./pages/Auth";
const Install = lazy(() => import("./pages/Install"));
const Invite = lazy(() => import("./pages/Invite"));
const HelpSupport = lazy(() => import("./pages/HelpSupport"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
import NotFound from "./pages/NotFound";
import { AndroidPlayer } from './components/chat/AndroidPlayer';
import { nativeDevice } from './lib/android';
import { AndroidEvents } from './components/chat/AndroidEvents';
import { IncomingCallListener } from "@/components/chat/IncomingCallListener";

const queryClient = new QueryClient();
const CallPreview = import.meta.env.DEV ? lazy(() => import('./pages/CallPreview')) : null;



const Downloads=lazy(()=>import('./components/chat/DownloadedFilesDialog').then(m=>({default:m.DownloadedFilesDialog})));
function AccountInbox() {
  const {user}=useAuth();
  return <Index key={user?.id || 'guest'} />;
}
function LocalAccess({children}:{children:React.ReactNode}){
  const {offlineOwner}=useAuth();
  const [show,setShow]=useState(false);
  if(!offlineOwner)return children;
  return <>
    <OfflineReader key={offlineOwner} owner={offlineOwner} openFiles={()=>setShow(true)}/>
    {show&&<Suspense fallback={null}><Downloads key={offlineOwner} onClose={()=>setShow(false)}/></Suspense>}
  </>;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <AuthProvider>
        <PresenceProvider><GlobalAudioProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              {nativeDevice && <AndroidPlayer/>}
              <LocalAccess>
              <OutboxRunner />
              <AndroidEvents />
              {nativeDevice&&<InvitationEvents/>}
              <IncomingCallListener />
              <Suspense fallback={<LaunchScreen/>}>
              <Routes>
                {CallPreview && <Route path="/__call-preview" element={<Suspense fallback={null}><CallPreview /></Suspense>} />}
                <Route path="/" element={<AccountInbox />} />
                <Route path="/q" element={<StudyQuiz/>} />
                <Route path="/p" element={<SharedProfile />} />
                <Route path="/i" element={<Invite />} />
                <Route path="/quiz" element={<StudyQuiz/>} />
                <Route path="/profile" element={<SharedProfile />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/invite/:code" element={<Invite />} />
                <Route path="/install" element={<Install />} />
                <Route path="/help" element={<HelpSupport />} />
                <Route path="/delete-account" element={<PrivacyPolicy deletion />} />
                <Route path="/privacy" element={<PrivacyPolicy />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
              </Suspense>
              </LocalAccess>
            </BrowserRouter>
          </TooltipProvider>
        </GlobalAudioProvider></PresenceProvider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
