import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useNavigate, useParams } from "react-router-dom";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ThemeProvider } from "@/hooks/useTheme";
import { GlobalAudioProvider } from "@/hooks/useGlobalAudio";
import { PresenceProvider } from '@/hooks/usePresence';
import Index from "./pages/Index";
import SharedProfile from "./pages/SharedProfile";
import Auth from "./pages/Auth";
import Install from "./pages/Install";
import Invite from "./pages/Invite";
import HelpSupport from "./pages/HelpSupport";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import NotFound from "./pages/NotFound";
import { useState, lazy, Suspense } from "react";
import { AndroidEvents } from './components/chat/AndroidEvents';
import { IncomingCallListener } from "@/components/chat/IncomingCallListener";

const queryClient = new QueryClient();
const CallPreview = import.meta.env.DEV ? lazy(() => import('./pages/CallPreview')) : null;



const Downloads=lazy(()=>import('./components/chat/DownloadedFilesDialog').then(m=>({default:m.DownloadedFilesDialog})));
function LocalAccess({children}:{children:React.ReactNode}){
  const {offlineOwner}=useAuth();
  const [show,setShow]=useState(false);
  if(!offlineOwner)return children;
  return <main className="grid min-h-dvh place-items-center bg-background text-foreground">
    <div className="space-y-4 text-center p-6">
      <h1 className="text-xl font-semibold">StudyGram offline</h1>
      <p className="text-sm text-muted-foreground">Reconnect for chats. Files saved on this device are available here.</p>
      <button className="rounded-xl bg-primary px-5 py-3 text-primary-foreground" onClick={()=>setShow(true)}>Open downloads</button>
    </div>
    {show&&<Suspense fallback={null}><Downloads key={offlineOwner} onClose={()=>setShow(false)}/></Suspense>}
  </main>;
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
              <LocalAccess>
              <AndroidEvents />
              <IncomingCallListener />
              <Routes>
                {CallPreview && <Route path="/__call-preview" element={<Suspense fallback={null}><CallPreview /></Suspense>} />}
                <Route path="/" element={<Index />} />
                <Route path="/profile" element={<SharedProfile />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/invite/:code" element={<Invite />} />
                <Route path="/install" element={<Install />} />
                <Route path="/help" element={<HelpSupport />} />
                <Route path="/delete-account" element={<PrivacyPolicy deletion />} />
                <Route path="/privacy" element={<PrivacyPolicy />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
              </LocalAccess>
            </BrowserRouter>
          </TooltipProvider>
        </GlobalAudioProvider></PresenceProvider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
