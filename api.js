// api.js - AWESOME AI PLATFORM - Secure API Gateway
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dotenv from 'dotenv';
import { BackendService } from './server.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

// Security & Logging System
class SecurityLogger {
  constructor() {
    this.logs = [];
    this.maxLogsInMemory = 1000;
    this.rateLimits = new Map();
    this.blockedIPs = new Set();
    
    if (!fs.existsSync('logs')) {
      fs.mkdirSync('logs');
    }
  }
  
  log(level, type, data) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      type,
      ...data
    };
    
    this.logs.push(entry);
    if (this.logs.length > this.maxLogsInMemory) {
      this.logs.shift();
    }
    
    console.log(`[${level}] [${type}] ${JSON.stringify(data)}`);
    this.writeToFile(level, entry);
  }
  
  writeToFile(level, entry) {
    const date = new Date().toISOString().split('T')[0];
    const logLine = `[${entry.timestamp}] [${entry.level}] [${entry.type}] ${JSON.stringify(entry)}\n`;
    
    fs.appendFileSync(`logs/api-${date}.log`, logLine);
    
    if (level === 'SECURITY') {
      fs.appendFileSync(`logs/security-${date}.log`, logLine);
    }
    
    if (level === 'ERROR') {
      fs.appendFileSync(`logs/errors-${date}.log`, logLine);
    }
  }
  
  info(type, data) { this.log('INFO', type, data); }
  warn(type, data) { this.log('WARN', type, data); }
  error(type, data) { this.log('ERROR', type, data); }
  security(type, data) { this.log('SECURITY', type, data); }
  
  checkRateLimit(identifier, limit = 100, windowMs = 15 * 60 * 1000) {
    const now = Date.now();
    
    if (!this.rateLimits.has(identifier)) {
      this.rateLimits.set(identifier, []);
    }
    
    const requests = this.rateLimits.get(identifier);
    const validRequests = requests.filter(time => now - time < windowMs);
    
    if (validRequests.length >= limit) {
      this.security('RATE_LIMIT_EXCEEDED', { identifier, requests: validRequests.length, limit });
      return false;
    }
    
    validRequests.push(now);
    this.rateLimits.set(identifier, validRequests);
    
    if (validRequests.length >= limit * 0.8) {
      this.warn('RATE_LIMIT_WARNING', { identifier, requests: validRequests.length, limit });
    }
    
    return true;
  }
  
  detectSQLInjection(input) {
    const sqlPatterns = [
      /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|UNION)\b)/i,
      /(--|\#|\/\*|\*\/)/,
      /(\bOR\b.*=.*\bOR\b)/i,
      /('|"|;|\)|\()/
    ];
    
    for (const pattern of sqlPatterns) {
      if (pattern.test(input)) return true;
    }
    return false;
  }
  
  detectXSS(input) {
    const xssPatterns = [
      /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
      /javascript:/gi,
      /on\w+\s*=\s*["'][^"']*["']/gi,
      /<iframe/gi
    ];
    
    for (const pattern of xssPatterns) {
      if (pattern.test(input)) return true;
    }
    return false;
  }
  
  validateRequest(req) {
    const ip = req.ip || req.connection.remoteAddress;
    
    if (this.blockedIPs.has(ip)) {
      this.security('BLOCKED_IP_ATTEMPT', { ip, endpoint: req.path });
      return { valid: false, reason: 'IP blocked' };
    }
    
    if (!this.checkRateLimit(ip, 100, 15 * 60 * 1000)) {
      return { valid: false, reason: 'Rate limit exceeded' };
    }
    
    if (req.body && JSON.stringify(req.body).length > 10 * 1024 * 1024) {
      this.warn('LARGE_PAYLOAD', { ip, size: JSON.stringify(req.body).length });
      return { valid: false, reason: 'Payload too large' };
    }
    
    const checkObject = (obj) => {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === 'string') {
          if (this.detectSQLInjection(value)) {
            this.security('SQL_INJECTION_ATTEMPT', { ip, field: key, value: value.substring(0, 100) });
            return false;
          }
          if (this.detectXSS(value)) {
            this.security('XSS_ATTEMPT', { ip, field: key, value: value.substring(0, 100) });
            return false;
          }
        } else if (typeof value === 'object' && value !== null) {
          if (!checkObject(value)) return false;
        }
      }
      return true;
    };
    
    if (req.body && !checkObject(req.body)) {
      return { valid: false, reason: 'Malicious content detected' };
    }
    
    return { valid: true };
  }
  
  getStats() {
    const last24h = Date.now() - 24 * 60 * 60 * 1000;
    const recentLogs = this.logs.filter(l => new Date(l.timestamp) > last24h);
    
    return {
      total: recentLogs.length,
      byLevel: {
        INFO: recentLogs.filter(l => l.level === 'INFO').length,
        WARN: recentLogs.filter(l => l.level === 'WARN').length,
        ERROR: recentLogs.filter(l => l.level === 'ERROR').length,
        SECURITY: recentLogs.filter(l => l.level === 'SECURITY').length
      },
      blockedIPs: Array.from(this.blockedIPs)
    };
  }
  
  getRecentLogs(limit = 100) {
    return this.logs.slice(-limit).reverse();
  }
}

