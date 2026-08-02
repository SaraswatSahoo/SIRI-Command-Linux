import React from 'react';
import { useLocation } from 'react-router-dom';
import { Bell, Search, User } from 'lucide-react';

export default function Header() {
  const location = useLocation();
  const title = location.pathname.split('/')[1]?.replace('-', ' ') || 'Dashboard';
  
  return (
    <header className="h-16 glass-card border-b rounded-b-xl z-10 px-6 flex items-center justify-between sticky top-0">
      <h1 className="text-xl font-semibold text-gray-800 capitalize">
        {title}
      </h1>
      
      <div className="flex items-center gap-6">
        <div className="relative hidden md:block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input 
            type="text" 
            placeholder="Search commands..." 
            className="pl-10 pr-4 py-2 bg-gray-50/50 border border-gray-200 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all w-64"
          />
        </div>
        
        <button className="relative p-2 text-gray-500 hover:bg-gray-100 rounded-full transition-colors">
          <Bell size={20} />
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full border border-white"></span>
        </button>
        
        <div className="flex items-center gap-2 pl-4 border-l border-gray-200">
          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-500 to-purple-500 flex items-center justify-center text-white font-medium shadow-sm">
            <User size={16} />
          </div>
        </div>
      </div>
    </header>
  );
}
