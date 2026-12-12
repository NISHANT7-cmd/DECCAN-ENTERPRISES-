/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AdminPortal } from './pages/AdminPortal.tsx';
import { PublicWebsite } from './pages/PublicWebsite.tsx';

function normalizePath(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const cleaned = pathname.replace(/\/+$/, '');
  return cleaned || '/';
}

function consumeInitialGatePass(): string | null {
  const params = new URLSearchParams(window.location.search);
  const pass = params.get('pass') || params.get('access');
  if (pass) {
    params.delete('pass');
    params.delete('access');
    const cleanQuery = params.toString();
    const nextUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
    return pass;
  }
  return null;
}

export default function App() {
  const [currentPath, setCurrentPath] = useState<string>(() => normalizePath(window.location.pathname));
  const [initialGatePass] = useState<string | null>(() => consumeInitialGatePass());

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((path: string) => {
    const next = normalizePath(path);
    if (next !== normalizePath(window.location.pathname)) {
      window.history.pushState({}, '', next);
    }
    setCurrentPath(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (currentPath === '/deccan-crm' || currentPath.startsWith('/deccan-crm/')) {
    return <AdminPortal isDirectBypass={true} initialGatePass={initialGatePass} onNavigate={navigate} />;
  }

  if (currentPath === '/admin' || currentPath.startsWith('/admin/')) {
    return <AdminPortal isDirectBypass={false} initialGatePass={initialGatePass} onNavigate={navigate} />;
  }

  return <PublicWebsite currentPath={currentPath} onNavigate={navigate} />;
}
