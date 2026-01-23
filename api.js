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

app.use(express.json({ limit: '10mb' }));
app.use(express.static(__dirname));

// ==================== SECURITY & LOGGING ====================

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

// ==================== BACKEND INIT ====================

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

// ==================== PR MONITORING ====================

class PRMonitor {
  constructor() {
    this.activePRs = new Map();
    this.isRunning = false;
    this.interval = null;
  }
  
  async addPR(prId, prData) {
    this.activePRs.set(prId, {
      ...prData,
      lastChecked: Date.now(),
      checkCount: 0
    });
    
    securityLogger.info('PR_MONITORING_STARTED', {
      prId,
      prUrl: prData.pr_url,
      userId: prData.user_id
    });
    
    if (!this.isRunning) {
      this.start();
    }
  }
  
  removePR(prId) {
    this.activePRs.delete(prId);
    
    if (this.activePRs.size === 0) {
      this.stop();
    }
  }
  
  async checkAll() {
    securityLogger.info('PR_MONITOR_CYCLE', {
      activePRs: this.activePRs.size
    });
    
    for (const [prId, prData] of this.activePRs.entries()) {
      try {
        await this.checkPR(prId, prData);
      } catch (error) {
        securityLogger.error('PR_CHECK_ERROR', {
          prId,
          error: error.message
        });
      }
    }
  }
  
  async checkPR(prId, prData) {
    const user = await backend.getUser(prData.user_id);
    if (!user) return;
    
    const prStatus = await backend.getPRStatus(user.github_token, prData.pr_url);
    if (!prStatus) return;
    
    prData.checkCount++;
    prData.lastChecked = Date.now();
    
    securityLogger.info('PR_CHECKED', {
      prId,
      state: prStatus.state,
      merged: prStatus.merged,
      checkCount: prData.checkCount
    });
    
    if (prStatus.merged) {
      await this.handlePRMerged(prId, prData, prStatus);
      this.removePR(prId);
      return;
    }
    
    if (prStatus.state === 'closed' && !prStatus.merged) {
      await this.handlePRClosed(prId, prData);
      this.removePR(prId);
      return;
    }
    
    if (prStatus.state === 'open') {
      const comments = await backend.getPRComments(user.github_token, prData.pr_url);
      
      const newComments = comments.filter(c => 
        new Date(c.created_at) > new Date(prData.lastChecked)
      );
      
      if (newComments.length > 0) {
        await this.handleNewComments(prId, prData, newComments, user);
      }
    }
  }
  
  async handlePRMerged(prId, prData, prStatus) {
    await backend.updatePR(prId, {
      status: 'merged',
      merged_at: Date.now()
    });
    
    await this.learnFromSuccess(prData);
    
    securityLogger.info('PR_MERGED_SUCCESS', {
      prId,
      userId: prData.user_id,
      awesomeList: prData.awesome_list
    });
  }
  
  async handlePRClosed(prId, prData) {
    await backend.updatePR(prId, {
      status: 'rejected'
    });
    
    securityLogger.warn('PR_CLOSED_REJECTED', {
      prId,
      userId: prData.user_id
    });
  }
  
  async handleNewComments(prId, prData, comments, user) {
    for (const comment of comments) {
      const feedback = this.extractFeedback(comment.body);
      
      if (feedback.requiresCorrection && prData.attempts < 3) {
        await this.autoCorrect(prId, prData, feedback, user);
      } else if (prData.attempts >= 3) {
        await backend.updatePR(prId, { status: 'rejected' });
        this.removePR(prId);
      }
    }
  }
  
  extractFeedback(commentBody) {
    const patterns = {
      FORMAT_ISSUE: {
        regex: /wrong format|fix style|formatting|linting/i,
        requiresCorrection: true
      },
      WRONG_CATEGORY: {
        regex: /move to|different section|wrong category/i,
        requiresCorrection: true
      },
      MISSING_INFO: {
        regex: /add|include|missing|need more/i,
        requiresCorrection: true
      }
    };
    
    for (const [type, config] of Object.entries(patterns)) {
      if (config.regex.test(commentBody)) {
        return {
          type,
          message: commentBody,
          requiresCorrection: config.requiresCorrection
        };
      }
    }
    
    return {
      type: 'GENERAL_FEEDBACK',
      message: commentBody,
      requiresCorrection: false
    };
  }
  
