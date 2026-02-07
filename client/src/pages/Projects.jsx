import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  Plus, 
  Trash2, 
  Edit, 
  ExternalLink,
  FileCode2,
  Play,
  X
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../utils/api';

export default function Projects() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    base_url: ''
  });

  useEffect(() => {
    fetchProjects();
  }, []);

  const fetchProjects = async () => {
    try {
      const data = await api.get('/api/projects');
      setProjects(data);
    } catch (error) {
      toast.error('获取项目列表失败');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    try {
      editingProject
        ? await api.put(`/api/projects/${editingProject.id}`, formData)
        : await api.post('/api/projects', formData);
      
      toast.success(editingProject ? '项目已更新' : '项目已创建');
      setShowModal(false);
      setEditingProject(null);
      setFormData({ name: '', description: '', base_url: '' });
      fetchProjects();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('确定要删除这个项目吗？相关的脚本和执行记录也将被删除。')) {
      return;
    }
    
    try {
      await api.delete(`/api/projects/${id}`);
      toast.success('项目已删除');
      fetchProjects();
    } catch (error) {
      toast.error('删除失败');
    }
  };

  const openEditModal = (project) => {
    setEditingProject(project);
    setFormData({
      name: project.name,
      description: project.description || '',
      base_url: project.base_url
    });
    setShowModal(true);
  };

  const openCreateModal = () => {
    setEditingProject(null);
    setFormData({ name: '', description: '', base_url: '' });
    setShowModal(true);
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
          <h1 className="text-2xl font-bold text-gray-800">项目管理</h1>
          <p className="text-gray-500 mt-1">管理您的测试项目</p>
        </div>
        <button onClick={openCreateModal} className="btn btn-primary">
          <Plus size={18} />
          创建项目
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="card text-center py-16">
          <FileCode2 size={48} className="mx-auto text-gray-300 mb-4" />
          <h3 className="text-lg font-medium text-gray-600">暂无项目</h3>
          <p className="text-gray-400 mt-2">点击上方按钮创建您的第一个测试项目</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {projects.map((project) => (
            <div key={project.id} className="card hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="font-semibold text-lg">{project.name}</h3>
                  <p className="text-sm text-gray-500 mt-1 line-clamp-2">
                    {project.description || '暂无描述'}
                  </p>
                </div>
              </div>
              
              <div className="flex items-center gap-2 text-sm text-gray-500 mb-4">
                <ExternalLink size={14} />
                <span className="truncate">{project.base_url}</span>
              </div>
              
              <div className="flex items-center gap-4 text-sm text-gray-600 mb-4">
                <span className="flex items-center gap-1">
                  <FileCode2 size={14} />
                  {project.script_count || 0} 个脚本
                </span>
                <span className="flex items-center gap-1">
                  <Play size={14} />
                  {project.execution_count || 0} 次执行
                </span>
              </div>
              
              <div className="flex items-center gap-2 pt-4 border-t border-gray-100">
                <Link 
                  to={`/projects/${project.id}`}
                  className="btn btn-primary flex-1 justify-center text-sm"
                >
                  查看详情
                </Link>
                <button 
                  onClick={() => openEditModal(project)}
                  className="btn btn-secondary p-2"
                >
                  <Edit size={16} />
                </button>
                <button 
                  onClick={() => handleDelete(project.id)}
                  className="btn btn-danger p-2"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md mx-4">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold">
                {editingProject ? '编辑项目' : '创建项目'}
              </h2>
              <button 
                onClick={() => setShowModal(false)}
                className="p-2 hover:bg-gray-100 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>
            
            <form onSubmit={handleSubmit}>
              <div className="space-y-4">
                <div>
                  <label className="label">项目名称 *</label>
                  <input
                    type="text"
                    className="input"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="例如：电商网站测试"
                    required
                  />
                </div>
                
                <div>
                  <label className="label">目标URL *</label>
                  <input
                    type="url"
                    className="input"
                    value={formData.base_url}
                    onChange={(e) => setFormData({ ...formData, base_url: e.target.value })}
                    placeholder="https://example.com"
                    required
                  />
                </div>
                
                <div>
                  <label className="label">项目描述</label>
                  <textarea
                    className="input min-h-[100px]"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="描述这个测试项目的目标..."
                  />
                </div>
              </div>
              
              <div className="flex gap-3 mt-6">
                <button type="submit" className="btn btn-primary flex-1 justify-center">
                  {editingProject ? '保存修改' : '创建项目'}
                </button>
                <button 
                  type="button" 
                  onClick={() => setShowModal(false)}
                  className="btn btn-secondary"
                >
                  取消
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
