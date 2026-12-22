import './polyfills';
import '@fontsource/limelight/latin-400.css';
import '@fontsource/special-elite/latin-400.css';
import '@fontsource/alegreya-sans/latin-400.css';
import '@fontsource/alegreya-sans/latin-700.css';
import './ui/base.css';
import './ui/panels.css';
import './ui/phone.css';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
