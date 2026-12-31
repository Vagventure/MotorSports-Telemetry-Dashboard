import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthContext';
import { SportTransitionProvider } from './transitions/SportTransition';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        {/* The sport-switch animation lives here, above every page, so it survives the page change underneath it */}
        <SportTransitionProvider>
          <App />
        </SportTransitionProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
