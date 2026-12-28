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
import { useState, lazy, Suspense } from "react";
const SharedProfile = lazy(() => import("./pages/SharedProfile"));
import Auth from "./pages/Auth";
const Install = lazy(() => import("./pages/Install"));
const Invite = lazy(() => import("./pages/Invite"));
const HelpSupport = lazy(() => import("./pages/HelpSupport"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
import NotFound from "./pages/NotFound";
import { AndroidPlayer } from './components/chat/AndroidPlayer';
import { android } from './lib/android';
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
              {android && <AndroidPlayer/>}
              <LocalAccess>
              <AndroidEvents />
              <IncomingCallListener />
              <Suspense fallback={<div className="min-h-dvh bg-background grid place-items-center" role="status">Opening…</div>}>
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
