const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');

// 辅助：检查项目权限（拥有者或成员）
function checkProjectAccess(projectId, userId) {
  const project = db.prepare('SELECT id, user_id FROM projects WHERE id = ?').get(projectId);
  if (!project) return null;
  if (project.user_id === userId || project.user_id === null) return project;
  const member = db.prepare('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (member) return project;
  return null;
}

// 获取项目的所有环境
router.get('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId } = req.params;
    if (!checkProjectAccess(projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const envs = db.prepare(
      'SELECT * FROM environments WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC'
    ).all(projectId);

    // 解析 variables JSON
    envs.forEach(env => {
      try { env.variables = JSON.parse(env.variables || '{}'); } catch (_) { env.variables = {}; }
    });

    res.json(envs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 创建环境
router.post('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId } = req.params;
    if (!checkProjectAccess(projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const { name, base_url, variables, color, is_default } = req.body;
    if (!name || !base_url) {
      return res.status(400).json({ error: '环境名称和地址是必填的' });
    }

    const id = uuidv4();

    // 如果设为默认，先取消其他默认
    if (is_default) {
      db.prepare('UPDATE environments SET is_default = 0 WHERE project_id = ?').run(projectId);
    }

    const count = db.prepare('SELECT COUNT(*) as cnt FROM environments WHERE project_id = ?').get(projectId);
    const sortOrder = (count?.cnt || 0);

    db.prepare(`
      INSERT INTO environments (id, project_id, name, base_url, is_default, variables, color, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, projectId, name, base_url, is_default ? 1 : 0, JSON.stringify(variables || {}), color || '#3b82f6', sortOrder);

    const env = db.prepare('SELECT * FROM environments WHERE id = ?').get(id);
    try { env.variables = JSON.parse(env.variables || '{}'); } catch (_) { env.variables = {}; }
    res.status(201).json(env);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新环境
router.put('/:projectId/:envId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId, envId } = req.params;
    if (!checkProjectAccess(projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const { name, base_url, variables, color, is_default } = req.body;

    if (is_default) {
      db.prepare('UPDATE environments SET is_default = 0 WHERE project_id = ?').run(projectId);
    }

    db.prepare(`
      UPDATE environments 
      SET name = ?, base_url = ?, variables = ?, color = ?, is_default = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND project_id = ?
    `).run(name, base_url, JSON.stringify(variables || {}), color || '#3b82f6', is_default ? 1 : 0, envId, projectId);

    const env = db.prepare('SELECT * FROM environments WHERE id = ?').get(envId);
    if (env) {
      try { env.variables = JSON.parse(env.variables || '{}'); } catch (_) { env.variables = {}; }
    }
    res.json(env);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 删除环境
router.delete('/:projectId/:envId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId, envId } = req.params;
    if (!checkProjectAccess(projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    db.prepare('DELETE FROM environments WHERE id = ? AND project_id = ?').run(envId, projectId);
    res.json({ message: '环境已删除' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
