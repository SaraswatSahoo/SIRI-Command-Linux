import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/layout/Layout';
import DashboardPage from './pages/DashboardPage';
import CommandCenterPage from './pages/CommandCenterPage';
import HistoryPage from './pages/HistoryPage';
import DevicesPage from './pages/DevicesPage';
import PluginsPage from './pages/PluginsPage';
import WorkflowsPage from './pages/WorkflowsPage';
import MonitoringPage from './pages/MonitoringPage';
import SettingsPage from './pages/SettingsPage';
import LogViewerPage from './pages/LogViewerPage';

function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="command-center" element={<CommandCenterPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="devices" element={<DevicesPage />} />
        <Route path="plugins" element={<PluginsPage />} />
        <Route path="workflows" element={<WorkflowsPage />} />
        <Route path="monitoring" element={<MonitoringPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="logs" element={<LogViewerPage />} />
      </Route>
    </Routes>
  );
}

export default App;
