import { createRoot } from "react-dom/client";
import './lib/appInstall';
import App from "./App.tsx";
import "./index.css";
import { configureMobile } from './lib/mobile';

configureMobile();

createRoot(document.getElementById("root")!).render(<App />);
