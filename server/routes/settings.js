const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');

// 获取项目设置（含环境变量、前置脚本）
router.get('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(req.params.projectId, userId);
    if (!project) return res.status(404).json({ error: '项目不存在或无权限' });

    let settings = db.prepare('SELECT * FROM project_settings WHERE project_id = ?').get(req.params.projectId);

    // 如果不存在则自动创建默认设置
    if (!settings) {
      const id = uuidv4();
      db.prepare(`
        INSERT INTO project_settings (id, project_id, default_step_interval, default_timeout, default_retry_count, environment_vars, pre_script_id)
        VALUES (?, ?, 500, 30000, 0, '{}', NULL)
      `).run(id, req.params.projectId);
      settings = db.prepare('SELECT * FROM project_settings WHERE id = ?').get(id);
    }

    // 解析 environment_vars JSON
    try {
      settings.environment_vars = JSON.parse(settings.environment_vars || '{}');
    } catch (_) {
      settings.environment_vars = {};
    }

    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新项目设置
router.put('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(req.params.projectId, userId);
    if (!project) return res.status(404).json({ error: '项目不存在或无权限' });

    const { default_step_interval, default_timeout, default_retry_count, environment_vars, pre_script_id } = req.body;

    // 如果设置了前置脚本，校验脚本存在且属于该项目
    if (pre_script_id) {
      const script = db.prepare('SELECT id FROM scripts WHERE id = ? AND project_id = ?').get(pre_script_id, req.params.projectId);
      if (!script) return res.status(400).json({ error: '前置脚本不存在或不属于当前项目' });
    }

    let settings = db.prepare('SELECT id FROM project_settings WHERE project_id = ?').get(req.params.projectId);

    const envVarsStr = typeof environment_vars === 'string' ? environment_vars : JSON.stringify(environment_vars || {});

    if (settings) {
      db.prepare(`
        UPDATE project_settings 
        SET default_step_interval = ?, default_timeout = ?, default_retry_count = ?,
            environment_vars = ?, pre_script_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE project_id = ?
      `).run(
        default_step_interval ?? 500,
        default_timeout ?? 30000,
        default_retry_count ?? 0,
        envVarsStr,
        pre_script_id || null,
        req.params.projectId
      );
    } else {
      const id = uuidv4();
      db.prepare(`
        INSERT INTO project_settings (id, project_id, default_step_interval, default_timeout, default_retry_count, environment_vars, pre_script_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, req.params.projectId, default_step_interval ?? 500, default_timeout ?? 30000, default_retry_count ?? 0, envVarsStr, pre_script_id || null);
    }

    // 返回更新后的设置
    const updated = db.prepare('SELECT * FROM project_settings WHERE project_id = ?').get(req.params.projectId);
    try {
      updated.environment_vars = JSON.parse(updated.environment_vars || '{}');
    } catch (_) {
      updated.environment_vars = {};
    }
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
