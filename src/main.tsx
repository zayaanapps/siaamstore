import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {unregisterAndroidServiceWorkers} from './utils/platform';

void unregisterAndroidServiceWorkers();

createRoot(document.getElementById('root')!).render(<App />);
