// api.js - AWESOME AI PLATFORM - API Gateway with Security & Logging
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { BackendService } from './server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'change_this_in_production';

app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

// ============================================================================
// SECURITY & LOGGING SYSTEM
// ============================================================================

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
    
    const emoji = {
      INFO: '[INFO]',
      WARN: '[WARN]',
      ERROR: '[ERROR]',
      SECURITY: '[SECURITY]'
    }[level] || '[LOG]';
    
    console.log(`${emoji} [${type}] ${JSON.stringify(data)}`);
    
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
      this.security('RATE_LIMIT_EXCEEDED', {
        identifier,
        requests: validRequests.length,
        limit
      });
      return false;
    }
    
    validRequests.push(now);
    this.rateLimits.set(identifier, validRequests);
    
    if (validRequests.length >= limit * 0.8) {
      this.warn('RATE_LIMIT_WARNING', {
        identifier,
        requests: validRequests.length,
        limit
      });
    }
    
    return true;
  }
  
  detectSQLInjection(input) {
    const sqlPatterns = [
      /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|UNION)\b)/i,
      /(--|\#|\/\*|\*\/)/,
      /(\bOR\b.*=.*\bOR\b)/i
    ];
    
    for (const pattern of sqlPatterns) {
      if (pattern.test(input)) {
        return true;
      }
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
      if (pattern.test(input)) {
        return true;
      }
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
            this.security('SQL_INJECTION_ATTEMPT', { ip, field: key });
            return false;
          }
          if (this.detectXSS(value)) {
            this.security('XSS_ATTEMPT', { ip, field: key });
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
  
  blockIP(ip, reason, durationMs = 24 * 60 * 60 * 1000) {
    this.blockedIPs.add(ip);
    this.security('IP_BLOCKED', { ip, reason, duration: durationMs });
    
    setTimeout(() => {
      this.blockedIPs.delete(ip);
      this.info('IP_UNBLOCKED', { ip });
    }, durationMs);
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
      byType: recentLogs.reduce((acc, log) => {
        acc[log.type] = (acc[log.type] || 0) + 1;
        return acc;
      }, {}),
      blockedIPs: Array.from(this.blockedIPs),
      topIPs: [...this.rateLimits.entries()]
        .map(([ip, requests]) => ({ ip, requests: requests.length }))
        .sort((a, b) => b.requests - a.requests)
        .slice(0, 10)
    };
  }
  
  getRecentLogs(limit = 100) {
    return this.logs.slice(-limit).reverse();
  }
}

const securityLogger = new SecurityLogger();

// ============================================================================
// SECURITY MIDDLEWARE
// ============================================================================

app.use((req, res, next) => {
  const startTime = Date.now();
  const ip = req.ip || req.connection.remoteAddress;
  const userId = req.headers['x-user-id'] || 'anonymous';
  
  const validation = securityLogger.validateRequest(req);
  
  if (!validation.valid) {
    securityLogger.security('REQUEST_BLOCKED', {
      ip,
      userId,
      method: req.method,
      endpoint: req.path,
      reason: validation.reason
    });
    
    return res.status(403).json({
      success: false,
      message: 'Request blocked for security reasons'
    });
  }
  
  securityLogger.info('API_REQUEST', {
    ip,
    userId,
    method: req.method,
    endpoint: req.path
  });
  
  const originalSend = res.send;
  res.send = function(data) {
    const duration = Date.now() - startTime;
    
    securityLogger.info('API_RESPONSE', {
      ip,
      userId,
      method: req.method,
      endpoint: req.path,
      statusCode: res.statusCode,
      duration
    });
    
    originalSend.call(this, data);
  };
  
  next();
});

// ============================================================================
// PR MONITORING SYSTEM
// ============================================================================

class PRMonitor {
  constructor(backend) {
    this.backend = backend;
    this.isRunning = false;
    this.interval = null;
  }
  
  async start() {
    if (this.isRunning) return;
    
    this.isRunning = true;
    securityLogger.info('PR_MONITOR_STARTED', { interval: '5 minutes' });
    
    this.checkAll();
    
    this.interval = setInterval(() => {
      this.checkAll();
    }, 5 * 60 * 1000);
  }
  
