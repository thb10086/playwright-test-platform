const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');

// 辅助：检查是否为项目拥有者
function isProjectOwner(projectId, userId) {
  const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(projectId, userId);
  return !!project;
}

// 辅助：检查项目访问权限（拥有者或成员）
function checkProjectAccess(projectId, userId) {
  if (isProjectOwner(projectId, userId)) return true;
  const member = db.prepare('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  return !!member;
}

// 获取项目成员列表
router.get('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId } = req.params;
    if (!checkProjectAccess(projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    // 获取项目拥有者
    const project = db.prepare('SELECT user_id FROM projects WHERE id = ?').get(projectId);
    
    // 获取所有成员
    const members = db.prepare(`
      SELECT pm.id, pm.user_id, pm.role, pm.created_at,
             u.username, u.display_name
      FROM project_members pm
      JOIN users u ON pm.user_id = u.id
      WHERE pm.project_id = ?
      ORDER BY pm.created_at ASC
    `).all(projectId);

    // 在列表开头添加拥有者
    if (project && project.user_id) {
      const owner = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(project.user_id);
      if (owner) {
        members.unshift({
          id: 'owner',
          user_id: owner.id,
          role: 'owner',
          username: owner.username,
          display_name: owner.display_name,
          created_at: null,
          is_owner: true
        });
      }
    }

    res.json(members);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 添加成员（通过用户名搜索）
router.post('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId } = req.params;

    // 只有拥有者和管理员可以添加成员
    if (!isProjectOwner(projectId, userId)) {
      const myRole = db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
      if (!myRole || myRole.role !== 'admin') {
        return res.status(403).json({ error: '无权限添加成员，需要项目拥有者或管理员' });
      }
    }

    const { username, role } = req.body;
    if (!username) {
      return res.status(400).json({ error: '请输入用户名' });
    }

    // 查找用户
    const targetUser = db.prepare('SELECT id, username, display_name FROM users WHERE username = ?').get(username);
    if (!targetUser) {
      return res.status(404).json({ error: `用户 "${username}" 不存在` });
    }

    // 检查是否为项目拥有者
    const project = db.prepare('SELECT user_id FROM projects WHERE id = ?').get(projectId);
    if (project && project.user_id === targetUser.id) {
      return res.status(400).json({ error: '该用户已经是项目拥有者' });
    }

    // 检查是否已是成员
    const existing = db.prepare('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, targetUser.id);
    if (existing) {
      return res.status(400).json({ error: '该用户已经是项目成员' });
    }

    const memberRole = ['admin', 'member', 'viewer'].includes(role) ? role : 'member';
    const id = uuidv4();
    db.prepare(`
      INSERT INTO project_members (id, project_id, user_id, role, invited_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, projectId, targetUser.id, memberRole, userId);

    res.status(201).json({
      id,
      user_id: targetUser.id,
      username: targetUser.username,
      display_name: targetUser.display_name,
      role: memberRole,
      message: `已添加 ${targetUser.display_name || targetUser.username} 为项目${memberRole === 'admin' ? '管理员' : memberRole === 'viewer' ? '观察者' : '成员'}`
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 更新成员角色
router.put('/:projectId/:memberId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId, memberId } = req.params;

    if (!isProjectOwner(projectId, userId)) {
      return res.status(403).json({ error: '只有项目拥有者可以修改成员角色' });
    }

    const { role } = req.body;
    const memberRole = ['admin', 'member', 'viewer'].includes(role) ? role : 'member';

    db.prepare('UPDATE project_members SET role = ? WHERE id = ? AND project_id = ?').run(memberRole, memberId, projectId);
    res.json({ message: '角色已更新' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 移除成员
router.delete('/:projectId/:memberId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId, memberId } = req.params;

    if (!isProjectOwner(projectId, userId)) {
      const myRole = db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
      if (!myRole || myRole.role !== 'admin') {
        return res.status(403).json({ error: '无权限移除成员' });
      }
    }

    db.prepare('DELETE FROM project_members WHERE id = ? AND project_id = ?').run(memberId, projectId);
    res.json({ message: '成员已移除' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 搜索可添加的用户
router.get('/:projectId/search/:query', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId, query } = req.params;
    if (!checkProjectAccess(projectId, userId)) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const users = db.prepare(`
      SELECT id, username, display_name FROM users 
      WHERE (username LIKE ? OR display_name LIKE ?)
      AND id NOT IN (SELECT user_id FROM project_members WHERE project_id = ?)
      AND id != (SELECT COALESCE(user_id, '') FROM projects WHERE id = ?)
      LIMIT 10
    `).all(`%${query}%`, `%${query}%`, projectId, projectId);

    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
