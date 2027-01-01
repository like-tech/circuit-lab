import { createRoot } from 'react-dom/client';
import EditorApp from './EditorApp';
import { registerServiceWorker } from '../lib/registerServiceWorker';
import '../styles.css';
import './editor.css';
import '../ms14/ms14.css';
import './light.css';

createRoot(document.getElementById('editor-root')!).render(<EditorApp />);
registerServiceWorker();
