import '@fontsource/big-shoulders-display/latin-800'; import '@fontsource/big-shoulders-display/latin-900';
import '@fontsource/barlow-condensed/latin-500.css'; import '@fontsource/barlow-condensed/latin-600.css'; import '@fontsource/barlow-condensed/latin-700.css';
import './ui/style.css';
import { App } from './app';
const fail = (e: any) => { console.error('BOOT', e?.stack ?? e); (window as any).fail = String(e); const p = document.querySelector('#boot p'); if (p) p.textContent = 'This browser could not start the 3D graphics. Update it, or turn on hardware acceleration in its settings, then reload.'; };
if (import.meta.env.DEV && new URLSearchParams(location.search).has('hold')) { document.getElementById('boot')?.remove(); import('./dev').then(m => m.dev()).catch(fail); }
else { const app = new App(); if (import.meta.env.DEV || /[#&]test$/.test(location.hash)) (window as any).app = app; app.boot().then(() => { (window as any).ready = true; }).catch(fail); }