  async checkAll() {
    try {
      const activePRs = await this.backend.getActivePRsForMonitoring();
      
      // Filtrer les PRs invalides pour éviter les erreurs
      const validPRs = (activePRs || []).filter(pr => {
        return pr && pr.id && pr.pr_url && typeof pr === 'object';
      });
      
      securityLogger.info('PR_MONITOR_CYCLE', {
        totalPRs: activePRs ? activePRs.length : 0,
        validPRs: validPRs.length
      });
      
      for (const pr of validPRs) {
        try {
          const result = await this.backend.checkPRAndAutoCorrect(pr.id);
          
          securityLogger.info('PR_CHECK_RESULT', {
            prId: pr.id,
            action: result.action
          });
        } catch (error) {
          securityLogger.error('PR_CHECK_ERROR', {
            prId: pr.id,
            error: error.message,
            stack: error.stack
          });
        }
      }
      
      if (validPRs.length === 0 && this.isRunning) {
        this.stop();
      }
    } catch (error) {
      securityLogger.error('PR_MONITOR_ERROR', {
        error: error.message,
        stack: error.stack
      });
    }
  }
  
  stop() {
    if (!this.isRunning) return;
    
    clearInterval(this.interval);
    this.isRunning = false;
    
    securityLogger.info('PR_MONITOR_STOPPED', {
      reason: 'No active PRs'
    });
  }
}

// ============================================================================
// BACKEND INITIALIZATION
// ============================================================================

let backend;
let prMonitor;

async function initBackend() {
  securityLogger.info('SYSTEM', { message: 'Initializing backend service...' });
  try {
    backend = new BackendService();
    await backend.init();
    
    prMonitor = new PRMonitor(backend);
    prMonitor.start();
    
    securityLogger.info('SYSTEM', { message: 'Backend service ready' });
  } catch (error) {
    securityLogger.error('SYSTEM', { message: 'Backend init failed', error: error.message });
    throw error;
  }
}

// ============================================================================
// FRONTEND PAGES
// ============================================================================

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/dashboard.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

app.get('/settings.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'settings.html'));
});

app.get('/repos.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'repos.html'));
});

app.get('/analyze.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'analyze.html'));
});

app.get('/optimize.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'optimize.html'));
});

app.get('/monitoring.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'monitoring.html'));
});

app.get('/patterns.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'patterns.html'));
});

