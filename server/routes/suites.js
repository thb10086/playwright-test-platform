const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');

// 辅助函数：校验项目所有权
function verifyProjectOwnership(projectId, userId) {
  return db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(projectId, userId);
}

// 获取项目下的所有测试套件
router.get('/project/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    if (!verifyProjectOwnership(req.params.projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const suites = db.prepare(`
      SELECT * FROM test_suites WHERE project_id = ? ORDER BY updated_at DESC
    `).all(req.params.projectId);

    // 解析 JSON 字段
    suites.forEach(s => {
      try { s.script_ids = JSON.parse(s.script_ids); } catch (_) { s.script_ids = []; }
      try { s.config = JSON.parse(s.config); } catch (_) { s.config = {}; }
    });

    res.json(suites);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取单个测试套件
router.get('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    const suite = db.prepare(`
      SELECT ts.* FROM test_suites ts
      JOIN projects p ON ts.project_id = p.id
      WHERE ts.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);

    if (!suite) return res.status(404).json({ error: '测试套件不存在' });

    try { suite.script_ids = JSON.parse(suite.script_ids); } catch (_) { suite.script_ids = []; }
    try { suite.config = JSON.parse(suite.config); } catch (_) { suite.config = {}; }

    // 获取套件中脚本的详细信息
    const scripts = [];
    for (const scriptId of suite.script_ids) {
      const script = db.prepare('SELECT id, name, description, status FROM scripts WHERE id = ?').get(scriptId);
      if (script) scripts.push(script);
    }
    suite.scripts = scripts;

    res.json(suite);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 创建测试套件
