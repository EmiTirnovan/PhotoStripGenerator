// Zero-dependency SPA router compatible with GitHub Pages base path (/PhotoStripGenerator/)
// Supports both clean paths (/PhotoStripGenerator/admin) and hash fallback (#/admin).

const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

export function getAppRoute() {
  const hash = window.location.hash || '';
  if (hash.startsWith('#/admin')) {
    return '/admin';
  }

  let pathname = window.location.pathname || '/';
  if (BASE_PATH && pathname.startsWith(BASE_PATH)) {
    pathname = pathname.slice(BASE_PATH.length) || '/';
  }
  pathname = pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/admin') {
    return '/admin';
  }
  return '/';
}

export function navigateTo(route) {
  const normalized = route === '/admin' ? '/admin' : '/';
  const targetUrl = `${BASE_PATH}${normalized === '/' ? '/' : normalized}`;
  if (window.location.pathname !== targetUrl) {
    window.history.pushState({}, '', targetUrl);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}
