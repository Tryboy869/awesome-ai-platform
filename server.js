// server.js - AWESOME AI PLATFORM - Backend Logic
import { createClient } from '@libsql/client';
import crypto from 'crypto';

// ============================================================================
// CONFIGURATION
// ============================================================================

const TURSO_DB_URL = process.env.TURSO_DB_URL;
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN;
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
const ALGORITHM = 'aes-256-gcm';

// ============================================================================
// ENCRYPTION UTILITIES
// ============================================================================

function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, Buffer.from(ENCRYPTION_KEY, 'hex'), iv);
  
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  const authTag = cipher.getAuthTag();
  
  return {
    encrypted,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex')
  };
}

function decrypt(encrypted, iv, authTag) {
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    Buffer.from(ENCRYPTION_KEY, 'hex'),
    Buffer.from(iv, 'hex')
  );
  
  decipher.setAuthTag(Buffer.from(authTag, 'hex'));
  
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
}

// ============================================================================
// DATABASE SERVICE
// ============================================================================

class DatabaseService {
  constructor() {
    this.useInMemory = false;
    this.memoryStore = {
      users: new Map(),
      repos: new Map(),
      prs: new Map(),
      patterns: new Map()
    };
  }
  
  async init() {
    if (!TURSO_DB_URL || !TURSO_AUTH_TOKEN) {
      console.log('⚠️  No Turso credentials - Using in-memory database');
      this.useInMemory = true;
      return;
    }
    
    try {
      this.client = createClient({
        url: TURSO_DB_URL,
        authToken: TURSO_AUTH_TOKEN
      });
      
      await this.createTables();
      console.log('✅ Database connected (Turso)');
    } catch (error) {
      console.error('❌ Database connection failed:', error.message);
      console.log('⚠️  Falling back to in-memory database');
      this.useInMemory = true;
    }
  }
  
  async createTables() {
    if (this.useInMemory) return;
    
    const tables = [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        github_username TEXT UNIQUE NOT NULL,
        github_token_encrypted TEXT NOT NULL,
        github_token_iv TEXT NOT NULL,
        github_token_auth_tag TEXT NOT NULL,
        ai_provider TEXT,
        ai_api_key_encrypted TEXT,
        ai_api_key_iv TEXT,
        ai_api_key_auth_tag TEXT,
        ai_model TEXT,
        credits_used INTEGER DEFAULT 0,
        credits_limit INTEGER DEFAULT 3,
        is_admin INTEGER DEFAULT 0,
        created_at INTEGER,
        updated_at INTEGER
      )`,
      
      `CREATE TABLE IF NOT EXISTS repos (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        github_repo_url TEXT NOT NULL,
        repo_name TEXT,
        score INTEGER DEFAULT 0,
        optimized INTEGER DEFAULT 0,
        created_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )`,
      
      `CREATE TABLE IF NOT EXISTS prs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        repo_id TEXT NOT NULL,
        awesome_list TEXT NOT NULL,
        pr_url TEXT,
        status TEXT DEFAULT 'pending',
        attempts INTEGER DEFAULT 1,
        credits_consumed INTEGER DEFAULT 0,
        original_content TEXT,
        created_at INTEGER,
        merged_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (repo_id) REFERENCES repos(id)
      )`,
      
      `CREATE TABLE IF NOT EXISTS patterns (
        id TEXT PRIMARY KEY,
        awesome_list TEXT NOT NULL,
        pattern_type TEXT DEFAULT 'generic',
        pattern_description TEXT NOT NULL,
        effectiveness_score REAL DEFAULT 0.5,
        times_used INTEGER DEFAULT 0,
        success_rate REAL DEFAULT 0,
        avg_merge_time INTEGER DEFAULT 0,
        metadata TEXT,
        created_at INTEGER,
        updated_at INTEGER
      )`
    ];
    
    for (const sql of tables) {
      await this.client.execute(sql);
    }
  }
  
  // User Operations
  async createUser(userData) {
    const id = `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    const { encrypted: tokenEnc, iv: tokenIv, authTag: tokenTag } = encrypt(userData.github_token);
    
    if (this.useInMemory) {
      this.memoryStore.users.set(id, {
        id,
        github_username: userData.github_username,
        github_token_encrypted: tokenEnc,
        github_token_iv: tokenIv,
        github_token_auth_tag: tokenTag,
        ai_provider: null,
        ai_api_key_encrypted: null,
        ai_api_key_iv: null,
        ai_api_key_auth_tag: null,
        ai_model: null,
        credits_used: 0,
        credits_limit: 3,
        is_admin: 0,
        created_at: Date.now(),
        updated_at: Date.now()
      });
      return { id, github_username: userData.github_username };
    }
    
    await this.client.execute(
      `INSERT INTO users (id, github_username, github_token_encrypted, github_token_iv, github_token_auth_tag, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, userData.github_username, tokenEnc, tokenIv, tokenTag, Date.now(), Date.now()]
    );
    
    return { id, github_username: userData.github_username };
  }
  
  async getUser(username) {
    if (this.useInMemory) {
      for (const user of this.memoryStore.users.values()) {
        if (user.github_username === username) {
          const decryptedToken = decrypt(user.github_token_encrypted, user.github_token_iv, user.github_token_auth_tag);
          let decryptedApiKey = null;
          
          if (user.ai_api_key_encrypted) {
            decryptedApiKey = decrypt(user.ai_api_key_encrypted, user.ai_api_key_iv, user.ai_api_key_auth_tag);
          }
          
          return {
            ...user,
            github_token: decryptedToken,
            ai_api_key: decryptedApiKey
          };
        }
      }
      return null;
    }
    
    const result = await this.client.execute(
      'SELECT * FROM users WHERE github_username = ?',
      [username]
    );
    
    if (result.rows.length === 0) return null;
    
    const user = result.rows[0];
    const decryptedToken = decrypt(user.github_token_encrypted, user.github_token_iv, user.github_token_auth_tag);
    let decryptedApiKey = null;
    
    if (user.ai_api_key_encrypted) {
      decryptedApiKey = decrypt(user.ai_api_key_encrypted, user.ai_api_key_iv, user.ai_api_key_auth_tag);
    }
    
    return {
      ...user,
      github_token: decryptedToken,
      ai_api_key: decryptedApiKey
    };
  }
  
  async updateUser(username, updates) {
    if (updates.ai_api_key) {
      const { encrypted, iv, authTag } = encrypt(updates.ai_api_key);
      updates.ai_api_key_encrypted = encrypted;
      updates.ai_api_key_iv = iv;
      updates.ai_api_key_auth_tag = authTag;
      delete updates.ai_api_key;
    }
    
    updates.updated_at = Date.now();
    
    if (this.useInMemory) {
      for (const [id, user] of this.memoryStore.users.entries()) {
        if (user.github_username === username) {
          this.memoryStore.users.set(id, { ...user, ...updates });
          return true;
        }
      }
      return false;
    }
    
    const setParts = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(updates), username];
    
    await this.client.execute(
      `UPDATE users SET ${setParts} WHERE github_username = ?`,
      values
    );
    
    return true;
  }
  
  // Repo Operations
  async createRepo(repoData) {
    const id = `repo_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.repos.set(id, {
        id,
        ...repoData,
        created_at: Date.now()
      });
      return { id };
    }
    
    await this.client.execute(
      `INSERT INTO repos (id, user_id, github_repo_url, repo_name, score, optimized, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, repoData.user_id, repoData.github_repo_url, repoData.repo_name, repoData.score || 0, repoData.optimized || 0, Date.now()]
    );
    
    return { id };
  }
  
  async getReposByUser(userId) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.repos.values()).filter(r => r.user_id === userId);
    }
    
    const result = await this.client.execute(
      'SELECT * FROM repos WHERE user_id = ? ORDER BY created_at DESC',
      [userId]
    );
    
    return result.rows;
  }
  
  // PR Operations
  async createPR(prData) {
    const id = `pr_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.prs.set(id, {
        id,
        ...prData,
        status: 'pending',
        attempts: 1,
        created_at: Date.now()
      });
      return { id };
    }
    