const securityLogger = new SecurityLogger();

// Security Middleware
app.use((req, res, next) => {
  const startTime = Date.now();
  const ip = req.ip || req.connection.remoteAddress;
  
  const validation = securityLogger.validateRequest(req);
  
  if (!validation.valid) {
    securityLogger.security('REQUEST_BLOCKED', { ip, method: req.method, endpoint: req.path, reason: validation.reason });
    return res.status(403).json({ success: false, message: 'Request blocked for security reasons' });
  }
  
  securityLogger.info('API_REQUEST', { ip, method: req.method, endpoint: req.path });
  
  const originalSend = res.send;
  res.send = function(data) {
    const duration = Date.now() - startTime;
    securityLogger.info('API_RESPONSE', { ip, method: req.method, endpoint: req.path, statusCode: res.statusCode, duration });
    originalSend.call(this, data);
  };
  
  next();
});

// Backend Service
let backend;

async function initBackend() {
  securityLogger.info('SYSTEM', { message: 'Initializing backend service...' });
  try {
    backend = new BackendService();
    await backend.init();
    securityLogger.info('SYSTEM', { message: 'Backend service ready' });
  } catch (error) {
    securityLogger.error('SYSTEM', { message: 'Backend init failed', error: error.message });
    throw error;
  }
}

// === ROUTES ===

