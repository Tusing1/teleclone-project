import { Component,type ReactNode } from 'react';
import { monitor,reportIssue } from './lib/diagnostics';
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
monitor();
configureMobile();

class RenderGuard extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){reportIssue('render');}
  render(){return this.state.failed?<LaunchScreen failed/>:this.props.children;}
}

const root = createRoot(document.getElementById('root')!);
const failed = () => {reportIssue('startup');root.render(<LaunchScreen failed/>);};
const route = recoveryRoute(location.pathname, location.hash, location.search);
if (route) {
  if (route.mode === 'reset') history.replaceState(null, '', '/reset-password');
  void import('./pages/Recovery').then(({ default: Recovery }) => root.render(<RenderGuard><Recovery route={route}/></RenderGuard>)).catch(failed);
} else {
  void import('./App').then(({ default: App }) => root.render(<RenderGuard><App/></RenderGuard>)).catch(failed);
}