    await this.client.execute(
      `INSERT INTO prs (id, user_id, repo_id, awesome_list, pr_url, status, attempts, credits_consumed, original_content, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        prData.user_id,
        prData.repo_id,
        prData.awesome_list,
        prData.pr_url,
        'pending',
        1,
        prData.credits_consumed || 0,
        JSON.stringify(prData.original_content || {}),
        Date.now()
      ]
    );
    
    return { id };
  }
  
  async getPR(prId) {
    if (this.useInMemory) {
      return this.memoryStore.prs.get(prId);
    }
    
    const result = await this.client.execute(
      'SELECT * FROM prs WHERE id = ?',
      [prId]
    );
    
    if (result.rows.length === 0) return null;
    
    const pr = result.rows[0];
    if (pr.original_content) {
      try {
        pr.original_content = JSON.parse(pr.original_content);
      } catch (error) {
        pr.original_content = {};
      }
    }
    return pr;
  }
  
  async getPRsByUser(userId) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.prs.values()).filter(p => p.user_id === userId);
    }
    
    const result = await this.client.execute(
      'SELECT * FROM prs WHERE user_id = ? ORDER BY created_at DESC',
      [userId]
    );
    
    return result.rows.map(pr => {
      if (pr.original_content) {
        try {
          pr.original_content = JSON.parse(pr.original_content);
        } catch (error) {
          pr.original_content = {};
        }
      }
      return pr;
    });
  }
  
  async getActivePRs() {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.prs.values()).filter(p => p.status === 'pending');
    }
    
    try {
      const result = await this.client.execute(
        "SELECT * FROM prs WHERE status = 'pending'"
      );
      
      if (!result || !result.rows) {
        return [];
      }
      
      return result.rows.map(pr => {
        try {
          if (pr.original_content && typeof pr.original_content === 'string') {
            pr.original_content = JSON.parse(pr.original_content);
          } else if (!pr.original_content) {
            pr.original_content = {};
          }
        } catch (error) {
          console.error('Failed to parse original_content for PR:', pr.id, error.message);
          pr.original_content = {};
        }
        return pr;
      });
    } catch (error) {
      console.error('Failed to get active PRs:', error.message);
      return [];
    }
  }
  
  async updatePR(prId, updates) {
    if (this.useInMemory) {
      const pr = this.memoryStore.prs.get(prId);
      if (pr) {
        this.memoryStore.prs.set(prId, { ...pr, ...updates });
      }
      return true;
    }
    
    const setParts = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(updates), prId];
    
    await this.client.execute(
      `UPDATE prs SET ${setParts} WHERE id = ?`,
      values
    );
    
    return true;
  }
  
  // Pattern Operations
  async createPattern(patternData) {
    const id = `pattern_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.patterns.set(id, {
        id,
        ...patternData,
        created_at: Date.now(),
        updated_at: Date.now()
      });
      return { id };
    }
    
    await this.client.execute(
      `INSERT INTO patterns (id, awesome_list, pattern_type, pattern_description, effectiveness_score, times_used, success_rate, avg_merge_time, metadata, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        patternData.awesome_list,
        patternData.pattern_type || 'generic',
        patternData.pattern_description,
        patternData.effectiveness_score || 0.5,
        patternData.times_used || 0,
        patternData.success_rate || 0,
        patternData.avg_merge_time || 0,
        JSON.stringify(patternData.metadata || {}),
        Date.now(),
        Date.now()
      ]
    );
    
    return { id };
  }
  
  async getPatterns(awesomeList) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.patterns.values())
        .filter(p => p.awesome_list === awesomeList || p.pattern_type === 'generic')
        .sort((a, b) => b.effectiveness_score - a.effectiveness_score);
    }
    
    const result = await this.client.execute(
      `SELECT * FROM patterns WHERE awesome_list = ? OR pattern_type = 'generic' ORDER BY effectiveness_score DESC`,
      [awesomeList]
    );
    
    return result.rows.map(p => {
      if (p.metadata) {
        try {
          p.metadata = JSON.parse(p.metadata);
        } catch (error) {
          p.metadata = {};
        }
      }
      return p;
    });
  }
  
  async getAllPatterns() {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.patterns.values())
        .sort((a, b) => b.effectiveness_score - a.effectiveness_score);
    }
    
    const result = await this.client.execute(
      'SELECT * FROM patterns ORDER BY effectiveness_score DESC'
    );
    
    return result.rows.map(p => {
      if (p.metadata) {
        try {
          p.metadata = JSON.parse(p.metadata);
        } catch (error) {
          p.metadata = {};
        }
      }
      return p;
    });
  }
  
  async updatePattern(patternId, updates) {
    updates.updated_at = Date.now();
    
    if (updates.metadata) {
      updates.metadata = JSON.stringify(updates.metadata);
    }
    
    if (this.useInMemory) {
      const pattern = this.memoryStore.patterns.get(patternId);
      if (pattern) {
        this.memoryStore.patterns.set(patternId, { ...pattern, ...updates });
      }
      return true;
    }
    
    const setParts = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(updates), patternId];
    
    await this.client.execute(
      `UPDATE patterns SET ${setParts} WHERE id = ?`,
      values
    );
    
    return true;
  }
}

// ============================================================================
// GITHUB SERVICE
// ============================================================================

class GitHubService {
  constructor(userToken) {
    this.token = userToken;
    this.headers = {
      'Authorization': `Bearer ${this.token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }
  
  async validateToken() {
    try {
      const response = await fetch('https://api.github.com/user', {
        headers: this.headers
      });
      
      if (response.status === 401) {
        return { valid: false, error: 'Invalid token' };
      }
      
      const userData = await response.json();
      return { valid: true, username: userData.login, data: userData };
    } catch (error) {
      return { valid: false, error: error.message };
    }
  }
  
  async getUserRepos() {
    try {
      const response = await fetch('https://api.github.com/user/repos?sort=updated&per_page=100', {
        headers: this.headers
      });
      
      const repos = await response.json();
      
      return repos.map(repo => ({
        name: repo.name,
        full_name: repo.full_name,
        description: repo.description,
        html_url: repo.html_url,
        stars: repo.stargazers_count,
        language: repo.language,
        license: repo.license?.spdx_id,
        updated_at: repo.updated_at,
        owner: repo.owner.login
      }));
    } catch (error) {
      throw new Error(`Failed to fetch repos: ${error.message}`);
    }
  }
  
  async getRepoContent(owner, repo, path) {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
        headers: this.headers
      });
      
      if (response.status === 404) {
        return null;
      }
      
      const data = await response.json();
      
      if (data.content) {
        return Buffer.from(data.content, 'base64').toString('utf8');
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }
  
  async getWorkflowFiles(owner, repo) {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/.github/workflows`, {
        headers: this.headers
      });
      
      if (response.status === 404) {
        return [];
      }
      
      const files = await response.json();
      
      const workflows = [];
      for (const file of files) {
        if (file.name.endsWith('.yml') || file.name.endsWith('.yaml')) {
          const content = await this.getRepoContent(owner, repo, `.github/workflows/${file.name}`);
          if (content) {
            workflows.push({ name: file.name, content });
          }
        }
      }
      
      return workflows;
    } catch (error) {
      return [];
    }
  }
  
  async createBranch(owner, repo, branchName, fromBranch = 'main') {
    try {
      const refResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${fromBranch}`, {
        headers: this.headers
      });
      
      const refData = await refResponse.json();
      const sha = refData.object.sha;
      
