import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  AlertTriangle, 
  CheckCircle, 
  XCircle,
  RefreshCw,
  Bell,
  BellOff
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../utils/api';

export default function Alerts() {
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    fetchAlerts();
  }, []);

  const fetchAlerts = async () => {
    setLoading(true);
    try {
      const data = await api.get('/api/executions/alerts/all');
      setAlerts(data);
    } catch (error) {
      console.error('获取告警失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAcknowledge = async (alertId) => {
    try {
      await api.put(`/api/executions/alerts/${alertId}/acknowledge`);
      toast.success('告警已确认');
      fetchAlerts();
    } catch (error) {
      toast.error('操作失败');
    }
  };

  const filteredAlerts = alerts.filter(alert => {
    if (filter === 'unacknowledged') return !alert.acknowledged;
    if (filter === 'acknowledged') return alert.acknowledged;
    return true;
  });

  const getSeverityIcon = (severity) => {
    switch (severity) {
      case 'error':
        return <XCircle size={18} className="text-red-500" />;
      case 'warning':
        return <AlertTriangle size={18} className="text-yellow-500" />;
      default:
        return <AlertTriangle size={18} className="text-gray-500" />;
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
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">异常告警</h1>
          <p className="text-gray-500 mt-1">查看和管理测试执行中的异常</p>
        </div>
        <div className="flex items-center gap-4">
          <select 
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="input w-48"
          >
            <option value="all">全部告警</option>
            <option value="unacknowledged">未确认</option>
            <option value="acknowledged">已确认</option>
          </select>
          <button 
            onClick={fetchAlerts}
            className="btn btn-secondary"
          >
            <RefreshCw size={18} />
            刷新
          </button>
        </div>
      </div>

      {/* 统计卡片 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="card bg-red-50 border-red-200">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-red-500 rounded-xl">
              <AlertTriangle size={24} className="text-white" />
            </div>
            <div>
              <p className="text-sm text-red-600">总告警数</p>
              <p className="text-2xl font-bold text-red-700">{alerts.length}</p>
            </div>
          </div>
        </div>
        
        <div className="card bg-yellow-50 border-yellow-200">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-yellow-500 rounded-xl">
              <Bell size={24} className="text-white" />
            </div>
            <div>
              <p className="text-sm text-yellow-600">未确认</p>
              <p className="text-2xl font-bold text-yellow-700">
                {alerts.filter(a => !a.acknowledged).length}
              </p>
            </div>
          </div>
        </div>
        
        <div className="card bg-green-50 border-green-200">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-green-500 rounded-xl">
              <BellOff size={24} className="text-white" />
            </div>
            <div>
              <p className="text-sm text-green-600">已确认</p>
              <p className="text-2xl font-bold text-green-700">
                {alerts.filter(a => a.acknowledged).length}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 告警列表 */}
      {filteredAlerts.length === 0 ? (
        <div className="card text-center py-16">
          <CheckCircle size={48} className="mx-auto text-green-300 mb-4" />
          <h3 className="text-lg font-medium text-gray-600">
            {filter === 'all' ? '暂无告警' : filter === 'unacknowledged' ? '没有未确认的告警' : '没有已确认的告警'}
          </h3>
          <p className="text-gray-400 mt-2">系统运行正常</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredAlerts.map((alert) => (
            <div 
              key={alert.id}
              className={`card border-l-4 ${
                alert.severity === 'error' ? 'border-red-500' : 'border-yellow-500'
              } ${alert.acknowledged ? 'opacity-60' : ''}`}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-3">
                  {getSeverityIcon(alert.severity)}
                  <div>
                    <p className="font-medium">{alert.message}</p>
                    <div className="flex items-center gap-4 mt-2 text-sm text-gray-500">
                      <span>脚本: {alert.script_name}</span>
                      <span>类型: {alert.type}</span>
                      <span>{new Date(alert.created_at).toLocaleString('zh-CN')}</span>
                    </div>
                    <Link 
                      to={`/executions/${alert.execution_id}`}
                      className="text-blue-600 text-sm hover:underline mt-2 inline-block"
                    >
                      查看执行详情 →
                    </Link>
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  {alert.acknowledged ? (
                    <span className="text-sm text-green-600 flex items-center gap-1">
                      <CheckCircle size={14} />
                      已确认
                    </span>
                  ) : (
                    <button
                      onClick={() => handleAcknowledge(alert.id)}
                      className="btn btn-secondary text-sm"
                    >
                      <CheckCircle size={14} />
                      确认
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
