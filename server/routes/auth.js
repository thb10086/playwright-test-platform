const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');

// 简单的密码加密
function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// 注册
router.post('/register', (req, res) => {
  try {
    const { username, password, display_name } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: '用户名和密码是必填的' });
    }
    
    // 检查用户是否已存在
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) {
      return res.status(400).json({ error: '用户名已存在' });
    }
    
    const id = uuidv4();
    const hashedPassword = hashPassword(password);
    
    db.prepare(`
      INSERT INTO users (id, username, password, display_name)
      VALUES (?, ?, ?, ?)
    `).run(id, username, hashedPassword, display_name || username);
    
    const user = db.prepare('SELECT id, username, display_name, role, created_at FROM users WHERE id = ?').get(id);
    
    res.status(201).json({ 
      message: '注册成功',
      user
    });
  } catch (error) {
    console.error('注册失败:', error);
    res.status(500).json({ error: error.message });
  }
});

// 登录
router.post('/login', (req, res) => {
  try {
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: '用户名和密码是必填的' });
    }
    
    const hashedPassword = hashPassword(password);
    const user = db.prepare(`
      SELECT id, username, display_name, role, created_at 
      FROM users 
      WHERE username = ? AND password = ?
    `).get(username, hashedPassword);
    
    if (!user) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }
    
    // 简单的token生成（生产环境应使用JWT）
    const token = crypto.randomBytes(32).toString('hex');
    
    // 存储token（实际应用中应该用Redis或数据库）
    global.userTokens = global.userTokens || {};
    global.userTokens[token] = {
      userId: user.id,
      username: user.username,
      createdAt: Date.now()
    };
    
    res.json({ 
      message: '登录成功',
      token,
      user
    });
  } catch (error) {
    console.error('登录失败:', error);
    res.status(500).json({ error: error.message });
  }
});

// 获取当前用户信息
router.get('/me', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (!token || !global.userTokens?.[token]) {
    return res.status(401).json({ error: '未登录' });
  }
  
  const tokenData = global.userTokens[token];
  const user = db.prepare(`
    SELECT id, username, display_name, role, created_at 
    FROM users WHERE id = ?
  `).get(tokenData.userId);
  
  if (!user) {
    return res.status(401).json({ error: '用户不存在' });
  }
  
  res.json(user);
});

// 退出登录
router.post('/logout', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (token && global.userTokens?.[token]) {
    delete global.userTokens[token];
  }
  
  res.json({ message: '退出成功' });
});

// 中间件：验证用户身份
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  
  if (!token || !global.userTokens?.[token]) {
    return res.status(401).json({ error: '请先登录' });
  }
  
  req.user = global.userTokens[token];
  next();
}

// 获取所有用户（仅管理员）
router.get('/users', authMiddleware, (req, res) => {
  try {
    const currentUser = db.prepare('SELECT role FROM users WHERE id = ?').get(req.user.userId);
    if (currentUser.role !== 'admin') {
      return res.status(403).json({ error: '无权限' });
    }
    
    const users = db.prepare(`
      SELECT id, username, display_name, role, created_at 
      FROM users ORDER BY created_at DESC
    `).all();
    
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = { router, authMiddleware };