      await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          ref: `refs/heads/${branchName}`,
          sha
        })
      });
      
      return true;
    } catch (error) {
      throw new Error(`Failed to create branch: ${error.message}`);
    }
  }
  
  async commitFile(owner, repo, branch, path, content, message) {
    try {
      const getResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`, {
        headers: this.headers
      });
      
      let sha = null;
      if (getResponse.status === 200) {
        const data = await getResponse.json();
        sha = data.sha;
      }
      
      const body = {
        message,
        content: Buffer.from(content).toString('base64'),
        branch
      };
      
      if (sha) {
        body.sha = sha;
      }
      
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
        method: 'PUT',
        headers: this.headers,
        body: JSON.stringify(body)
      });
      
      return await response.json();
    } catch (error) {
      throw new Error(`Failed to commit file: ${error.message}`);
    }
  }
  
  async createPR(owner, repo, title, body, head, base = 'main') {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          title,
          body,
          head,
          base
        })
      });
      
      const data = await response.json();
      return data;
    } catch (error) {
      throw new Error(`Failed to create PR: ${error.message}`);
    }
  }
  
  async getPR(prUrl) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/');
      
      const response = await fetch(apiUrl, {
        headers: this.headers
      });
      
      return await response.json();
    } catch (error) {
      throw new Error(`Failed to get PR: ${error.message}`);
    }
  }
  
  async getPRComments(prUrl) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/') + '/comments';
      
      const response = await fetch(apiUrl, {
        headers: this.headers
      });
      
      return await response.json();
    } catch (error) {
      return [];
    }
  }
  
  async replyToComment(prUrl, commentId, message) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/') + '/comments';
      
      await fetch(apiUrl, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          body: message,
          in_reply_to: commentId
        })
      });
      
      return true;
    } catch (error) {
      return false;
    }
  }
}

// ============================================================================
// AI SERVICE
// ============================================================================

class AIService {
  constructor(provider, apiKey, model) {
    this.provider = provider;
    this.apiKey = apiKey;
    this.model = model;
  }
  
  async complete(prompt) {
    switch (this.provider) {
      case 'openai':
        return await this.completeOpenAI(prompt);
      case 'claude':
        return await this.completeClaude(prompt);
      case 'gemini':
        return await this.completeGemini(prompt);
      case 'groq':
        return await this.completeGroq(prompt);
      case 'openrouter':
        return await this.completeOpenRouter(prompt);
      default:
        throw new Error(`Unsupported AI provider: ${this.provider}`);
    }
  }
  
  async completeOpenAI(prompt) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' }
      })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
  }
  
  async completeClaude(prompt) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    
    const data = await response.json();
    return data.content[0].text;
  }
  
  async completeGemini(prompt) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/${this.model}:generateContent?key=${this.apiKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });
    
    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  }
  
  async completeGroq(prompt) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
  }
  
  async completeOpenRouter(prompt) {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
  }
}

// ============================================================================
// AI RESPONSE PARSER
// ============================================================================

function parseAIResponse(text) {
  try {
    text = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No JSON object found in response');
    }
    
    let jsonStr = jsonMatch[0];
    
    jsonStr = jsonStr
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']');
    
    const parsed = JSON.parse(jsonStr);
    
    return parsed;
  } catch (error) {
    throw new Error(`AI response parsing failed: ${error.message}`);
  }
}

// ============================================================================
// BACKEND SERVICE (Main Logic)
// ============================================================================

export class BackendService {
  constructor() {
    this.db = new DatabaseService();
  }
  
  async init() {
    await this.db.init();
  }
  
  async healthCheck() {
    return {
      success: true,
      status: 'healthy',
      database: this.db.useInMemory ? 'in-memory' : 'turso',
      timestamp: Date.now()
    };
  }
  
  async validateGitHubToken(token) {
    const github = new GitHubService(token);
    return await github.validateToken();
  }
  
  async createOrGetUser(token) {
    const validation = await this.validateGitHubToken(token);
    
    if (!validation.valid) {
      console.error('GitHub token validation failed:', validation.error);
      throw new Error(validation.error || 'Invalid GitHub token');
    }
    
    if (!validation.username) {
      console.error('No username in validation result:', validation);
      throw new Error('GitHub username not found');
    }
    
    console.log('GitHub validation successful:', validation.username);
    
    const existingUser = await this.db.getUser(validation.username);
    
    if (existingUser) {
      console.log('User already exists:', validation.username);
      return existingUser;
    }
    
    console.log('Creating new user:', validation.username);
    
    const newUser = await this.db.createUser({
      github_username: validation.username,
      github_token: token
    });
    
    return await this.db.getUser(validation.username);
  }
  
  async updateAIConfig(username, config) {
    await this.db.updateUser(username, {
      ai_provider: config.provider,
      ai_api_key: config.apiKey,
      ai_model: config.model
    });
    
    return { success: true };
  }
  
  async getUserRepos(username) {
    const user = await this.db.getUser(username);
    if (!user) throw new Error('User not found');
    
    const github = new GitHubService(user.github_token);
    const repos = await github.getUserRepos();
    
    return { success: true, repos };
  }
  
  async analyzeRepo(username, repoUrl, awesomeList) {
    const user = await this.db.getUser(username);
    if (!user || !user.ai_api_key) {
      throw new Error('AI provider not configured');
    }
    
    const [owner, repoName] = repoUrl.split('/').slice(-2);
    
    const github = new GitHubService(user.github_token);
    
    const readme = await github.getRepoContent(owner, repoName, 'README.md');
    const license = await github.getRepoContent(owner, repoName, 'LICENSE');
    const contributing = await github.getRepoContent(owner, repoName, 'CONTRIBUTING.md');
    const workflows = await github.getWorkflowFiles(owner, repoName);
    
    const patterns = await this.db.getPatterns(awesomeList);
    
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);
    
    const prompt = `
MISSION: Analyze repository for awesome list submission readiness.

REPOSITORY INFO:
- URL: ${repoUrl}
- Target Awesome List: ${awesomeList}

README.md:
${readme || 'Not found'}

LICENSE:
${license ? 'Present' : 'Missing'}

CONTRIBUTING.md:
${contributing ? 'Present' : 'Missing'}

GITHUB ACTIONS:
${workflows.length > 0 ? workflows.map(w => `${w.name}:\n${w.content}`).join('\n\n') : 'None'}

LEARNED PATTERNS (from previous successes):
${patterns.map(p => `- ${p.pattern_description} (success rate: ${(p.success_rate * 100).toFixed(0)}%)`).join('\n')}

SCORING FACTORS:
- README quality (20 points)
- License present (15 points)
- Stars count (15 points)
- Maintenance recent (15 points)
- Documentation (15 points)
- Usage examples (10 points)
- Badges present (10 points)

TASK:
1. Calculate overall score (0-100)
2. Identify gaps/issues
3. Return ONLY valid JSON

REQUIRED JSON STRUCTURE:
{
  "score": <number 0-100>,
  "gaps": [
    {
      "type": "README|LICENSE|MAINTENANCE|DOCUMENTATION|BADGES|EXAMPLES",
      "severity": "high|medium|low",
      "message": "Description of the issue"
    }
  ],
  "analysis": {
    "readme_score": <number>,
    "license_score": <number>,
    "maintenance_score": <number>,
    "documentation_score": <number>,
    "examples_score": <number>,
    "badges_score": <number>
  }
}

CRITICAL: Return ONLY the JSON object, no markdown fences, no explanations.
`;
    
    const response = await ai.complete(prompt);
    const analysis = parseAIResponse(response);
    
    await this.db.createRepo({
      user_id: user.id,
      github_repo_url: repoUrl,
      repo_name: repoName,
      score: analysis.score
    });
    
    return {
      success: true,
      ...analysis
    };
  }
  
  async optimizeRepo(username, repoUrl, awesomeList) {
    const user = await this.db.getUser(username);
    if (!user || !user.ai_api_key) {
      throw new Error('AI provider not configured');
    }
    
    const [owner, repoName] = repoUrl.split('/').slice(-2);
    
    const github = new GitHubService(user.github_token);
    
    const readme = await github.getRepoContent(owner, repoName, 'README.md');
    const license = await github.getRepoContent(owner, repoName, 'LICENSE');
    const workflows = await github.getWorkflowFiles(owner, repoName);
    
    const awesomeReadme = await this.fetchAwesomeListReadme(awesomeList);
    const awesomeContributing = await this.fetchAwesomeListContributing(awesomeList);
    const successfulPRs = await this.fetchSuccessfulPRs(awesomeList);
    
    const patterns = await this.db.getPatterns(awesomeList);
    
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);
    
    const prompt = `
MISSION: Optimize repository for ${awesomeList} submission.

CURRENT REPOSITORY:
- URL: ${repoUrl}
- Name: ${repoName}

CURRENT README.md:
${readme || 'Not found'}

CURRENT LICENSE:
${license || 'Not found'}

AWESOME LIST REQUIREMENTS:
${awesomeReadme}

CONTRIBUTING GUIDELINES:
${awesomeContributing}

GITHUB ACTIONS (CRITICAL - follow these rules exactly):
${workflows.map(w => `${w.name}:\n${w.content}`).join('\n\n')}

SUCCESSFUL PR EXAMPLES (recently merged):
${successfulPRs}

LEARNED PATTERNS (proven to work):
${patterns.map(p => `- ${p.pattern_description} (effectiveness: ${(p.effectiveness_score * 100).toFixed(0)}%)`).join('\n')}

TASK:
Generate complete optimizations including:
1. Full README.md with awesome badge: [![Awesome](https://awesome.re/badge.svg)](https://awesome.re)
2. Correct LICENSE if missing
3. GitHub badges (stars, license, CI)
4. Usage examples (2-3 code snippets)
5. PR title and description optimized for acceptance

REQUIRED JSON STRUCTURE:
{
  "score": <predicted score after optimization>,
  "gaps": [<remaining gaps if any>],
  "optimizations": {
    "readme": "<complete optimized README.md content with awesome badge at top>",
    "license": "MIT|Apache-2.0|GPL-3.0|null",
    "addAwesomeBadge": true,
    "badges": ["stars", "license", "ci"],
    "examples": ["code example 1", "code example 2"],
    "category": "<category in awesome list>",
    "prTitle": "<optimized PR title>",
    "prDescription": "<detailed PR description>"
  },
  "reasoning": "Why these changes will be accepted"
}

CRITICAL RULES:
- Return ONLY valid JSON
- NO markdown code fences
- README must start with awesome badge
- Follow GitHub Actions rules exactly
- Include all sections: Installation, Usage, Examples, License

START JSON NOW:
`;
    
    const response = await ai.complete(prompt);
    const optimization = parseAIResponse(response);
    
    return {
      success: true,
      ...optimization
    };
  }
  
  async submitPR(username, repoUrl, awesomeList, optimizations) {
    const user = await this.db.getUser(username);
    if (!user) throw new Error('User not found');
    
    const isRetry = false;
    let creditsConsumed = 0;
    
    if (isRetry) {
      if (user.credits_used >= user.credits_limit) {
        throw new Error('Credit limit exceeded');
      }
      creditsConsumed = 1;
    }
    
    const [owner, repoName] = repoUrl.split('/').slice(-2);
    const branchName = `awesome-optimization-${Date.now()}`;
    
    const github = new GitHubService(user.github_token);
    
    await github.createBranch(owner, repoName, branchName);
    
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const commitMessage = 'optimize: prepare for awesome list submission';
    
    await github.commitFile(
      owner,
      repoName,
      branchName,
      'README.md',
      optimizations.readme,
      commitMessage
    );
    
    if (optimizations.license && optimizations.license !== 'null') {
      const licenseContent = this.getLicenseTemplate(optimizations.license, owner);
      await github.commitFile(
        owner,
        repoName,
        branchName,
        'LICENSE',
        licenseContent,
        commitMessage
      );
    }
    
    await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));
    
    const [awesomeOwner, awesomeRepo] = this.getAwesomeListRepo(awesomeList);
    
    const pr = await github.createPR(
      awesomeOwner,
      awesomeRepo,
      optimizations.prTitle,
      optimizations.prDescription,
      `${owner}:${branchName}`,
      'main'
    );
    
    const prRecord = await this.db.createPR({
      user_id: user.id,
      repo_id: repoName,
      awesome_list: awesomeList,
      pr_url: pr.html_url,
      credits_consumed: creditsConsumed,
      original_content: {
        optimizations,
        repoUrl
      }
    });
    
    if (creditsConsumed > 0) {
      await this.db.updateUser(username, {
        credits_used: user.credits_used + creditsConsumed
      });
    }
    
    return {
      success: true,
      pr_url: pr.html_url,
      pr_id: prRecord.id,
      credits_consumed: creditsConsumed
    };
  }
  
  async getPRStatus(username, prId) {
    const pr = await this.db.getPR(prId);
    if (!pr) throw new Error('PR not found');
    
    const user = await this.db.getUser(username);
    const github = new GitHubService(user.github_token);
    
    const prData = await github.getPR(pr.pr_url);
    
    return {
      success: true,
      status: pr.status,
      pr_url: pr.pr_url,
      state: prData.state,
      merged: prData.merged,
      attempts: pr.attempts
    };
  }
  
  async getActivePRsForMonitoring() {
    return await this.db.getActivePRs();
  }
  
  async checkPRAndAutoCorrect(prId) {
    const pr = await this.db.getPR(prId);
    if (!pr) return { success: false, error: 'PR not found' };
    
    const user = await this.db.getUser(pr.user_id);
    const github = new GitHubService(user.github_token);
    
    const prData = await github.getPR(pr.pr_url);
    
    if (prData.merged) {
      await this.db.updatePR(prId, {
        status: 'merged',
        merged_at: Date.now()
      });
      
      await this.learnFromSuccess(pr, prData);
      
      return {
        success: true,
        action: 'merged',
        message: 'PR successfully merged'
      };
    }
    
    if (prData.state === 'closed' && !prData.merged) {
      await this.db.updatePR(prId, {
        status: 'rejected'
      });
      
      return {
        success: true,
        action: 'rejected',
        message: 'PR was closed without merging'
      };
    }
    
    const comments = await github.getPRComments(pr.pr_url);
    
    const newComments = comments.filter(c => 
      new Date(c.created_at) > new Date(pr.created_at)
    );
    
    if (newComments.length > 0 && pr.attempts < 3) {
      const feedback = this.extractFeedback(newComments[newComments.length - 1].body);
      
      if (feedback.requiresCorrection) {
        const correction = await this.generateCorrection(user, pr, feedback);
        
        await this.applyCorrection(github, pr, correction);
        
        await this.db.updatePR(prId, {
          attempts: pr.attempts + 1
        });
        
        return {
          success: true,
          action: 'auto_corrected',
          attempt: pr.attempts + 1,
          message: 'Auto-correction applied'
        };
      }
    }
    
    if (pr.attempts >= 3 && prData.state === 'open') {
      await this.db.updatePR(prId, {
        status: 'rejected'
      });
      
      return {
        success: true,
        action: 'max_attempts',
        message: 'Max attempts reached, PR marked as rejected'
      };
    }
    
    return {
      success: true,
      action: 'no_change',
      message: 'PR still under review'
    };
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
      },
      DUPLICATE: {
        regex: /already exists|similar project|duplicate/i,
        requiresCorrection: false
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
  
  async generateCorrection(user, pr, feedback) {
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);
    
    const prompt = `
CONTEXT:
You submitted a PR to ${pr.awesome_list} but received feedback that requires correction.

ORIGINAL PR DATA:
${JSON.stringify(pr.original_content, null, 2)}

MAINTAINER FEEDBACK:
Type: ${feedback.type}
Message: "${feedback.message}"

TASK:
Generate a correction that addresses the feedback precisely.

RETURN JSON:
{
  "changes": {
    "readme": "<corrected README.md if needed>",
    "commitMessage": "fix: address maintainer feedback",
    "responseMessage": "Thank you for the feedback! I've updated..."
  },
  "reasoning": "Why this addresses the feedback"
}

CRITICAL: Return ONLY JSON, no markdown.
`;
    
    const response = await ai.complete(prompt);
    return parseAIResponse(response);
  }
  
  async applyCorrection(github, pr, correction) {
    const [owner, repoName] = pr.original_content.repoUrl.split('/').slice(-2);
    const branchName = pr.pr_url.split('/').pop().split('-').slice(-3).join('-');
    
    if (correction.changes.readme) {
      await github.commitFile(
        owner,
        repoName,
        branchName,
        'README.md',
        correction.changes.readme,
        correction.changes.commitMessage
      );
    }
    
    return true;
  }
  
  async learnFromSuccess(pr, prData) {
    const mergeTime = Date.now() - pr.created_at;
    
    const pattern = {
      awesome_list: pr.awesome_list,
      pattern_type: 'success',
      pattern_description: `Successful pattern for ${pr.awesome_list}`,
      effectiveness_score: 1.0,
      times_used: 1,
      success_rate: 1.0,
      avg_merge_time: mergeTime,
      metadata: {
        readme_structure: pr.original_content.optimizations.readme.substring(0, 500),
        pr_title_format: pr.original_content.optimizations.prTitle,
        merge_duration: mergeTime
      }
    };
    
    await this.db.createPattern(pattern);
    
    return true;
  }
  
  async getPublicPatterns() {
    const patterns = await this.db.getAllPatterns();
    
    const topPatterns = patterns
      .filter(p => p.times_used >= 5)
      .sort((a, b) => b.effectiveness_score - a.effectiveness_score)
      .slice(0, 10);
    
    const totalPRs = await this.db.getActivePRs();
    
    return {
      success: true,
      stats: {
        total_patterns: patterns.length,
        top_patterns: topPatterns.length,
        active_prs: totalPRs.length
      },
      top_patterns: topPatterns.map(p => ({
        awesome_list: p.awesome_list,
        description: p.pattern_description,
        effectiveness: (p.effectiveness_score * 100).toFixed(0) + '%',
        times_used: p.times_used,
        success_rate: (p.success_rate * 100).toFixed(0) + '%'
      }))
    };
  }
  
  async fetchAwesomeListReadme(awesomeList) {
    try {
      const [owner, repo] = this.getAwesomeListRepo(awesomeList);
      const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/main/README.md`);
      return await response.text();
    } catch (error) {
      return 'Guidelines not available';
    }
  }
  
  async fetchAwesomeListContributing(awesomeList) {
    try {
      const [owner, repo] = this.getAwesomeListRepo(awesomeList);
      const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/main/CONTRIBUTING.md`);
      return await response.text();
    } catch (error) {
      return 'Contributing guidelines not available';
    }
  }
  
  async fetchSuccessfulPRs(awesomeList) {
    try {
      const [owner, repo] = this.getAwesomeListRepo(awesomeList);
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls?state=closed&per_page=5`);
      const prs = await response.json();
      
      return prs
        .filter(pr => pr.merged_at)
        .map(pr => `Title: ${pr.title}\nDescription: ${pr.body?.substring(0, 200)}`)
        .join('\n\n');
    } catch (error) {
      return 'No examples available';
    }
  }
  
  getAwesomeListRepo(awesomeList) {
    const mapping = {
      'awesome-python': ['vinta', 'awesome-python'],
      'awesome-javascript': ['sorrycc', 'awesome-javascript'],
      'awesome-go': ['avelino', 'awesome-go'],
      'awesome-rust': ['rust-unofficial', 'awesome-rust'],
      'awesome-java': ['akullpp', 'awesome-java'],
      'awesome-react': ['enaqx', 'awesome-react'],
      'awesome-vue': ['vuejs', 'awesome-vue'],
      'awesome-nodejs': ['sindresorhus', 'awesome-nodejs'],
      'awesome-mcp-servers': ['punkpeye', 'awesome-mcp-servers'],
      'awesome-selfhosted': ['awesome-selfhosted', 'awesome-selfhosted'],
      'awesome-cli': ['agarrharr', 'awesome-cli-apps']
    };
    
    return mapping[awesomeList] || ['sindresorhus', awesomeList];
  }
  
  getLicenseTemplate(licenseType, owner) {
    const year = new Date().getFullYear();
    
    const templates = {
      'MIT': `MIT License

Copyright (c) ${year} ${owner}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
      
      'Apache-2.0': `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

Copyright ${year} ${owner}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.`,
      
      'GPL-3.0': `GNU GENERAL PUBLIC LICENSE
Version 3, 29 June 2007

Copyright (C) ${year} ${owner}

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License.`
    };
    
    return templates[licenseType] || templates['MIT'];
  }
}
    
    const patterns = await this.db.getPatterns(awesomeList);
    
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);
    
    const prompt = `
MISSION: Analyze repository for awesome list submission readiness.

REPOSITORY INFO:
- URL: ${repoUrl}
- Target Awesome List: ${awesomeList}

README.md:
${readme || 'Not found'}

LICENSE:
${license ? 'Present' : 'Missing'}

CONTRIBUTING.md:
${contributing ? 'Present' : 'Missing'}

GITHUB ACTIONS:
${workflows.length > 0 ? workflows.map(w => `${w.name}:\n${w.content}`).join('\n\n') : '// server.js - AWESOME AI PLATFORM - Backend Logic (SIMPLIFIED - NO ENCRYPTION)
import { createClient } from '@libsql/client';

// ============================================================================
// CONFIGURATION
// ============================================================================

const TURSO_DB_URL = process.env.TURSO_DB_URL;
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN;

// ============================================================================
// DATABASE SERVICE (WITHOUT ENCRYPTION)
// ============================================================================

class DatabaseService {
  constructor() {
    this.useInMemory = false;
    this.memoryStore = {
      users: new Map(),
      repos: new Map(),
      prs: new Map(),
      patterns: new Map()
    };
  }
  
  async init() {
    if (!TURSO_DB_URL || !TURSO_AUTH_TOKEN) {
      console.log('⚠️  No Turso credentials - Using in-memory database');
      this.useInMemory = true;
      return;
    }
    
    try {
      this.client = createClient({
        url: TURSO_DB_URL,
        authToken: TURSO_AUTH_TOKEN
      });
      
      await this.createTables();
      console.log('✅ Database connected (Turso)');
    } catch (error) {
      console.error('❌ Database connection failed:', error.message);
      console.log('⚠️  Falling back to in-memory database');
      this.useInMemory = true;
    }
  }
  
  async createTables() {
    if (this.useInMemory) return;
    
    const tables = [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        github_username TEXT UNIQUE NOT NULL,
        github_token TEXT NOT NULL,
        ai_provider TEXT,
        ai_api_key TEXT,
        ai_model TEXT,
        credits_used INTEGER DEFAULT 0,
        credits_limit INTEGER DEFAULT 3,
        is_admin INTEGER DEFAULT 0,
        created_at INTEGER,
        updated_at INTEGER
      )`,
      
      `CREATE TABLE IF NOT EXISTS repos (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        github_repo_url TEXT NOT NULL,
        repo_name TEXT,
        score INTEGER DEFAULT 0,
        optimized INTEGER DEFAULT 0,
        created_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )`,
      
      `CREATE TABLE IF NOT EXISTS prs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        repo_id TEXT NOT NULL,
        awesome_list TEXT NOT NULL,
        pr_url TEXT,
        status TEXT DEFAULT 'pending',
        attempts INTEGER DEFAULT 1,
        credits_consumed INTEGER DEFAULT 0,
        original_content TEXT,
        created_at INTEGER,
        merged_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (repo_id) REFERENCES repos(id)
      )`,
      
      `CREATE TABLE IF NOT EXISTS patterns (
        id TEXT PRIMARY KEY,
        awesome_list TEXT NOT NULL,
        pattern_type TEXT DEFAULT 'generic',
        pattern_description TEXT NOT NULL,
        effectiveness_score REAL DEFAULT 0.5,
        times_used INTEGER DEFAULT 0,
        success_rate REAL DEFAULT 0,
        avg_merge_time INTEGER DEFAULT 0,
        metadata TEXT,
        created_at INTEGER,
        updated_at INTEGER
      )`
    ];
    
    for (const sql of tables) {
      await this.client.execute(sql);
    }
  }
  
  // User Operations (NO ENCRYPTION)
  async createUser(userData) {
    const id = `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.users.set(id, {
        id,
        github_username: userData.github_username,
        github_token: userData.github_token,
        ai_provider: null,
        ai_api_key: null,
        ai_model: null,
        credits_used: 0,
        credits_limit: 3,
        is_admin: 0,
        created_at: Date.now(),
        updated_at: Date.now()
      });
      return { id, github_username: userData.github_username };
    }
    
    await this.client.execute({
      sql: `INSERT INTO users (id, github_username, github_token, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)`,
      args: [id, userData.github_username, userData.github_token, Date.now(), Date.now()]
    });
    
    return { id, github_username: userData.github_username };
  }
  
  async getUser(username) {
    if (this.useInMemory) {
      for (const user of this.memoryStore.users.values()) {
        if (user.github_username === username) {
          return user;
        }
      }
      return null;
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM users WHERE github_username = ?',
      args: [username]
    });
    
    if (result.rows.length === 0) return null;
    
    return result.rows[0];
  }
  
  async updateUser(username, updates) {
    updates.updated_at = Date.now();
    
    if (this.useInMemory) {
      for (const [id, user] of this.memoryStore.users.entries()) {
        if (user.github_username === username) {
          this.memoryStore.users.set(id, { ...user, ...updates });
          return true;
        }
      }
      return false;
    }
    
    const setParts = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(updates), username];
    
    await this.client.execute({
      sql: `UPDATE users SET ${setParts} WHERE github_username = ?`,
      args: values
    });
    
    return true;
  }
  
  // Repo Operations
  async createRepo(repoData) {
    const id = `repo_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.repos.set(id, {
        id,
        ...repoData,
        created_at: Date.now()
      });
      return { id };
    }
    
    await this.client.execute({
      sql: `INSERT INTO repos (id, user_id, github_repo_url, repo_name, score, optimized, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [id, repoData.user_id, repoData.github_repo_url, repoData.repo_name, repoData.score || 0, repoData.optimized || 0, Date.now()]
    });
    
    return { id };
  }
  
  async getReposByUser(userId) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.repos.values()).filter(r => r.user_id === userId);
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM repos WHERE user_id = ? ORDER BY created_at DESC',
      args: [userId]
    });
    
    return result.rows;
  }
  
  // PR Operations
  async createPR(prData) {
    const id = `pr_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.prs.set(id, {
        id,
        ...prData,
        status: 'pending',
        attempts: 1,
        created_at: Date.now()
      });
      return { id };
    }
    
    await this.client.execute({
      sql: `INSERT INTO prs (id, user_id, repo_id, awesome_list, pr_url, status, attempts, credits_consumed, original_content, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        prData.user_id,
        prData.repo_id,
        prData.awesome_list,
        prData.pr_url,
        'pending',
        1,
        prData.credits_consumed || 0,
        JSON.stringify(prData.original_content || {}),
        Date.now()
      ]
    });
    
    return { id };
  }
  
  async getPR(prId) {
    if (this.useInMemory) {
      return this.memoryStore.prs.get(prId);
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM prs WHERE id = ?',
      args: [prId]
    });
    
    if (result.rows.length === 0) return null;
    
    const pr = result.rows[0];
    if (pr.original_content) {
      try {
        pr.original_content = JSON.parse(pr.original_content);
      } catch (error) {
        pr.original_content = {};
      }
    }
    return pr;
  }
  
  async getPRsByUser(userId) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.prs.values()).filter(p => p.user_id === userId);
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM prs WHERE user_id = ? ORDER BY created_at DESC',
      args: [userId]
    });
    
    return result.rows.map(pr => {
      if (pr.original_content) {
        try {
          pr.original_content = JSON.parse(pr.original_content);
        } catch (error) {
          pr.original_content = {};
        }
      }
      return pr;
    });
  }
  
  async getActivePRs() {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.prs.values()).filter(p => p.status === 'pending');
    }
    
    try {
      const result = await this.client.execute({
        sql: "SELECT * FROM prs WHERE status = 'pending'"
      });
      
      if (!result || !result.rows) {
        return [];
      }
      
      return result.rows.map(pr => {
        try {
          if (pr.original_content && typeof pr.original_content === 'string') {
            pr.original_content = JSON.parse(pr.original_content);
          } else if (!pr.original_content) {
            pr.original_content = {};
          }
        } catch (error) {
          console.error('Failed to parse original_content for PR:', pr.id, error.message);
          pr.original_content = {};
        }
        return pr;
      });
    } catch (error) {
      console.error('Failed to get active PRs:', error.message);
      return [];
    }
  }
  
  async updatePR(prId, updates) {
    if (this.useInMemory) {
      const pr = this.memoryStore.prs.get(prId);
      if (pr) {
        this.memoryStore.prs.set(prId, { ...pr, ...updates });
      }
      return true;
    }
    
    const setParts = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(updates), prId];
    
    await this.client.execute({
      sql: `UPDATE prs SET ${setParts} WHERE id = ?`,
      args: values
    });
    
    return true;
  }
  
  // Pattern Operations
  async createPattern(patternData) {
    const id = `pattern_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.patterns.set(id, {
        id,
        ...patternData,
        created_at: Date.now(),
        updated_at: Date.now()
      });
      return { id };
    }
    
    await this.client.execute({
      sql: `INSERT INTO patterns (id, awesome_list, pattern_type, pattern_description, effectiveness_score, times_used, success_rate, avg_merge_time, metadata, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        patternData.awesome_list,
        patternData.pattern_type || 'generic',
        patternData.pattern_description,
        patternData.effectiveness_score || 0.5,
        patternData.times_used || 0,
        patternData.success_rate || 0,
        patternData.avg_merge_time || 0,
        JSON.stringify(patternData.metadata || {}),
        Date.now(),
        Date.now()
      ]
    });
    
    return { id };
  }
  
  async getPatterns(awesomeList) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.patterns.values())
        .filter(p => p.awesome_list === awesomeList || p.pattern_type === 'generic')
        .sort((a, b) => b.effectiveness_score - a.effectiveness_score);
    }
    
    const result = await this.client.execute({
      sql: `SELECT * FROM patterns WHERE awesome_list = ? OR pattern_type = 'generic' ORDER BY effectiveness_score DESC`,
      args: [awesomeList]
    });
    
    return result.rows.map(p => {
      if (p.metadata) {
        try {
          p.metadata = JSON.parse(p.metadata);
        } catch (error) {
          p.metadata = {};
        }
      }
      return p;
    });
  }
  
  async getAllPatterns() {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.patterns.values())
        .sort((a, b) => b.effectiveness_score - a.effectiveness_score);
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM patterns ORDER BY effectiveness_score DESC'
    });
    
    return result.rows.map(p => {
      if (p.metadata) {
        try {
          p.metadata = JSON.parse(p.metadata);
        } catch (error) {
          p.metadata = {};
        }
      }
      return p;
    });
  }
  
  async updatePattern(patternId, updates) {
    updates.updated_at = Date.now();
    
    if (updates.metadata) {
      updates.metadata = JSON.stringify(updates.metadata);
    }
    
    if (this.useInMemory) {
      const pattern = this.memoryStore.patterns.get(patternId);
      if (pattern) {
        this.memoryStore.patterns.set(patternId, { ...pattern, ...updates });
      }
      return true;
    }
    
    const setParts = Object.keys(updates).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(updates), patternId];
    
    await this.client.execute({
      sql: `UPDATE patterns SET ${setParts} WHERE id = ?`,
      args: values
    });
    
    return true;
  }
}

