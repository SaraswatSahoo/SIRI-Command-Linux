import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { 
  LayoutDashboard, Terminal, History, Smartphone, 
  Blocks, GitMerge, Activity, Settings, FileText, ChevronLeft, ChevronRight
} from 'lucide-react';
import clsx from 'clsx';
import { socketService } from '../../services/socket';

const navItems = [
  { path: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { path: '/command-center', icon: Terminal, label: 'Command Center' },
  { path: '/history', icon: History, label: 'History' },
  { path: '/devices', icon: Smartphone, label: 'Devices' },
  { path: '/plugins', icon: Blocks, label: 'Plugins' },
  { path: '/workflows', icon: GitMerge, label: 'Workflows' },
  { path: '/monitoring', icon: Activity, label: 'Monitoring' },
  { path: '/logs', icon: FileText, label: 'Logs' },
  { path: '/settings', icon: Settings, label: 'Settings' },
];

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const [isConnected, setIsConnected] = useState(false);

  React.useEffect(() => {
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);
    
    socketService.on('connect', onConnect);
    socketService.on('disconnect', onDisconnect);
    
    // Fallback if already connected
    setTimeout(() => {
      // Assuming socketService will emit connect if it connects quickly
    }, 100);
    
    return () => {
      socketService.off('connect', onConnect);
      socketService.off('disconnect', onDisconnect);
    };
  }, []);

  return (
    <aside className={clsx(
      "glass-card border-r rounded-r-2xl z-20 transition-all duration-300 flex flex-col",
      collapsed ? "w-20" : "w-64"
    )}>
      <div className="h-16 flex items-center justify-between px-4 border-b border-gray-100">
        {!collapsed && (
          <span className="text-xl font-bold text-gradient whitespace-nowrap">
            SIRI Command
          </span>
        )}
        {collapsed && (
          <span className="text-xl font-bold text-gradient mx-auto">S</span>
        )}
        <button 
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>
      
      <div className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) => clsx(
              "flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group",
              isActive 
                ? "bg-blue-50 text-blue-600 shadow-sm font-medium" 
                : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
            )}
            title={collapsed ? item.label : undefined}
          >
            <item.icon size={20} className={clsx(
              "flex-shrink-0 transition-colors",
              collapsed && "mx-auto"
            )} />
            {!collapsed && <span>{item.label}</span>}
          </NavLink>
        ))}
      </div>
      
      <div className="p-4 border-t border-gray-100">
        <div className={clsx("flex items-center gap-3", collapsed && "justify-center")}>
          <div className={clsx("w-2.5 h-2.5 rounded-full", isConnected ? "bg-emerald-500 animate-pulse-slow" : "bg-red-500")}></div>
          {!collapsed && <span className="text-sm font-medium text-gray-600">{isConnected ? 'System Online' : 'System Offline'}</span>}
        </div>
      </div>
    </aside>
  );
}
