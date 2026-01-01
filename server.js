// server.js - AWESOME AI PLATFORM - Backend Logic (NO ENCRYPTION)
import { createClient } from '@libsql/client';

const TURSO_DB_URL = process.env.TURSO_DB_URL;
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN;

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
        created_at INTEGER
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
        merged_at INTEGER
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
      sql: `INSERT INTO users (id, github_username, github_token, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      args: [id, userData.github_username, userData.github_token, Date.now(), Date.now()]
    });
    
    return { id, github_username: userData.github_username };
  }
  
  async getUser(username) {
    if (this.useInMemory) {
      for (const user of this.memoryStore.users.values()) {
        if (user.github_username === username) return user;
      }
      return null;
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM users WHERE github_username = ?',
      args: [username]
    });
    
    return result.rows.length > 0 ? result.rows[0] : null;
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
  
  async createRepo(repoData) {
    const id = `repo_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.repos.set(id, { id, ...repoData, created_at: Date.now() });
      return { id };
    }
    
    await this.client.execute({
      sql: `INSERT INTO repos (id, user_id, github_repo_url, repo_name, score, optimized, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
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
  
  async createPR(prData) {
    const id = `pr_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.prs.set(id, { id, ...prData, status: 'pending', attempts: 1, created_at: Date.now() });
      return { id };
    }
    
    await this.client.execute({
      sql: `INSERT INTO prs (id, user_id, repo_id, awesome_list, pr_url, status, attempts, credits_consumed, original_content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, prData.user_id, prData.repo_id, prData.awesome_list, prData.pr_url, 'pending', 1, prData.credits_consumed || 0, JSON.stringify(prData.original_content || {}), Date.now()]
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
      } catch (e) {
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
        } catch (e) {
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
      
      if (!result || !result.rows) return [];
      
      return result.rows.map(pr => {
        if (pr.original_content) {
          try {
            pr.original_content = JSON.parse(pr.original_content);
          } catch (e) {
            pr.original_content = {};
          }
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
  
  async createPattern(patternData) {
    const id = `pattern_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    if (this.useInMemory) {
      this.memoryStore.patterns.set(id, { id, ...patternData, created_at: Date.now(), updated_at: Date.now() });
      return { id };
    }
    
    await this.client.execute({
      sql: `INSERT INTO patterns (id, awesome_list, pattern_type, pattern_description, effectiveness_score, times_used, success_rate, avg_merge_time, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, patternData.awesome_list, patternData.pattern_type || 'generic', patternData.pattern_description, patternData.effectiveness_score || 0.5, patternData.times_used || 0, patternData.success_rate || 0, patternData.avg_merge_time || 0, JSON.stringify(patternData.metadata || {}), Date.now(), Date.now()]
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
        } catch (e) {
          p.metadata = {};
        }
      }
      return p;
    });
  }
  
  async getAllPatterns() {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.patterns.values()).sort((a, b) => b.effectiveness_score - a.effectiveness_score);
    }
    
    const result = await this.client.execute({
      sql: 'SELECT * FROM patterns ORDER BY effectiveness_score DESC'
    });
    
    return result.rows.map(p => {
      if (p.metadata) {
        try {
          p.metadata = JSON.parse(p.metadata);
        } catch (e) {
          p.metadata = {};
        }
      }
      return p;
    });
  }
  
  async updatePattern(patternId, updates) {
    updates.updated_at = Date.now();
    if (updates.metadata) updates.metadata = JSON.stringify(updates.metadata);
    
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
      const response = await fetch('https://api.github.com/user', { headers: this.headers });
      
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
        return { valid: false, error: 'GitHub username not found' };
      }
      
      console.log('✅ GitHub validation successful:', username);
      return { valid: true, username, data: userData };
    } catch (error) {
      console.error('GitHub validation error:', error);
      return { valid: false, error: error.message };
    }
  }
  
  async getUserRepos() {
    try {
      const response = await fetch('https://api.github.com/user/repos?sort=updated&per_page=100', { headers: this.headers });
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
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, { headers: this.headers });
      if (response.status === 404) return null;
      const data = await response.json();
      return data.content ? Buffer.from(data.content, 'base64').toString('utf8') : null;
    } catch (error) {
      return null;
    }
  }
  
  async getWorkflowFiles(owner, repo) {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/.github/workflows`, { headers: this.headers });
      if (response.status === 404) return [];
      const files = await response.json();
      const workflows = [];
      for (const file of files) {
        if (file.name.endsWith('.yml') || file.name.endsWith('.yaml')) {
          const content = await this.getRepoContent(owner, repo, `.github/workflows/${file.name}`);
          if (content) workflows.push({ name: file.name, content });
        }
      }
      return workflows;
    } catch (error) {
      return [];
    }
  }
}

class AIService {
  constructor(provider, apiKey, model) {
    this.provider = provider;
    this.apiKey = apiKey;
    this.model = model;
  }
  
  async complete(prompt) {
    switch (this.provider) {
      case 'openai': return await this.completeOpenAI(prompt);
      case 'claude': return await this.completeClaude(prompt);
      case 'gemini': return await this.completeGemini(prompt);
      case 'groq': return await this.completeGroq(prompt);
      case 'openrouter': return await this.completeOpenRouter(prompt);
      default: throw new Error(`Unsupported AI provider: ${this.provider}`);
    }
  }
  
  async completeOpenAI(prompt) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' } })
    });
    const data = await response.json();
    return data.choices[0].message.content;
  }
  
  async completeClaude(prompt) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, max_tokens: 4096, messages: [{ role: 'user', content: prompt }] })
    });
    const data = await response.json();
    return data.content[0].text;
  }
  
  async completeGroq(prompt) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages: [{ role: 'user', content: prompt }] })
    });
    const data = await response.json();
    return data.choices[0].message.content;
  }
  
  async completeGemini(prompt) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/${this.model}:generateContent?key=${this.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    });
    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  }
  
  async completeOpenRouter(prompt) {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, messages: [{ role: 'user', content: prompt }] })
    });
    const data = await response.json();
    return data.choices[0].message.content;
  }
}