// ============================================================================
// GITHUB SERVICE
// ============================================================================

class GitHubService {
  constructor(userToken) {
    this.token = userToken;
    this.headers = {
      'Authorization': `Bearer ${this.token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Awesome-AI-Platform'
    };
  }
  
  async validateToken() {
    try {
      const response = await fetch('https://api.github.com/user', {
        headers: this.headers
      });
      
      if (response.status === 401) {
        return { valid: false, error: 'Invalid token' };
      }
      
      if (!response.ok) {
        return { valid: false, error: `GitHub API error: ${response.status}` };
      }
      
      const userData = await response.json();
      
      const username = userData.login || userData.username || userData.name;
      
      if (!username) {
        console.error('GitHub user data:', JSON.stringify(userData, null, 2));
        return { valid: false, error: 'GitHub username not found in response' };
      }
      
      console.log('✅ GitHub validation successful:', username);
      
      return { 
        valid: true, 
        username: username, 
        data: userData 
      };
    } catch (error) {
      console.error('GitHub validation error:', error);
      return { valid: false, error: error.message };
    }
  }
  
  async getUserRepos() {
    try {
      const response = await fetch('https://api.github.com/user/repos?sort=updated&per_page=100', {
        headers: this.headers
      });
      
      const repos = await response.json();
      
      return repos.map(repo => ({
        name: repo.name,
        full_name: repo.full_name,
        description: repo.description,
        html_url: repo.html_url,
        stars: repo.stargazers_count,
        language: repo.language,
        license: repo.license?.spdx_id,
        updated_at: repo.updated_at,
        owner: repo.owner.login
      }));
    } catch (error) {
      throw new Error(`Failed to fetch repos: ${error.message}`);
    }
  }
  
  async getRepoContent(owner, repo, path) {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
        headers: this.headers
      });
      
      if (response.status === 404) {
        return null;
      }
      
      const data = await response.json();
      
      if (data.content) {
        return Buffer.from(data.content, 'base64').toString('utf8');
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }
  
  async getWorkflowFiles(owner, repo) {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/.github/workflows`, {
        headers: this.headers
      });
      
      if (response.status === 404) {
        return [];
      }
      
      const files = await response.json();
      
      const workflows = [];
      for (const file of files) {
        if (file.name.endsWith('.yml') || file.name.endsWith('.yaml')) {
          const content = await this.getRepoContent(owner, repo, `.github/workflows/${file.name}`);
          if (content) {
            workflows.push({ name: file.name, content });
          }
        }
      }
      
      return workflows;
    } catch (error) {
      return [];
    }
  }
  
  async createBranch(owner, repo, branchName, fromBranch = 'main') {
    try {
      const refResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${fromBranch}`, {
        headers: this.headers
      });
      
      const refData = await refResponse.json();
      const sha = refData.object.sha;
      
      await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          ref: `refs/heads/${branchName}`,
          sha
        })
      });
      
      return true;
    } catch (error) {
      throw new Error(`Failed to create branch: ${error.message}`);
    }
  }
  
  async commitFile(owner, repo, branch, path, content, message) {
    try {
      const getResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`, {
        headers: this.headers
      });
      
      let sha = null;
      if (getResponse.status === 200) {
        const data = await getResponse.json();
        sha = data.sha;
      }
      
      const body = {
        message,
        content: Buffer.from(content).toString('base64'),
        branch
      };
      
      if (sha) {
        body.sha = sha;
      }
      
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
        method: 'PUT',
        headers: this.headers,
        body: JSON.stringify(body)
      });
      
      return await response.json();
    } catch (error) {
      throw new Error(`Failed to commit file: ${error.message}`);
    }
  }
  
  async createPR(owner, repo, title, body, head, base = 'main') {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          title,
          body,
          head,
          base
        })
      });
      
      const data = await response.json();
      return data;
    } catch (error) {
      throw new Error(`Failed to create PR: ${error.message}`);
    }
  }
  
  async getPR(prUrl) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/');
      
      const response = await fetch(apiUrl, {
        headers: this.headers
      });
      
      return await response.json();
    } catch (error) {
      throw new Error(`Failed to get PR: ${error.message}`);
    }
  }
  
  async getPRComments(prUrl) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/') + '/comments';
      
      const response = await fetch(apiUrl, {
        headers: this.headers
      });
      
      return await response.json();
    } catch (error) {
      return [];
    }
  }
  
  async replyToComment(prUrl, commentId, message) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/') + '/comments';
      
      await fetch(apiUrl, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          body: message,
          in_reply_to: commentId
        })
      });
      
      return true;
    } catch (error) {
      return false;
    }
  }
}

