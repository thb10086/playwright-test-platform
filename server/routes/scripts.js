const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');

// 获取项目下的所有脚本
router.get('/project/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    // 校验项目归属
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(req.params.projectId, userId);
    if (!project) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }
    
    const scripts = db.prepare(`
      SELECT s.*, 
        (SELECT COUNT(*) FROM executions WHERE script_id = s.id) as execution_count,
        (SELECT status FROM executions WHERE script_id = s.id ORDER BY created_at DESC LIMIT 1) as last_status
      FROM scripts s
      WHERE s.project_id = ?
      ORDER BY s.updated_at DESC
    `).all(req.params.projectId);
    res.json(scripts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取单个脚本
router.get('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    const script = db.prepare(`
      SELECT s.*, p.name as project_name, p.base_url
      FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    
    if (!script) {
      return res.status(404).json({ error: '脚本不存在' });
    }
    res.json(script);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 创建脚本
router.post('/', (req, res) => {
  try {
    const { project_id, name, description, script_content, script_type } = req.body;
    
    if (!project_id) return res.status(400).json({ error: '项目ID是必填的' });
    if (!name) return res.status(400).json({ error: '脚本名称是必填的' });
    if (!script_content) return res.status(400).json({ error: '脚本内容是必填的' });
    
    const userId = req.user.userId;
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(project_id, userId);
    if (!project) return res.status(404).json({ error: '项目不存在或无权限' });
    
    const id = uuidv4();
    db.prepare(`
      INSERT INTO scripts (id, project_id, name, description, script_content, script_type)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, project_id, name, description || '', script_content, script_type || 'playwright');
    
    const script = db.prepare('SELECT * FROM scripts WHERE id = ?').get(id);
    res.status(201).json(script);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新脚本
router.put('/:id', (req, res) => {
  try {
    const { name, description, script_content, status, step_interval, timeout, retry_count } = req.body;
    
    const userId = req.user.userId;
    const existingScript = db.prepare(`
      SELECT s.id FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    if (!existingScript) return res.status(404).json({ error: '脚本不存在' });
    
    const updates = [];
    const params = [];
    
    if (name !== undefined) { updates.push('name = ?'); params.push(name); }
    if (description !== undefined) { updates.push('description = ?'); params.push(description); }
    if (script_content !== undefined) { updates.push('script_content = ?'); params.push(script_content); }
    if (status !== undefined) { updates.push('status = ?'); params.push(status); }
    if (step_interval !== undefined) { updates.push('step_interval = ?'); params.push(step_interval); }
    if (timeout !== undefined) { updates.push('timeout = ?'); params.push(timeout); }
    if (retry_count !== undefined) { updates.push('retry_count = ?'); params.push(retry_count); }
    
    if (updates.length === 0) return res.status(400).json({ error: '没有需要更新的字段' });
    
    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(req.params.id);
    
    db.prepare(`UPDATE scripts SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    
    const script = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id);
    res.json(script);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 删除脚本
router.delete('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    // 校验所有权
    const script = db.prepare(`
      SELECT s.id FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    if (!script) {
      return res.status(404).json({ error: '脚本不存在' });
    }
    db.prepare('DELETE FROM scripts WHERE id = ?').run(req.params.id);
    res.json({ message: '脚本已删除' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 重新录制脚本 - 获取脚本信息用于重新录制
router.get('/:id/rerecord', (req, res) => {
  try {
    const userId = req.user.userId;
    const script = db.prepare(`
      SELECT s.*, p.name as project_name, p.base_url
      FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    
    if (!script) {
      return res.status(404).json({ error: '脚本不存在' });
    }
    
    res.json({
      scriptId: script.id,
      projectId: script.project_id,
      projectName: script.project_name,
      scriptName: script.name,
      baseUrl: script.base_url,
      description: script.description
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新脚本内容（用于重新录制后保存）
router.put('/:id/content', (req, res) => {
  try {
    const userId = req.user.userId;
    const { script_content } = req.body;
    
    if (!script_content) {
      return res.status(400).json({ error: '脚本内容是必填的' });
    }
    
    // 校验所有权
    const existing = db.prepare(`
      SELECT s.id FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    if (!existing) {
      return res.status(404).json({ error: '脚本不存在' });
    }
    
    db.prepare(`
      UPDATE scripts 
      SET script_content = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(script_content, req.params.id);
    
    const script = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id);
    res.json(script);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
