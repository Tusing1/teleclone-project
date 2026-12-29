import { createRoot } from "react-dom/client";
import './lib/appInstall';
import { recoveryRoute } from './lib/recovery';
import "./index.css";
import { configureMobile } from './lib/mobile';

configureMobile();

const root = createRoot(document.getElementById('root')!);
const route = recoveryRoute(location.pathname, location.hash);
if (route) {
  if (route.mode === 'reset') history.replaceState(null, '', '/reset-password');
  void import('./pages/Recovery').then(({ default: Recovery }) => root.render(<Recovery route={route}/>));
} else {
  void import('./App').then(({ default: App }) => root.render(<App/>));
}