// ============================================================================
// AI SERVICE
// ============================================================================

class AIService {
  constructor(provider, apiKey, model) {
    this.provider = provider;
    this.apiKey = apiKey;
    this.model = model;
  }
  
  async complete(prompt) {
    switch (this.provider) {
      case 'openai':
        return await this.completeOpenAI(prompt);
      case 'claude':
        return await this.completeClaude(prompt);
      case 'gemini':
        return await this.completeGemini(prompt);
      case 'groq':
        return await this.completeGroq(prompt);
      case 'openrouter':
        return await this.completeOpenRouter(prompt);
      default:
        throw new Error(`Unsupported AI provider: ${this.provider}`);
    }
  }
  
  async completeOpenAI(prompt) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' }
      })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
  }
  
  async completeClaude(prompt) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    
    const data = await response.json();
    return data.content[0].text;
  }
  
  async completeGemini(prompt) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/${this.model}:generateContent?key=${this.apiKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });
    
    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  }
  
  async completeGroq(prompt) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
  }
  
  async completeOpenRouter(prompt) {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    
    const data = await response.json();
    return data.choices[0].message.content;
  }
}

// ============================================================================
// AI RESPONSE PARSER
// ============================================================================

function parseAIResponse(text) {
  try {
    text = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No JSON object found in response');
    }
    
    let jsonStr = jsonMatch[0];
    
    jsonStr = jsonStr
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']');
    
    const parsed = JSON.parse(jsonStr);
    
    return parsed;
  } catch (error) {
    throw new Error(`AI response parsing failed: ${error.message}`);
  }
}

