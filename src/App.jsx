import { lazy, Suspense, useEffect, useState } from 'react';
import GuestBooth from './components/GuestBooth';
import { getAppRoute } from './utils/router';

// Lazy-load AdminPanel (includes jsPDF + JSZip) so mobile guests get a lightweight bundle
const AdminPanel = lazy(() => import('./components/AdminPanel'));

export default function App() {
  const [route, setRoute] = useState(() => getAppRoute());

  useEffect(() => {
    const syncRoute = () => setRoute(getAppRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  if (route === '/admin') {
    return (
      <Suspense fallback={<div className="empty-gallery">Loading Admin Panel...</div>}>
        <AdminPanel />
      </Suspense>
    );
  }
  return <GuestBooth />;
}
