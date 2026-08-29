import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes, useNavigate, useParams } from 'react-router';
import { normalizeRaastoName, validateRaastoName } from '@raasto/shared';
import { StoreProvider } from './state/StoreProvider.js';
import { DirectProvider } from './state/DirectProvider.js';
import { ToastProvider } from './components/Toaster.js';
import { MainPage } from './pages/MainPage.js';

// the landing carries three.js + gsap — keep it out of the raasto bundle
const HomePage = lazy(() =>
  import('./pages/HomePage.js').then((m) => ({ default: m.HomePage })),
);

function Landing() {
  return (
    <Suspense
      fallback={
        <div className="page-center" style={{ minHeight: '100dvh', background: '#f6f3f1' }}>
          <div className="spinner" aria-label="Loading" />
        </div>
      }
    >
      <HomePage />
    </Suspense>
  );
}

function RaastoRoute() {
  const params = useParams<{ name: string }>();
  const navigate = useNavigate();
  const raw = params.name ?? '';
  const validation = validateRaastoName(raw);

  useEffect(() => {
    if (!validation.ok) {
      navigate('/', { replace: true, state: { invalidName: raw } });
      return;
    }
    const normalized = normalizeRaastoName(raw);
    if (normalized !== raw) {
      navigate(`/${normalized}`, { replace: true });
    }
  }, [raw, validation.ok, navigate]);

  if (!validation.ok || normalizeRaastoName(raw) !== raw) return null;

  return (
    <StoreProvider name={validation.name}>
      <DirectProvider>
        <MainPage />
      </DirectProvider>
    </StoreProvider>
  );
}

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/:name" element={<RaastoRoute />} />
          <Route path="*" element={<Landing />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
