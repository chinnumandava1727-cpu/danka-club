import { createRoot } from 'react-dom/client';
import '@fontsource-variable/outfit';
import { App } from './App';
import './styles.css';
import './extra.css';
import './casino.css';
import './games.css';
import './looks.css';
import './stage.css';

createRoot(document.getElementById('root')!).render(<App />);
