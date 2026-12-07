import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { getApiKey } from './lib/api';
import { resetSocket } from './lib/live';
import Layout from './components/Layout';
import KeyGate from './components/KeyGate';
import ChatPage from './pages/ChatPage';
import OverviewPage from './pages/OverviewPage';
import MemoryPage from './pages/MemoryPage';
import RoutinesPage from './pages/RoutinesPage';
import ActivityPage from './pages/ActivityPage';
import AbilitiesPage from './pages/AbilitiesPage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  const [hasKey, setHasKey] = useState(() => Boolean(getApiKey()));
  const [rejected, setRejected] = useState(false);
  const qc = useQueryClient();

  useEffect(() => {
    const onChange = () => {
      resetSocket();
      setHasKey(Boolean(getApiKey()));
      setRejected(false);
      void qc.invalidateQueries();
    };
    const onUnauthorized = () => setRejected(true);
    window.addEventListener('jarvis:key-changed', onChange);
    window.addEventListener('jarvis:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('jarvis:key-changed', onChange);
      window.removeEventListener('jarvis:unauthorized', onUnauthorized);
    };
  }, [qc]);

  if (!hasKey || rejected) return <KeyGate rejected={rejected} />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<ChatPage />} />
        <Route path="overview" element={<OverviewPage />} />
        <Route path="memory" element={<MemoryPage />} />
        <Route path="routines" element={<RoutinesPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="abilities" element={<AbilitiesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
