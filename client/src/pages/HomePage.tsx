import { useEffect } from 'react';
import { MonadLanding } from '../landing/MonadLanding.js';

export function HomePage() {
  useEffect(() => {
    document.title = 'Raasto — everything finds its way';
    return () => {
      document.title = 'Raasto';
    };
  }, []);

  return <MonadLanding />;
}