// ============================================================================
// BACKEND SERVICE (Main Logic)
// ============================================================================

export class BackendService {
  constructor() {
    this.db = new DatabaseService();
  }
  
  async init() {
    await this.db.init();
  }
  
  async healthCheck() {
    return {
      success: true,
      status: 'healthy',
      database: this.db.useInMemory ? 'in-memory' : 'turso',
      timestamp: Date.now()
    };
  }
  
  async validateGitHubToken(token) {
    const github = new GitHubService(token);
    return await github.validateToken();
  }
  
  async createOrGetUser(token) {
    const validation = await this.validateGitHubToken(token);
    
    if (!validation.valid) {
      console.error('GitHub token validation failed:', validation.error);
      throw new Error(validation.error || 'Invalid GitHub token');
    }
    
    if (!validation.username) {
      console.error('No username in validation result:', validation);
      throw new Error('GitHub username not found');
    }
    
    console.log('✅ GitHub validation successful:', validation.username);
    
    const existingUser = await this.db.getUser(validation.username);
    
    if (existingUser) {
      console.log('✅ User already exists:', validation.username);
      return existingUser;
    }
    
    console.log('✅ Creating new user:', validation.username);
    
    const newUser = await this.db.createUser({
      github_username: validation.username,
      github_token: token
    });
    
    return await this.db.getUser(validation.username);
  }
  
