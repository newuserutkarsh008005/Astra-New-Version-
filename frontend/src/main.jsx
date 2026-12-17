import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/cormorant-garamond';
import '@fontsource-variable/manrope';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/inter';
import '@fontsource-variable/geist-mono';
import './styles/tokens.css';
import './styles/base.css';
import Router from './app/Router.jsx';
import { createQueryClient } from './lib/api/queryClient.js';
import { AuthProvider } from './auth/AuthProvider.jsx';
import { ToastProvider } from './ui/Toast.jsx';
import AppPrompts from './components/AppPrompts.jsx';

const queryClient = createQueryClient();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ToastProvider>
            <Router />
            <AppPrompts />
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </StrictMode>,
);