// Serve HTML pages
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Health Check
app.get('/api/health', async (req, res) => {
  try {
    const result = await backend.healthCheck();
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/health', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Validate GitHub Token
app.post('/api/auth/validate', async (req, res) => {
  try {
    const { token } = req.body;
    const result = await backend.validateGitHubToken(token);
    
    if (result.valid) {
      let user = await backend.getUser(result.username);
      if (!user) {
        const userId = await backend.createUser(result.username, token);
        user = await backend.getUser(result.username);
      }
      res.json({ success: true, user });
    } else {
      res.json({ success: false, error: result.error });
    }
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/auth/validate', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Fetch User Repos
app.post('/api/repos/fetch', async (req, res) => {
  try {
    const { token } = req.body;
    const repos = await backend.fetchUserRepos(token);
    res.json({ success: true, repos });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/repos/fetch', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Analyze Repo
app.post('/api/repos/analyze', async (req, res) => {
  try {
    const { token, repoUrl, awesomeList } = req.body;
    const analysis = await backend.analyzeRepo(token, repoUrl, awesomeList);
    res.json({ success: true, analysis });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/repos/analyze', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Optimize Repo
app.post('/api/repos/optimize', async (req, res) => {
  try {
    const { user, repoUrl, awesomeList } = req.body;
    
    if (!user || !repoUrl || !awesomeList) {
      return res.status(400).json({ 
        success: false, 
        message: 'Missing required fields: user, repoUrl, awesomeList' 
      });
    }
    
    if (!user.ai_provider || !user.ai_api_key || !user.ai_model) {
      return res.status(400).json({ 
        success: false, 
        message: 'AI provider not configured. Please configure in Settings.' 
      });
    }
    
    const optimizations = await backend.optimizeRepo(user, repoUrl, awesomeList);
    res.json({ success: true, optimizations });
  } catch (error) {
    console.error('Optimization error details:', {
      error: error.message,
      stack: error.stack,
      body: req.body
    });
    
    securityLogger.error('API_ERROR', { 
      endpoint: '/api/repos/optimize', 
      error: error.message,
      details: error.stack 
    });
    
    res.status(500).json({ 
      success: false, 
      message: error.message || 'Optimization failed',
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Fetch AI Models
app.post('/api/ai/models', async (req, res) => {
  try {
    const { provider, apiKey } = req.body;
    const models = await backend.fetchAIModels(provider, apiKey);
    res.json({ success: true, models });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/ai/models', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update AI Config
app.post('/api/user/ai-config', async (req, res) => {
  try {
    const { userId, provider, apiKey, model } = req.body;
    
    if (!userId || !provider || !apiKey || !model) {
      return res.status(400).json({ 
        success: false, 
        message: 'Missing required fields: userId, provider, apiKey, model' 
      });
    }
    
    console.log('📥 Received AI config update request');
    console.log('User ID:', userId);
    console.log('Provider:', provider);
    console.log('Model:', model);
    console.log('API Key provided:', !!apiKey);
    
    await backend.updateUserAIConfig(userId, provider, apiKey, model);
    
    // Fetch updated user to return
    const updatedUser = await backend.getUserById(userId);
    
    if (!updatedUser) {
      return res.status(404).json({ 
        success: false, 
        message: 'User not found after update' 
      });
    }
    
    console.log('✅ AI config updated successfully');
    console.log('Updated user has API key:', !!updatedUser.ai_api_key);
    
    res.json({ 
      success: true, 
      message: 'AI configuration saved successfully',
      user: updatedUser
    });
  } catch (error) {
    console.error('❌ Error updating AI config:', error);
    securityLogger.error('API_ERROR', { endpoint: '/api/user/ai-config', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get Platform Stats
app.get('/api/stats', async (req, res) => {
  try {
    const stats = await backend.getStats();
    res.json({ success: true, stats });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/stats', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Submit PR
app.post('/api/repos/submit-pr', async (req, res) => {
  try {
    const { user, token, repoUrl, awesomeList, optimizations, generateChangelog } = req.body;
    
    const commitResult = await backend.commitOptimizations(
      token, 
      repoUrl, 
      optimizations, 
      generateChangelog
    );
    
    await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));
    
    const pr = await backend.createPR(
      token,
      repoUrl,
      awesomeList,
      optimizations,
      commitResult.branch
    );
    
    const prId = backend.generateId();
    await backend.db.execute({
      sql: 'INSERT INTO prs (id, user_id, repo_id, awesome_list, pr_url, status) VALUES (?, ?, ?, ?, ?, ?)',
      args: [prId, user.id, repoUrl, awesomeList, pr.html_url, 'pending']
    });
    
    backend.monitorPR(token, pr.html_url, user.id, prId);
    
    await backend.db.execute({
      sql: 'UPDATE users SET credits_used = credits_used + 1 WHERE id = ?',
      args: [user.id]
    });
    
    res.json({ success: true, pr });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/repos/submit-pr', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get User PRs
app.get('/api/user/prs', async (req, res) => {
  try {
    const userId = req.headers['x-user-id'];
    
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    
    const result = await backend.db.execute({
      sql: 'SELECT * FROM prs WHERE user_id = ? ORDER BY created_at DESC',
      args: [userId]
    });
    
    res.json({ success: true, prs: result.rows });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/user/prs', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get Patterns
app.get('/api/patterns', async (req, res) => {
  try {
    const awesomeList = req.query.list || 'generic';
    
    const result = await backend.db.execute({
      sql: 'SELECT * FROM patterns WHERE awesome_list = ? OR pattern_type = ? ORDER BY effectiveness_score DESC LIMIT 20',
      args: [awesomeList, 'generic']
    });
    
    res.json({ success: true, patterns: result.rows });
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/patterns', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// Admin Routes
app.post('/api/admin/verify', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey === process.env.ADMIN_KEY) {
    securityLogger.info('ADMIN_ACCESS', { ip: req.ip, status: 'granted' });
    res.json({ success: true, message: 'Admin access granted' });
  } else {
    securityLogger.security('ADMIN_ACCESS_DENIED', { ip: req.ip, attemptedKey: adminKey?.substring(0, 5) });
    res.status(403).json({ success: false, message: 'Invalid admin key' });
  }
});

app.get('/api/admin/logs', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_KEY) {
    securityLogger.security('UNAUTHORIZED_ADMIN_ACCESS', { ip: req.ip, endpoint: '/api/admin/logs' });
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  const logs = securityLogger.getRecentLogs(500);
  res.json({ success: true, logs });
});

app.get('/api/admin/stats', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey !== process.env.ADMIN_KEY) {
    securityLogger.security('UNAUTHORIZED_ADMIN_ACCESS', { ip: req.ip, endpoint: '/api/admin/stats' });
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  const stats = securityLogger.getStats();
  res.json({ success: true, stats });
});

// Error Handlers
app.use((err, req, res, next) => {
  securityLogger.error('UNHANDLED_ERROR', { error: err.message, stack: err.stack, endpoint: req.path });
  res.status(500).json({ success: false, message: 'Internal server error' });
});

app.use((req, res) => {
  securityLogger.warn('404_NOT_FOUND', { method: req.method, path: req.path, ip: req.ip });
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Start Server
async function startServer() {
  await initBackend();
  
  app.listen(PORT, '0.0.0.0', () => {
    securityLogger.info('SYSTEM', { message: 'Server started', port: PORT, environment: process.env.NODE_ENV || 'development' });
    
    console.log(`
===============================================================
   AWESOME AI PLATFORM - Secure API Gateway
   Server:     http://0.0.0.0:${PORT}
   Environment: ${process.env.NODE_ENV || 'development'}
   Security:   Active (Rate Limit, Validation)
   Logging:    logs/* (api, security, errors)
===============================================================
    `);
  });
}

process.on('SIGTERM', () => {
  securityLogger.info('SYSTEM', { message: 'SIGTERM received, shutting down gracefully' });
  process.exit(0);
});

process.on('SIGINT', () => {
  securityLogger.info('SYSTEM', { message: 'SIGINT received, shutting down gracefully' });
  process.exit(0);
});

startServer();