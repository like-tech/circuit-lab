import { createRoot } from 'react-dom/client';
import HomeApp from './HomeApp';
import { registerServiceWorker } from '../lib/registerServiceWorker';
import './home.css';

createRoot(document.getElementById('home-root')!).render(<HomeApp />);
registerServiceWorker();
