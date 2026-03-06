const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');

// 获取当前用户的所有项目（含自己创建的 + 被邀请的）
router.get('/', (req, res) => {
  try {
    const userId = req.user.userId;
    const projects = db.prepare(`
      SELECT p.*, 
        (SELECT COUNT(*) FROM scripts WHERE project_id = p.id) as script_count,
        (SELECT COUNT(*) FROM executions e 
          JOIN scripts s ON e.script_id = s.id 
          WHERE s.project_id = p.id) as execution_count
      FROM projects p
      WHERE (p.user_id = ? OR p.user_id IS NULL
             OR p.id IN (SELECT project_id FROM project_members WHERE user_id = ?))
      ORDER BY p.updated_at DESC
    `).all(userId, userId);
    res.json(projects);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取单个项目（仅限当前用户的项目）
router.get('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    const project = db.prepare('SELECT * FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(req.params.id, userId);
    if (!project) {
      return res.status(404).json({ error: '项目不存在' });
    }
    res.json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 创建项目（关联当前用户）
router.post('/', (req, res) => {
  try {
    const userId = req.user.userId;
    const { name, description, base_url } = req.body;
    if (!name || !base_url) {
      return res.status(400).json({ error: '项目名称和URL地址是必填的' });
    }
    
    const id = uuidv4();
    const stmt = db.prepare(`
      INSERT INTO projects (id, name, description, base_url, user_id)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(id, name, description || '', base_url, userId);
    
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    res.status(201).json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新项目（仅限当前用户的项目）
router.put('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    // 先校验项目存在且归属当前用户
    const existing = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(req.params.id, userId);
    if (!existing) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }
    
    const { name, description, base_url } = req.body;
    db.prepare(`
      UPDATE projects 
      SET name = ?, description = ?, base_url = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(name, description, base_url, req.params.id);
    
    // 更新时顺便认领无主项目
    db.prepare('UPDATE projects SET user_id = ? WHERE id = ? AND user_id IS NULL').run(userId, req.params.id);
    
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    res.json(project);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 删除项目（仅限当前用户的项目）
router.delete('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    // 先校验项目存在且归属当前用户
    const existing = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(req.params.id, userId);
    if (!existing) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }
    
    db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
    res.json({ message: '项目已删除' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