app.get('/admin.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// ============================================================================
// API ENDPOINTS
// ============================================================================

app.get('/api/health', async (req, res) => {
  try {
    const result = await backend.healthCheck();
    res.json(result);
  } catch (error) {
    securityLogger.error('API_ERROR', { endpoint: '/api/health', error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/auth/github', async (req, res) => {
  try {
    const { token } = req.body;
    
    if (!token) {
      return res.status(400).json({ success: false, message: 'Token required' });
    }
    
    const user = await backend.createOrGetUser(token);
    
    securityLogger.info('USER_AUTH', { username: user.github_username });
    
    res.json({ success: true, user });
  } catch (error) {
    securityLogger.error('AUTH_ERROR', { error: error.message });
    res.status(401).json({ success: false, message: error.message });
  }
});

app.post('/api/settings/ai', async (req, res) => {
  try {
    const { username, provider, apiKey, model } = req.body;
    
    await backend.updateAIConfig(username, {
      provider,
      apiKey,
      model
    });
    
    securityLogger.info('AI_CONFIG_UPDATED', { username, provider, model });
    
    res.json({ success: true });
  } catch (error) {
    securityLogger.error('CONFIG_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/repos/:username', async (req, res) => {
  try {
    const { username } = req.params;
    
    const result = await backend.getUserRepos(username);
    
    res.json(result);
  } catch (error) {
    securityLogger.error('REPOS_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    const { username, repoUrl, awesomeList } = req.body;
    
    const result = await backend.analyzeRepo(username, repoUrl, awesomeList);
    
    securityLogger.info('REPO_ANALYZED', { username, repoUrl, score: result.score });
    
    res.json(result);
  } catch (error) {
    securityLogger.error('ANALYZE_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/optimize', async (req, res) => {
  try {
    const { username, repoUrl, awesomeList } = req.body;
    
    const result = await backend.optimizeRepo(username, repoUrl, awesomeList);
    
    securityLogger.info('REPO_OPTIMIZED', { username, repoUrl });
    
    res.json(result);
  } catch (error) {
    securityLogger.error('OPTIMIZE_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/submit-pr', async (req, res) => {
  try {
    const { username, repoUrl, awesomeList, optimizations } = req.body;
    
    const result = await backend.submitPR(username, repoUrl, awesomeList, optimizations);
    
    securityLogger.info('PR_SUBMITTED', {
      username,
      pr_url: result.pr_url,
      credits: result.credits_consumed
    });
    
    if (!prMonitor.isRunning) {
      prMonitor.start();
    }
    
    res.json(result);
  } catch (error) {
    securityLogger.error('SUBMIT_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/pr-status/:username/:prId', async (req, res) => {
  try {
    const { username, prId } = req.params;
    
    const result = await backend.getPRStatus(username, prId);
    
    res.json(result);
  } catch (error) {
    securityLogger.error('PR_STATUS_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/patterns/public', async (req, res) => {
  try {
    const result = await backend.getPublicPatterns();
    
    res.json(result);
  } catch (error) {
    securityLogger.error('PATTERNS_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================================================
// ADMIN ENDPOINTS
// ============================================================================

app.post('/api/admin/verify', (req, res) => {
  const { adminKey } = req.body;
  
  if (adminKey === ADMIN_KEY) {
    securityLogger.info('ADMIN_ACCESS_GRANTED', { ip: req.ip });
    res.json({ success: true, valid: true });
  } else {
    securityLogger.security('ADMIN_ACCESS_DENIED', { ip: req.ip });
    res.json({ success: true, valid: false });
  }
});

app.get('/api/admin/logs', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  
  if (adminKey !== ADMIN_KEY) {
    securityLogger.security('UNAUTHORIZED_ADMIN_ACCESS', {
      ip: req.ip,
      endpoint: '/api/admin/logs'
    });
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  
  const logs = securityLogger.getRecentLogs(500);
  res.json({ success: true, logs });
});

app.get('/api/admin/stats', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  
  if (adminKey !== ADMIN_KEY) {
    securityLogger.security('UNAUTHORIZED_ADMIN_ACCESS', {
      ip: req.ip,
      endpoint: '/api/admin/stats'
    });
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  
  const stats = securityLogger.getStats();
  res.json({ success: true, stats });
});

app.post('/api/admin/block-ip', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  
  if (adminKey !== ADMIN_KEY) {
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  
  const { ip, reason } = req.body;
  securityLogger.blockIP(ip, reason);
  res.json({ success: true, message: `IP ${ip} blocked` });
});

// ============================================================================
// ERROR HANDLERS
// ============================================================================

app.use((err, req, res, next) => {
  securityLogger.error('UNHANDLED_ERROR', {
    error: err.message,
    stack: err.stack,
    endpoint: req.path
  });
  res.status(500).json({ success: false, message: 'Internal server error' });
});

app.use((req, res) => {
  securityLogger.warn('404_NOT_FOUND', {
    method: req.method,
    path: req.path,
    ip: req.ip
  });
  res.status(404).json({ success: false, message: 'Route not found' });
});

// ============================================================================
// START SERVER
// ============================================================================

async function startServer() {
  await initBackend();
  
  app.listen(PORT, '0.0.0.0', () => {
    securityLogger.info('SYSTEM', {
      message: 'Server started',
      port: PORT,
      environment: process.env.NODE_ENV || 'development'
    });
    
    console.log(`
===============================================================
   AWESOME AI PLATFORM - Production Ready
   Server:     http://0.0.0.0:${PORT}
   Frontend:   Multi-page HTML (mobile-first)
   Security:   Active (Rate Limit + Validation)
   Logging:    logs/* (api, security, errors)
   Monitoring: PR auto-check every 5 minutes
   Backend:    server.js (all logic)
   Gateway:    api.js (this file)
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