function parseAIResponse(text) {
  try {
    text = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON found');
    let jsonStr = jsonMatch[0].replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');
    return JSON.parse(jsonStr);
  } catch (error) {
    throw new Error(`AI parse failed: ${error.message}`);
  }
}

export class BackendService {
  constructor() {
    this.db = new DatabaseService();
  }
  
  async init() {
    await this.db.init();
  }
  
  async healthCheck() {
    return { success: true, status: 'healthy', database: this.db.useInMemory ? 'in-memory' : 'turso', timestamp: Date.now() };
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
    await this.db.createUser({ github_username: validation.username, github_token: token });
    return await this.db.getUser(validation.username);
  }
  
  async updateAIConfig(username, config) {
    await this.db.updateUser(username, { ai_provider: config.provider, ai_api_key: config.apiKey, ai_model: config.model });
    return { success: true };
  }
  
  async getUserRepos(username) {
    const user = await this.db.getUser(username);
    if (!user) throw new Error('User not found');
    const github = new GitHubService(user.github_token);
    const repos = await github.getUserRepos();
    return { success: true, repos };
  }
  
  async getActivePRsForMonitoring() {
    return await this.db.getActivePRs();
  }
  
  async getPublicPatterns() {
    const patterns = await this.db.getAllPatterns();
    const topPatterns = patterns.filter(p => p.times_used >= 5).sort((a, b) => b.effectiveness_score - a.effectiveness_score).slice(0, 10);
    const activePRs = await this.db.getActivePRs();
    
    return {
      success: true,
      stats: { total_patterns: patterns.length, top_patterns: topPatterns.length, active_prs: activePRs.length },
      top_patterns: topPatterns.map(p => ({
        awesome_list: p.awesome_list,
        description: p.pattern_description,
        effectiveness: (p.effectiveness_score * 100).toFixed(0) + '%',
        times_used: p.times_used,
        success_rate: (p.success_rate * 100).toFixed(0) + '%'
      }))
    };
  }
}