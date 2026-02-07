import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  FolderKanban, 
  FileCode2, 
  Play, 
  CheckCircle2, 
  XCircle, 
  Clock,
  TrendingUp,
  AlertTriangle
} from 'lucide-react';
import { api } from '../utils/api';

export default function Dashboard() {
  const [stats, setStats] = useState({
    projects: 0,
    scripts: 0,
    executions: 0,
    successRate: 0
  });
  const [recentExecutions, setRecentExecutions] = useState([]);
  const [recentAlerts, setRecentAlerts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      const [statsData, recentExecs, alerts] = await Promise.all([
        api.get('/api/executions/stats/dashboard'),
        api.get('/api/executions/all/recent?limit=5'),
        api.get('/api/executions/alerts/all')
      ]);
      setStats(statsData);
      setRecentExecutions(recentExecs);
      setRecentAlerts(alerts.slice(0, 5));
    } catch (error) {
      console.error('获取数据失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const StatCard = ({ icon: Icon, label, value, color, link }) => (
    <Link to={link} className="card hover:shadow-md transition-shadow cursor-pointer">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-500">{label}</p>
          <p className="text-3xl font-bold mt-1">{value}</p>
        </div>
        <div className={`p-3 rounded-xl ${color}`}>
          <Icon size={24} className="text-white" />
        </div>
      </div>
    </Link>
  );

  const getStatusBadge = (status) => {
    switch (status) {
      case 'success':
        return <span className="status-success flex items-center gap-1"><CheckCircle2 size={12} />成功</span>;
      case 'failed':
        return <span className="status-failed flex items-center gap-1"><XCircle size={12} />失败</span>;
      case 'running':
        return <span className="status-running flex items-center gap-1"><Clock size={12} />运行中</span>;
      default:
        return <span className="status-pending flex items-center gap-1"><Clock size={12} />待执行</span>;
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center h-full">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-500">加载中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-800">仪表盘</h1>
        <p className="text-gray-500 mt-1">测试自动化平台概览</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard 
          icon={FolderKanban} 
          label="项目数量" 
          value={stats.projects} 
          color="bg-blue-500"
          link="/projects"
        />
        <StatCard 
          icon={FileCode2} 
          label="测试脚本" 
          value={stats.scripts} 
          color="bg-green-500"
          link="/projects"
        />
        <StatCard 
          icon={Play} 
          label="执行次数" 
          value={stats.executions} 
          color="bg-purple-500"
          link="/executions"
        />
        <StatCard 
          icon={TrendingUp} 
          label="成功率" 
          value={`${stats.successRate}%`} 
          color="bg-orange-500"
          link="/executions"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Executions */}
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">最近执行</h2>
            <Link to="/executions" className="text-blue-600 text-sm hover:underline">
              查看全部
            </Link>
          </div>
          {recentExecutions.length === 0 ? (
            <p className="text-gray-500 text-center py-8">暂无执行记录</p>
          ) : (
            <div className="space-y-3">
              {recentExecutions.map((execution) => (
                <Link 
                  key={execution.id} 
                  to={`/executions/${execution.id}`}
                  className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors"
                >
                  <div>
                    <p className="font-medium">{execution.script_name}</p>
                    <p className="text-sm text-gray-500">{execution.project_name}</p>
                  </div>
                  <div className="text-right">
                    {getStatusBadge(execution.status)}
                    <p className="text-xs text-gray-400 mt-1">
                      {new Date(execution.created_at).toLocaleString('zh-CN')}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Recent Alerts */}
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <AlertTriangle size={18} className="text-yellow-500" />
              最近告警
            </h2>
            <Link to="/alerts" className="text-blue-600 text-sm hover:underline">
              查看全部
            </Link>
          </div>
          {recentAlerts.length === 0 ? (
            <p className="text-gray-500 text-center py-8">暂无告警信息</p>
          ) : (
            <div className="space-y-3">
              {recentAlerts.map((alert) => (
                <div 
                  key={alert.id}
                  className={`p-3 rounded-lg ${
                    alert.severity === 'error' ? 'bg-red-50 border-l-4 border-red-500' : 'bg-yellow-50 border-l-4 border-yellow-500'
                  }`}
                >
                  <p className="font-medium text-sm">{alert.message}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {alert.script_name} · {new Date(alert.created_at).toLocaleString('zh-CN')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="mt-8 card">
        <h2 className="text-lg font-semibold mb-4">快速操作</h2>
        <div className="flex flex-wrap gap-4">
          <Link to="/projects" className="btn btn-primary">
            <FolderKanban size={18} />
            创建新项目
          </Link>
          <Link to="/recorder" className="btn btn-success">
            <Play size={18} />
            录制新脚本
          </Link>
          <Link to="/executions" className="btn btn-secondary">
            <Clock size={18} />
            查看执行历史
          </Link>
        </div>
      </div>
    </div>
  );
}