router.post('/', (req, res) => {
  try {
    const userId = req.user.userId;
    const { project_id, name, description, script_ids, use_pre_script, config } = req.body;

    if (!project_id) return res.status(400).json({ error: '项目ID是必填的' });
    if (!name) return res.status(400).json({ error: '套件名称是必填的' });
    if (!verifyProjectOwnership(project_id, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const id = uuidv4();
    db.prepare(`
      INSERT INTO test_suites (id, project_id, name, description, script_ids, use_pre_script, config)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, project_id, name,
      description || '',
      JSON.stringify(script_ids || []),
      use_pre_script !== undefined ? (use_pre_script ? 1 : 0) : 1,
      JSON.stringify(config || {})
    );

    const suite = db.prepare('SELECT * FROM test_suites WHERE id = ?').get(id);
    try { suite.script_ids = JSON.parse(suite.script_ids); } catch (_) { suite.script_ids = []; }
    try { suite.config = JSON.parse(suite.config); } catch (_) { suite.config = {}; }

    res.status(201).json(suite);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新测试套件
router.put('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    const existing = db.prepare(`
      SELECT ts.id FROM test_suites ts
      JOIN projects p ON ts.project_id = p.id
      WHERE ts.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    if (!existing) return res.status(404).json({ error: '测试套件不存在' });

    const { name, description, script_ids, use_pre_script, config } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) { updates.push('name = ?'); params.push(name); }
    if (description !== undefined) { updates.push('description = ?'); params.push(description); }
    if (script_ids !== undefined) { updates.push('script_ids = ?'); params.push(JSON.stringify(script_ids)); }
    if (use_pre_script !== undefined) { updates.push('use_pre_script = ?'); params.push(use_pre_script ? 1 : 0); }
    if (config !== undefined) { updates.push('config = ?'); params.push(JSON.stringify(config)); }

    if (updates.length === 0) return res.status(400).json({ error: '没有需要更新的字段' });

    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(req.params.id);

    db.prepare(`UPDATE test_suites SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    const suite = db.prepare('SELECT * FROM test_suites WHERE id = ?').get(req.params.id);
    try { suite.script_ids = JSON.parse(suite.script_ids); } catch (_) { suite.script_ids = []; }
    try { suite.config = JSON.parse(suite.config); } catch (_) { suite.config = {}; }

    res.json(suite);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 删除测试套件
router.delete('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    const existing = db.prepare(`
      SELECT ts.id FROM test_suites ts
      JOIN projects p ON ts.project_id = p.id
      WHERE ts.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    if (!existing) return res.status(404).json({ error: '测试套件不存在' });

    db.prepare('DELETE FROM test_suites WHERE id = ?').run(req.params.id);
    res.json({ message: '测试套件已删除' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 执行测试套件
router.post('/:id/run', async (req, res) => {
  const io = req.app.get('io');
  try {
    const userId = req.user.userId;
    const suite = db.prepare(`
      SELECT ts.*, p.base_url FROM test_suites ts
      JOIN projects p ON ts.project_id = p.id
      WHERE ts.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    if (!suite) return res.status(404).json({ error: '测试套件不存在' });

    let scriptIds;
    try { scriptIds = JSON.parse(suite.script_ids); } catch (_) { scriptIds = []; }
    if (scriptIds.length === 0) return res.status(400).json({ error: '套件中没有脚本' });

    let suiteConfig;
    try { suiteConfig = JSON.parse(suite.config); } catch (_) { suiteConfig = {}; }

    const { headless = true } = req.body;

    // 获取项目设置（前置脚本 + 环境变量）
    const settings = db.prepare('SELECT * FROM project_settings WHERE project_id = ?').get(suite.project_id);
    let envVars = {};
    let preScriptId = null;
    if (settings) {
      try { envVars = JSON.parse(settings.environment_vars || '{}'); } catch (_) {}
      if (suite.use_pre_script) preScriptId = settings.pre_script_id;
    }

    const batchId = uuidv4();
    const executions = [];

    for (const scriptId of scriptIds) {
      const script = db.prepare(`
        SELECT s.*, p.base_url FROM scripts s
        JOIN projects p ON s.project_id = p.id
        WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
      `).get(scriptId, userId);

      if (script) {
        const executionId = uuidv4();
        const startTime = new Date().toISOString();
        const execConfig = {
          stepInterval: suiteConfig.stepInterval ?? script.step_interval ?? 500,
          timeout: suiteConfig.timeout ?? script.timeout ?? 30000,
          retryCount: suiteConfig.retryCount ?? script.retry_count ?? 0
        };

        db.prepare(`
          INSERT INTO executions (id, script_id, status, start_time, step_interval, timeout, retry_count)
          VALUES (?, ?, 'pending', ?, ?, ?, ?)
        `).run(executionId, scriptId, startTime, execConfig.stepInterval, execConfig.timeout, execConfig.retryCount);

        executions.push({ executionId, scriptId, scriptName: script.name, script, config: execConfig, headless });
      }
    }

    res.json({
      batchId,
      suiteName: suite.name,
      message: `套件执行已启动，共 ${executions.length} 个脚本`,
      executions: executions.map(e => ({ executionId: e.executionId, scriptId: e.scriptId, scriptName: e.scriptName }))
    });

    // 异步执行套件
    executeSuiteBatch(executions, io, batchId, preScriptId, envVars, userId);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 套件批量执行函数
async function executeSuiteBatch(executions, io, batchId, preScriptId, envVars, userId) {
  const { executeScriptWithPreScript } = require('./executions');
  let completed = 0;
  let failed = 0;

  io.emit('batch:start', { batchId, total: executions.length });

  for (const exec of executions) {
    try {
      db.prepare(`UPDATE executions SET status = 'running' WHERE id = ?`).run(exec.executionId);
      io.emit('batch:progress', {
        batchId, current: completed + failed + 1, total: executions.length,
        executionId: exec.executionId, scriptName: exec.scriptName, status: 'running'
      });

      await executeScriptWithPreScript(exec.executionId, exec.script, io, exec.headless, exec.config, preScriptId, envVars);

      const result = db.prepare('SELECT status FROM executions WHERE id = ?').get(exec.executionId);
      if (result.status === 'success') completed++;
      else failed++;
    } catch (error) {
      failed++;
      console.error(`套件执行脚本失败 ${exec.scriptName}:`, error.message);
    }
  }

  io.emit('batch:complete', { batchId, total: executions.length, completed, failed });
}

module.exports = router;
