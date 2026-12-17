import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import App from './App.jsx';

const KEY = 'astra.landingSeen';

function seen() {
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** The landing plays once per browser session; afterwards "/" goes straight into the app. */
export default function Landing() {
  const [skip] = useState(seen);
  useEffect(() => {
    try { sessionStorage.setItem(KEY, '1'); } catch { /* storage unavailable: always show */ }
  }, []);
  return skip ? <Navigate to="/home" replace /> : <App />;
}
