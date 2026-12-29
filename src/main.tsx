import { createRoot } from "react-dom/client";
import './lib/appInstall';
import { recoveryRoute } from './lib/recovery';
import "./index.css";
import { configureMobile } from './lib/mobile';

import { LaunchScreen } from './components/LaunchScreen';

try {
  const theme=localStorage.getItem('studygram-theme');
  if(theme==='light'||theme==='dark') document.documentElement.classList.add(theme);
} catch { /* Follow the device appearance. */ }
configureMobile();

const root = createRoot(document.getElementById('root')!);
const failed = () => root.render(<LaunchScreen failed/>);
const route = recoveryRoute(location.pathname, location.hash, location.search);
if (route) {
  if (route.mode === 'reset') history.replaceState(null, '', '/reset-password');
  void import('./pages/Recovery').then(({ default: Recovery }) => root.render(<Recovery route={route}/>)).catch(failed);
} else {
  void import('./App').then(({ default: App }) => root.render(<App/>)).catch(failed);
}