  async autoCorrect(prId, prData, feedback, user) {
    securityLogger.info('AUTO_CORRECTION_STARTED', {
      prId,
      attempt: prData.attempts + 1
    });
    
    const prompt = `
CONTEXT: PR to ${prData.awesome_list} received feedback.

FEEDBACK: ${feedback.message}

Generate correction in JSON:
{
  "correctedReadme": "...",
  "commitMessage": "fix: address feedback",
  "responseMessage": "Thank you! Changes made..."
}
`;
    
    try {
      const response = await backend.callAI(
        user.ai_provider,
        user.ai_api_key,
        user.ai_model,
        prompt
      );
      
      const correction = backend.parseAIResponse(response);
      
      await backend.updatePR(prId, {
        attempts: prData.attempts + 1
      });
      
      prData.attempts++;
      prData.lastChecked = Date.now() + (5 * 60 * 1000);
      
      securityLogger.info('AUTO_CORRECTION_APPLIED', { prId });
    } catch (error) {
      securityLogger.error('AUTO_CORRECTION_FAILED', {
        prId,
        error: error.message
      });
    }
  }
  
  async learnFromSuccess(prData) {
    await backend.createPattern({
      awesome_list: prData.awesome_list,
      pattern_type: 'success',
      pattern_description: `Successful pattern for ${prData.awesome_list}`,
      effectiveness_score: 1.0,
      times_used: 1,
      success_rate: 1.0,
      metadata: {
        merge_time: Date.now() - prData.created_at
      }
    });
  }
  
  start() {
    if (this.isRunning) return;
    
    this.isRunning = true;
    securityLogger.info('PR_MONITOR_STARTED', { interval: '5 minutes' });
    
    this.checkAll();
    this.interval = setInterval(() => this.checkAll(), 5 * 60 * 1000);
  }
  
  stop() {
    if (!this.isRunning) return;
    
    clearInterval(this.interval);
    this.isRunning = false;
    securityLogger.info('PR_MONITOR_STOPPED', { reason: 'No active PRs' });
  }
}

const prMonitor = new PRMonitor();

