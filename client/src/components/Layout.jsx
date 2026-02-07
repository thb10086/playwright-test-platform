import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, 
  FolderKanban, 
  Play, 
  AlertTriangle, 
  Video,
  Menu,
  X,
  LogOut,
  User,
  ListChecks
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';

const socket = io(window.location.origin.includes('localhost:3001') ? 'http://localhost:3001' : window.location.origin, {
  transports: ['websocket', 'polling']
});

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [alerts, setAlerts] = useState([]);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
    toast.success('已退出登录');
  };

  useEffect(() => {
    socket.on('alert', (alert) => {
      toast.error(alert.message, {
        duration: 5000,
        icon: '⚠️',
      });
      setAlerts(prev => [alert, ...prev]);
    });

    socket.on('execution:complete', (data) => {
      if (data.status === 'success') {
        toast.success('测试执行成功！');
      } else {
        toast.error(`测试执行失败: ${data.error}`);
      }
    });

    return () => {
      socket.off('alert');
      socket.off('execution:complete');
    };
  }, []);

  const navItems = [
    { path: '/', icon: LayoutDashboard, label: '仪表盘' },
    { path: '/projects', icon: FolderKanban, label: '项目管理' },
    { path: '/executions', icon: Play, label: '执行记录' },
    { path: '/alerts', icon: AlertTriangle, label: '异常告警' },
    { path: '/recorder', icon: Video, label: '录制脚本' },
    { path: '/suites', icon: ListChecks, label: '测试套件' },
  ];

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Sidebar */}
      <aside className={`${sidebarOpen ? 'w-64' : 'w-20'} bg-white border-r border-gray-200 transition-all duration-300 flex flex-col`}>
        <div className="p-4 border-b border-gray-200 flex items-center justify-between">
          {sidebarOpen && (
            <h1 className="text-xl font-bold text-gray-800">
              <span className="text-blue-600">Playwright</span> 测试平台
            </h1>
          )}
          <button 
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-lg hover:bg-gray-100"
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        
        <nav className="flex-1 p-4 space-y-2">
          {navItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'active' : ''}`
              }
            >
              <item.icon size={20} />
              {sidebarOpen && <span>{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-gray-200">
          {sidebarOpen ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm text-gray-700">
                <User size={16} />
                <span className="truncate">{user?.display_name || user?.username}</span>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 w-full px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
              >
                <LogOut size={16} />
                退出登录
              </button>
              <div className="text-xs text-gray-400 pt-2 border-t">
                <p>版本: 1.0.0</p>
              </div>
            </div>
          ) : (
            <button
              onClick={handleLogout}
              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
              title="退出登录"
            >
              <LogOut size={20} />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto">
        <Outlet context={{ socket }} />
      </main>
    </div>
  );
}

export { socket };
