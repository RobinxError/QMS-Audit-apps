import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initEmailJs } from './services/emailService.ts';
import './index.css';

initEmailJs();

createRoot(document.getElementById('root')!).render(<App />);