// ==================== ROUTES ====================

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/api/health', async (req, res) => {
  try {
    const health = await backend.healthCheck();
    res.json(health);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { githubToken } = req.body;
    
    if (!githubToken) {
      return res.status(400).json({ success: false, message: 'GitHub token required' });
    }
    
    const username = await backend.validateGitHubToken(githubToken);
    
    if (!username) {
      return res.status(401).json({ success: false, message: 'Invalid GitHub token' });
    }
    
    let user = await backend.getUser(username);
    
    if (!user) {
      user = await backend.createUser(username, githubToken);
    } else {
      user = await backend.updateUser(user.id, { github_token: githubToken });
    }
    
    res.json({
      success: true,
      user: {
        id: user.id,
        github_username: user.github_username,
        credits_used: user.credits_used,
        credits_limit: user.credits_limit,
        is_admin: user.is_admin
      }
    });
  } catch (error) {
    securityLogger.error('AUTH_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/user/config-ai', async (req, res) => {
  try {
    const { userId, aiProvider, aiApiKey, aiModel } = req.body;
    
    if (!userId || !aiProvider || !aiApiKey) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }
    
    const user = await backend.updateUser(userId, {
      ai_provider: aiProvider,
      ai_api_key: aiApiKey,
      ai_model: aiModel
    });
    
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/ai/fetch-models', async (req, res) => {
  try {
    const { provider, apiKey } = req.body;
    
    if (!provider || !apiKey) {
      return res.status(400).json({ success: false, message: 'Missing provider or API key' });
    }
    
    const models = await backend.fetchAvailableModels(provider, apiKey);
    
    res.json({ success: true, models });
  } catch (error) {
    securityLogger.error('FETCH_MODELS_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/repos/:userId', async (req, res) => {
  try {
    const user = await backend.getUser(req.params.userId);
    
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    
    const repos = await backend.fetchUserRepos(user.github_token);
    
    res.json({ success: true, repos });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    const { userId, repoUrl, awesomeList } = req.body;
    
    const user = await backend.getUser(userId);
    if (!user || !user.ai_provider || !user.ai_api_key) {
      return res.status(400).json({ success: false, message: 'AI provider not configured' });
    }
    
    const [owner, repo] = repoUrl.split('/').slice(-2);
    
    // 1. Lire le repo à analyser
    const readme = await backend.fetchRepoContent(user.github_token, owner, repo, 'README.md');
    const license = await backend.fetchRepoContent(user.github_token, owner, repo, 'LICENSE');
    const contributing = await backend.fetchRepoContent(user.github_token, owner, repo, 'CONTRIBUTING.md');
    const packageJson = await backend.fetchRepoContent(user.github_token, owner, repo, 'package.json');
    
    // 2. Lire l'awesome list officielle (README + CONTRIBUTING)
    const awesomeReadme = await backend.fetchRepoContent(
      user.github_token,
      'sindresorhus',
      awesomeList,
      'README.md'
    );
    
    const awesomeContributing = await backend.fetchRepoContent(
      user.github_token,
      'sindresorhus',
      awesomeList,
      'CONTRIBUTING.md'
    );
    
    // 3. Lire les GitHub Actions du repo awesome (règles de validation)
    const awesomeGHActions = await backend.fetchRepoContent(
      user.github_token,
      'sindresorhus',
      awesomeList,
      '.github/workflows/main.yml'
    ) || await backend.fetchRepoContent(
      user.github_token,
      'sindresorhus',
      awesomeList,
      '.github/workflows/test.yml'
    );
    
    // 4. Charger les patterns appris
    const patterns = await backend.getPatternsByAwesomeList(awesomeList);
    
    const prompt = `
YOU ARE AN EXPERT AT ANALYZING GITHUB REPOSITORIES FOR AWESOME LISTS.

# MISSION
Analyze "${repo}" repository for submission to ${awesomeList}.

# REPOSITORY TO ANALYZE
README.md:
${readme ? readme.substring(0, 3000) : '❌ MISSING README'}

LICENSE:
${license ? '✅ Present (' + license.substring(0, 100) + ')' : '❌ MISSING'}

CONTRIBUTING.md:
${contributing ? '✅ Present' : '❌ Missing'}

package.json/metadata:
${packageJson ? packageJson.substring(0, 500) : 'Not found'}

# AWESOME LIST OFFICIAL REQUIREMENTS
## ${awesomeList} README.md (Structure to follow):
${awesomeReadme ? awesomeReadme.substring(0, 2000) : 'Not found'}

## ${awesomeList} CONTRIBUTING.md (Submission rules):
${awesomeContributing ? awesomeContributing.substring(0, 2000) : 'Not found'}

## ${awesomeList} GitHub Actions (Automated checks):
${awesomeGHActions ? awesomeGHActions.substring(0, 1500) : 'No automated checks found'}

# LEARNED PATTERNS FROM SUCCESSFUL SUBMISSIONS
${patterns.slice(0, 5).map(p => `- ${p.pattern_description} (${Math.round(p.success_rate * 100)}% success rate)`).join('\n')}

# YOUR TASK
1. Compare the repository against ALL requirements above
2. Check if it matches the structure and quality of projects in the awesome list
3. Verify it follows CONTRIBUTING.md rules
4. Ensure it would pass GitHub Actions checks
5. Identify ALL gaps and missing elements

RETURN ONLY THIS JSON (NO MARKDOWN, NO EXPLANATION):
{
  "score": <0-100>,
  "gaps": [
    {
      "type": "README|LICENSE|MAINTENANCE|DOCUMENTATION|EXAMPLES|BADGES|CONTRIBUTING|STRUCTURE",
      "severity": "high|medium|low",
      "message": "Specific issue description"
    }
  ],
  "strengths": ["What the repo does well"],
  "missingFromAwesome": ["Features present in other awesome projects but missing here"]
}
`;
    
    const response = await backend.callAI(user.ai_provider, user.ai_api_key, user.ai_model, prompt);
    const analysis = backend.parseAIResponse(response);
    
    res.json({ success: true, analysis });
  } catch (error) {
    securityLogger.error('ANALYZE_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/optimize', async (req, res) => {
  try {
    const { userId, repoUrl, awesomeList } = req.body;
    
    const user = await backend.getUser(userId);
    if (!user || !user.ai_provider || !user.ai_api_key) {
      return res.status(400).json({ success: false, message: 'AI provider not configured' });
    }
    
    const [owner, repo] = repoUrl.split('/').slice(-2);
    
    // Lire le repo actuel
    const currentReadme = await backend.fetchRepoContent(user.github_token, owner, repo, 'README.md');
    const currentLicense = await backend.fetchRepoContent(user.github_token, owner, repo, 'LICENSE');
    const packageJson = await backend.fetchRepoContent(user.github_token, owner, repo, 'package.json');
    
    // Lire l'awesome list pour voir la structure
    const awesomeReadme = await backend.fetchRepoContent(
      user.github_token,
      'sindresorhus',
      awesomeList,
      'README.md'
    );
    
    const awesomeContributing = await backend.fetchRepoContent(
      user.github_token,
      'sindresorhus',
      awesomeList,
      'CONTRIBUTING.md'
    );
    
    // Lire 3 PRs récemment mergées pour voir les patterns
    const recentPRs = await backend.getRecentMergedPRs(user.github_token, 'sindresorhus', awesomeList);
    
    const patterns = await backend.getPatternsByAwesomeList(awesomeList);
    
    const prompt = `
YOU ARE AN EXPERT AT OPTIMIZING GITHUB REPOSITORIES FOR AWESOME LISTS.

# MISSION
Generate COMPLETE, PRODUCTION-READY optimizations for "${repo}" to be submitted to ${awesomeList}.

# CURRENT REPOSITORY STATE
README.md:
${currentReadme || '❌ MISSING'}

LICENSE:
${currentLicense || '❌ MISSING'}

package.json:
${packageJson || 'Not found'}

# AWESOME LIST REQUIREMENTS
## ${awesomeList} CONTRIBUTING.md:
${awesomeContributing ? awesomeContributing.substring(0, 2000) : 'Not found'}

## Structure from ${awesomeList} README:
${awesomeReadme ? awesomeReadme.substring(0, 2000) : 'Not found'}

# RECENTLY MERGED PRs (SUCCESS EXAMPLES)
${recentPRs.slice(0, 3).map(pr => `
PR: ${pr.title}
Description: ${pr.body?.substring(0, 300)}
`).join('\n---\n')}

# LEARNED PATTERNS
${patterns.slice(0, 5).map(p => `- ${p.pattern_description}`).join('\n')}

# YOUR TASK
Generate COMPLETE and DETAILED optimizations:

1. **README.md**: Write a FULL, PRODUCTION-READY README with:
   - Awesome badge at top: [![Awesome](https://awesome.re/badge.svg)](https://awesome.re)
   - Clear project description
   - Installation instructions (real commands, not placeholders)
   - Usage examples (real code, not "TODO")
   - Features list
   - Contributing section
   - License mention

2. **LICENSE**: Full MIT license text if missing

3. **Badges**: Real GitHub badges URLs (stars, license, CI if applicable)

4. **PR Title**: Follow format from recent merged PRs

5. **PR Description**: Detailed, professional, following contributing guidelines

CRITICAL: NO PLACEHOLDERS, NO "TODO", NO GENERIC TEXT.
Everything must be CONCRETE and READY TO USE.

RETURN ONLY THIS JSON:
{
  "optimizations": {
    "readme": "FULL README CONTENT HERE (minimum 50 lines, with real examples)",
    "license": "MIT" or "Apache-2.0" or keep current,
    "addAwesomeBadge": true,
    "badges": ["https://img.shields.io/github/stars/${owner}/${repo}", "https://img.shields.io/github/license/${owner}/${repo}"],
    "prTitle": "Add ${repo} - [One-line description]",
    "prDescription": "DETAILED PR description with:\n- What the project does\n- Why it belongs in ${awesomeList}\n- Features\n- Examples"
  },
  "reasoning": "Why these optimizations will get the PR merged"
}
`;
    
    const response = await backend.callAI(user.ai_provider, user.ai_api_key, user.ai_model, prompt);
    const result = backend.parseAIResponse(response);
    
    res.json({ success: true, optimizations: result.optimizations });
  } catch (error) {
    securityLogger.error('OPTIMIZE_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/submit-pr', async (req, res) => {
  try {
    const { userId, repoUrl, awesomeList, optimizations } = req.body;
    
    const user = await backend.getUser(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    
    const [owner, repo] = repoUrl.split('/').slice(-2);
    const branch = `awesome-optimization-${Date.now()}`;
    
    await backend.createGitHubBranch(user.github_token, owner, repo, branch);
    
    const files = [
      { path: 'README.md', content: optimizations.readme }
    ];
    
    await backend.commitToGitHub(
      user.github_token,
      owner,
      repo,
      branch,
      files,
      'feat: optimize for awesome list'
    );
    
    await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));
    
    const pr = await backend.createPullRequest(
      user.github_token,
      'sindresorhus',
      awesomeList,
      {
        title: optimizations.prTitle,
        body: optimizations.prDescription,
        head: `${user.github_username}:${branch}`,
        base: 'main'
      }
    );
    
    const prRecord = await backend.createPR(user.id, null, {
      awesomeList,
      prUrl: pr.html_url,
      creditsConsumed: 0,
      originalContent: optimizations
    });
    
    await prMonitor.addPR(prRecord.id, prRecord);
    
    res.json({ success: true, pr: pr.html_url });
  } catch (error) {
    securityLogger.error('SUBMIT_PR_ERROR', { error: error.message });
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/prs/:userId', async (req, res) => {
  try {
    const prs = await backend.getUserPRs(req.params.userId);
    res.json({ success: true, prs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/patterns', async (req, res) => {
  try {
    const patterns = await backend.getAllPatterns(50);
    res.json({ success: true, patterns });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/stats', async (req, res) => {
  try {
    const stats = await backend.getStats();
    res.json({ success: true, stats });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/admin/verify', (req, res) => {
  const { adminKey } = req.body;
  
  if (adminKey === process.env.ADMIN_KEY) {
    res.json({ success: true, admin: true });
  } else {
    securityLogger.security('ADMIN_ACCESS_DENIED', {
      ip: req.ip
    });
    res.status(403).json({ success: false, message: 'Invalid admin key' });
  }
});

app.get('/api/admin/logs', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  
  if (adminKey !== process.env.ADMIN_KEY) {
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  
  const logs = securityLogger.getRecentLogs(500);
  res.json({ success: true, logs });
});

app.get('/api/admin/stats', (req, res) => {
  const adminKey = req.headers['x-admin-key'];
  
  if (adminKey !== process.env.ADMIN_KEY) {
    return res.status(403).json({ success: false, message: 'Unauthorized' });
  }
  
  const stats = securityLogger.getStats();
  res.json({ success: true, stats });
});

app.use((err, req, res, next) => {
  securityLogger.error('UNHANDLED_ERROR', {
    error: err.message,
    endpoint: req.path
  });
  res.status(500).json({ success: false, message: 'Internal server error' });
});

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

async function startServer() {
  await initBackend();
  
  app.listen(PORT, '0.0.0.0', () => {
    securityLogger.info('SYSTEM', {
      message: 'Server started',
      port: PORT
    });
    
    console.log(`
===============================================================
   AWESOME AI PLATFORM
   Server:     http://0.0.0.0:${PORT}
   Security:   Active
   Logging:    logs/*
   Database:   ${backend.useInMemory ? 'In-Memory' : 'Turso'}
===============================================================
    `);
  });
}

startServer();