  async updateAIConfig(username, config) {
    await this.db.updateUser(username, {
      ai_provider: config.provider,
      ai_api_key: config.apiKey,
      ai_model: config.model
    });
    
    return { success: true };
  }
  
  async getUserRepos(username) {
    const user = await this.db.getUser(username);
    if (!user) throw new Error('User not found');
    
    const github = new GitHubService(user.github_token);
    const repos = await github.getUserRepos();
    
    return { success: true, repos };
  }
  
  async analyzeRepo(username, repoUrl, awesomeList) {
    const user = await this.db.getUser(username);
    if (!user || !user.ai_api_key) {
      throw new Error('AI provider not configured');
    }
    
    const [owner, repoName] = repoUrl.split('/').slice(-2);
    
    const github = new GitHubService(user.github_token);
    
    const readme = await github.getRepoContent(owner, repoName, 'README.md');
    const license = await github.getRepoContent(owner, repoName, 'LICENSE');
    const contributing = await github.getRepoContent(owner, repoName, 'CONTRIBUTING.md');
    const workflows = await github.get'}

LEARNED PATTERNS (from previous successes):
${patterns.map(p => `- ${p.pattern_description} (success rate: ${(p.success_rate * 100).toFixed(0)}%)`).join('\n')}

SCORING FACTORS:
- README quality (20 points)
- License present (15 points)
- Stars count (15 points)
- Maintenance recent (15 points)
- Documentation (15 points)
- Usage examples (10 points)
- Badges present (10 points)

TASK:
1. Calculate overall score (0-100)
2. Identify gaps/issues
3. Return ONLY valid JSON

REQUIRED JSON STRUCTURE:
{
  "score": <number 0-100>,
  "gaps": [
    {
      "type": "README|LICENSE|MAINTENANCE|DOCUMENTATION|BADGES|EXAMPLES",
      "severity": "high|medium|low",
      "message": "Description of the issue"
    }
  ],
  "analysis": {
    "readme_score": <number>,
    "license_score": <number>,
    "maintenance_score": <number>,
    "documentation_score": <number>,
    "examples_score": <number>,
    "badges_score": <number>
  }
}

CRITICAL: Return ONLY the JSON object, no markdown fences, no explanations.
`;
    
    const response = await ai.complete(prompt);
    const analysis = parseAIResponse(response);
    
    await this.db.createRepo({
      user_id: user.id,
      github_repo_url: repoUrl,
      repo_name: repoName,
      score: analysis.score
    });
    
    return {
      success: true,
      ...analysis
    };
  }
  
  async optimizeRepo(username, repoUrl, awesomeList) {
    const user = await this.db.getUser(username);
    if (!user || !user.ai_api_key) {
      throw new Error('AI provider not configured');
    }
    
    const [owner, repoName] = repoUrl.split('/').slice(-2);
    
    const github = new GitHubService(user.github_token);
    
    const readme = await github.getRepoContent(owner, repoName, 'README.md');
    const license = await github.getRepoContent(owner, repoName, 'LICENSE');
    const workflows = await github.getWorkflowFiles(owner, repoName);
    
    const awesomeReadme = await this.fetchAwesomeListReadme(awesomeList);
    const awesomeContributing = await this.fetchAwesomeListContributing(awesomeList);
    const successfulPRs = await this.fetchSuccessfulPRs(awesomeList);
    
    const patterns = await this.db.getPatterns(awesomeList);
    
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);
    
    const prompt = `
MISSION: Optimize repository for ${awesomeList} submission.

CURRENT REPOSITORY:
- URL: ${repoUrl}
- Name: ${repoName}

CURRENT README.md:
${readme || 'Not found'}

CURRENT LICENSE:
${license || 'Not found'}

AWESOME LIST REQUIREMENTS:
${awesomeReadme}

CONTRIBUTING GUIDELINES:
${awesomeContributing}

GITHUB ACTIONS (CRITICAL - follow these rules exactly):
${workflows.map(w => `${w.name}:\n${w.content}`).join('\n\n')}

SUCCESSFUL PR EXAMPLES (recently merged):
${successfulPRs}

LEARNED PATTERNS (proven to work):
${patterns.map(p => `- ${p.pattern_description} (effectiveness: ${(p.effectiveness_score * 100).toFixed(0)}%)`).join('\n')}

TASK:
Generate complete optimizations including:
1. Full README.md with awesome badge: [![Awesome](https://awesome.re/badge.svg)](https://awesome.re)
2. Correct LICENSE if missing
3. GitHub badges (stars, license, CI)
4. Usage examples (2-3 code snippets)
5. PR title and description optimized for acceptance

REQUIRED JSON STRUCTURE:
{
  "score": <predicted score after optimization>,
  "gaps": [<remaining gaps if any>],
  "optimizations": {
    "readme": "<complete optimized README.md content with awesome badge at top>",
    "license": "MIT|Apache-2.0|GPL-3.0|null",
    "addAwesomeBadge": true,
    "badges": ["stars", "license", "ci"],
    "examples": ["code example 1", "code example 2"],
    "category": "<category in awesome list>",
    "prTitle": "<optimized PR title>",
    "prDescription": "<detailed PR description>"
  },
  "reasoning": "Why these changes will be accepted"
}

CRITICAL RULES:
- Return ONLY valid JSON
- NO markdown code fences
- README must start with awesome badge
- Follow GitHub Actions rules exactly
- Include all sections: Installation, Usage, Examples, License

START JSON NOW:
`;
    
    const response = await ai.complete(prompt);
    const optimization = parseAIResponse(response);
    
    return {
      success: true,
      ...optimization
    };
  }
  
  async submitPR(username, repoUrl, awesomeList, optimizations) {
    const user = await this.db.getUser(username);
    if (!user) throw new Error('User not found');
    
    const isRetry = false;
    let creditsConsumed = 0;
    
    if (isRetry) {
      if (user.credits_used >= user.credits_limit) {
        throw new Error('Credit limit exceeded');
      }
      creditsConsumed = 1;
    }
    
    const [owner, repoName] = repoUrl.split('/').slice(-2);
    const branchName = `awesome-optimization-${Date.now()}`;
    
    const github = new GitHubService(user.github_token);
    
    await github.createBranch(owner, repoName, branchName);
    
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const commitMessage = 'optimize: prepare for awesome list submission';
    
    await github.commitFile(
      owner,
      repoName,
      branchName,
      'README.md',
      optimizations.readme,
      commitMessage
    );
    
    if (optimizations.license && optimizations.license !== 'null') {
      const licenseContent = this.getLicenseTemplate(optimizations.license, owner);
      await github.commitFile(
        owner,
        repoName,
        branchName,
        'LICENSE',
        licenseContent,
        commitMessage
      );
    }
    
    await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));
    
    const [awesomeOwner, awesomeRepo] = this.getAwesomeListRepo(awesomeList);
    
    const pr = await github.createPR(
      awesomeOwner,
      awesomeRepo,
      optimizations.prTitle,
      optimizations.prDescription,
      `${owner}:${branchName}`,
      'main'
    );
    
    const prRecord = await this.db.createPR({
      user_id: user.id,
      repo_id: repoName,
      awesome_list: awesomeList,
      pr_url: pr.html_url,
      credits_consumed: creditsConsumed,
      original_content: {
        optimizations,
        repoUrl
      }
    });
    
    if (creditsConsumed > 0) {
      await this.db.updateUser(username, {
        credits_used: user.credits_used + creditsConsumed
      });
    }
    
    return {
      success: true,
      pr_url: pr.html_url,
      pr_id: prRecord.id,
      credits_consumed: creditsConsumed
    };
  }
  
  async getPRStatus(username, prId) {
    const pr = await this.db.getPR(prId);
    if (!pr) throw new Error('PR not found');
    
    const user = await this.db.getUser(username);
    const github = new GitHubService(user.github_token);
    
    const prData = await github.getPR(pr.pr_url);
    
    return {
      success: true,
      status: pr.status,
      pr_url: pr.pr_url,
      state: prData.state,
      merged: prData.merged,
      attempts: pr.attempts
    };
  }
  
  async getActivePRsForMonitoring() {
    return await this.db.getActivePRs();
  }
  
  async checkPRAndAutoCorrect(prId) {
    const pr = await this.db.getPR(prId);
    if (!pr) return { success: false, error: 'PR not found' };
    
    const user = await this.db.getUser(pr.user_id);
    const github = new GitHubService(user.github_token);
    
    const prData = await github.getPR(pr.pr_url);
    
    if (prData.merged) {
      await this.db.updatePR(prId, {
        status: 'merged',
        merged_at: Date.now()
      });
      
      await this.learnFromSuccess(pr, prData);
      
      return {
        success: true,
        action: 'merged',
        message: 'PR successfully merged'
      };
    }
    
    if (prData.state === 'closed' && !prData.merged) {
      await this.db.updatePR(prId, {
        status: 'rejected'
      });
      
      return {
        success: true,
        action: 'rejected',
        message: 'PR was closed without merging'
      };
    }
    
    const comments = await github.getPRComments(pr.pr_url);
    
    const newComments = comments.filter(c => 
      new Date(c.created_at) > new Date(pr.created_at)
    );
    
    if (newComments.length > 0 && pr.attempts < 3) {
      const feedback = this.extractFeedback(newComments[newComments.length - 1].body);
      
      if (feedback.requiresCorrection) {
        const correction = await this.generateCorrection(user, pr, feedback);
        
        await this.applyCorrection(github, pr, correction);
        
        await this.db.updatePR(prId, {
          attempts: pr.attempts + 1
        });
        
        return {
          success: true,
          action: 'auto_corrected',
          attempt: pr.attempts + 1,
          message: 'Auto-correction applied'
        };
      }
    }
    
    if (pr.attempts >= 3 && prData.state === 'open') {
      await this.db.updatePR(prId, {
        status: 'rejected'
      });
      
      return {
        success: true,
        action: 'max_attempts',
        message: 'Max attempts reached, PR marked as rejected'
      };
    }
    
    return {
      success: true,
      action: 'no_change',
      message: 'PR still under review'
    };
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
      },
      DUPLICATE: {
        regex: /already exists|similar project|duplicate/i,
        requiresCorrection: false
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
  
  async generateCorrection(user, pr, feedback) {
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);
    
    const prompt = `
CONTEXT:
You submitted a PR to ${pr.awesome_list} but received feedback that requires correction.

ORIGINAL PR DATA:
${JSON.stringify(pr.original_content, null, 2)}

MAINTAINER FEEDBACK:
Type: ${feedback.type}
Message: "${feedback.message}"

TASK:
Generate a correction that addresses the feedback precisely.

RETURN JSON:
{
  "changes": {
    "readme": "<corrected README.md if needed>",
    "commitMessage": "fix: address maintainer feedback",
    "responseMessage": "Thank you for the feedback! I've updated..."
  },
  "reasoning": "Why this addresses the feedback"
}

CRITICAL: Return ONLY JSON, no markdown.
`;
    
    const response = await ai.complete(prompt);
    return parseAIResponse(response);
  }
  
  async applyCorrection(github, pr, correction) {
    const [owner, repoName] = pr.original_content.repoUrl.split('/').slice(-2);
    const branchName = pr.pr_url.split('/').pop().split('-').slice(-3).join('-');
    
    if (correction.changes.readme) {
      await github.commitFile(
        owner,
        repoName,
        branchName,
        'README.md',
        correction.changes.readme,
        correction.changes.commitMessage
      );
    }
    
    return true;
  }
  
  async learnFromSuccess(pr, prData) {
    const mergeTime = Date.now() - pr.created_at;
    
    const pattern = {
      awesome_list: pr.awesome_list,
      pattern_type: 'success',
      pattern_description: `Successful pattern for ${pr.awesome_list}`,
      effectiveness_score: 1.0,
      times_used: 1,
      success_rate: 1.0,
      avg_merge_time: mergeTime,
      metadata: {
        readme_structure: pr.original_content.optimizations.readme.substring(0, 500),
        pr_title_format: pr.original_content.optimizations.prTitle,
        merge_duration: mergeTime
      }
    };
    
    await this.db.createPattern(pattern);
    
    return true;
  }
  
  async getPublicPatterns() {
    const patterns = await this.db.getAllPatterns();
    
    const topPatterns = patterns
      .filter(p => p.times_used >= 5)
      .sort((a, b) => b.effectiveness_score - a.effectiveness_score)
      .slice(0, 10);
    
    const totalPRs = await this.db.getActivePRs();
    
    return {
      success: true,
      stats: {
        total_patterns: patterns.length,
        top_patterns: topPatterns.length,
        active_prs: totalPRs.length
      },
      top_patterns: topPatterns.map(p => ({
        awesome_list: p.awesome_list,
        description: p.pattern_description,
        effectiveness: (p.effectiveness_score * 100).toFixed(0) + '%',
        times_used: p.times_used,
        success_rate: (p.success_rate * 100).toFixed(0) + '%'
      }))
    };
  }
  
  async fetchAwesomeListReadme(awesomeList) {
    try {
      const [owner, repo] = this.getAwesomeListRepo(awesomeList);
      const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/main/README.md`);
      return await response.text();
    } catch (error) {
      return 'Guidelines not available';
    }
  }
  
  async fetchAwesomeListContributing(awesomeList) {
    try {
      const [owner, repo] = this.getAwesomeListRepo(awesomeList);
      const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/main/CONTRIBUTING.md`);
      return await response.text();
    } catch (error) {
      return 'Contributing guidelines not available';
    }
  }
  
  async fetchSuccessfulPRs(awesomeList) {
    try {
      const [owner, repo] = this.getAwesomeListRepo(awesomeList);
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls?state=closed&per_page=5`);
      const prs = await response.json();
      
      return prs
        .filter(pr => pr.merged_at)
        .map(pr => `Title: ${pr.title}\nDescription: ${pr.body?.substring(0, 200)}`)
        .join('\n\n');
    } catch (error) {
      return 'No examples available';
    }
  }
  
  getAwesomeListRepo(awesomeList) {
    const mapping = {
      'awesome-python': ['vinta', 'awesome-python'],
      'awesome-javascript': ['sorrycc', 'awesome-javascript'],
      'awesome-go': ['avelino', 'awesome-go'],
      'awesome-rust': ['rust-unofficial', 'awesome-rust'],
      'awesome-java': ['akullpp', 'awesome-java'],
      'awesome-react': ['enaqx', 'awesome-react'],
      'awesome-vue': ['vuejs', 'awesome-vue'],
      'awesome-nodejs': ['sindresorhus', 'awesome-nodejs'],
      'awesome-mcp-servers': ['punkpeye', 'awesome-mcp-servers'],
      'awesome-selfhosted': ['awesome-selfhosted', 'awesome-selfhosted'],
      'awesome-cli': ['agarrharr', 'awesome-cli-apps']
    };
    
    return mapping[awesomeList] || ['sindresorhus', awesomeList];
  }
  
  getLicenseTemplate(licenseType, owner) {
    const year = new Date().getFullYear();
    
    const templates = {
      'MIT': `MIT License

Copyright (c) ${year} ${owner}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
      
      'Apache-2.0': `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

Copyright ${year} ${owner}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.`,
      
      'GPL-3.0': `GNU GENERAL PUBLIC LICENSE
Version 3, 29 June 2007

Copyright (C) ${year} ${owner}

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License.`
    };
    
    return templates[licenseType] || templates['MIT'];
  }
}