// server.js - AWESOME AI PLATFORM - Backend Logic
import { createClient } from '@libsql/client';
import { config } from 'dotenv';

config();

// ============================================================================
// DATABASE SERVICE
// ============================================================================

class DatabaseService {
  constructor() {
    this.db = null;
    this.useInMemory = false;
    this.memoryStore = {
      users: new Map(),
      repos: new Map(),
      prs: new Map(),
      patterns: new Map()
    };
  }

  async init() {
    const { TURSO_DB_URL, TURSO_AUTH_TOKEN } = process.env;

    if (!TURSO_DB_URL || !TURSO_AUTH_TOKEN) {
      console.log('⚠️  Turso credentials missing. Using in-memory database.');
      this.useInMemory = true;
      return;
    }

    try {
      this.db = createClient({
        url: TURSO_DB_URL,
        authToken: TURSO_AUTH_TOKEN
      });

      await this.createTables();
      console.log('✅ Turso database connected');
    } catch (error) {
      console.error('❌ Turso connection failed:', error.message);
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
        metadata TEXT,
        created_at INTEGER,
        updated_at INTEGER
      )`
    ];

    for (const sql of tables) {
      await this.db.execute(sql);
    }
  }

  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  // Users
  async createUser(data) {
    const id = this.generateId();
    const user = {
      id,
      github_username: data.github_username,
      github_token: data.github_token,
      ai_provider: data.ai_provider || null,
      ai_api_key: data.ai_api_key || null,
      ai_model: data.ai_model || null,
      credits_used: 0,
      credits_limit: 3,
      is_admin: 0,
      created_at: Date.now(),
      updated_at: Date.now()
    };

    if (this.useInMemory) {
      this.memoryStore.users.set(id, user);
      return user;
    }

    await this.db.execute({
      sql: `INSERT INTO users (id, github_username, github_token, ai_provider, ai_api_key, ai_model, credits_used, credits_limit, is_admin, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [user.id, user.github_username, user.github_token, user.ai_provider, user.ai_api_key, user.ai_model, user.credits_used, user.credits_limit, user.is_admin, user.created_at, user.updated_at]
    });

    return user;
  }

  async getUserByUsername(username) {
    if (this.useInMemory) {
      for (const user of this.memoryStore.users.values()) {
        if (user.github_username === username) return user;
      }
      return null;
    }

    const result = await this.db.execute({
      sql: 'SELECT * FROM users WHERE github_username = ?',
      args: [username]
    });

    return result.rows[0] || null;
  }

  async getUser(userId) {
    if (this.useInMemory) {
      return this.memoryStore.users.get(userId) || null;
    }

    const result = await this.db.execute({
      sql: 'SELECT * FROM users WHERE id = ?',
      args: [userId]
    });

    return result.rows[0] || null;
  }

  async updateUser(userId, data) {
    if (this.useInMemory) {
      const user = this.memoryStore.users.get(userId);
      if (user) {
        Object.assign(user, data, { updated_at: Date.now() });
      }
      return user;
    }

    const fields = Object.keys(data).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(data), Date.now(), userId];

    await this.db.execute({
      sql: `UPDATE users SET ${fields}, updated_at = ? WHERE id = ?`,
      args: values
    });

    return this.getUser(userId);
  }

  // Repos
  async createRepo(data) {
    const id = this.generateId();
    const repo = {
      id,
      user_id: data.user_id,
      github_repo_url: data.github_repo_url,
      repo_name: data.repo_name,
      score: data.score || 0,
      optimized: 0,
      created_at: Date.now()
    };

    if (this.useInMemory) {
      this.memoryStore.repos.set(id, repo);
      return repo;
    }

    await this.db.execute({
      sql: `INSERT INTO repos (id, user_id, github_repo_url, repo_name, score, optimized, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [repo.id, repo.user_id, repo.github_repo_url, repo.repo_name, repo.score, repo.optimized, repo.created_at]
    });

    return repo;
  }

  async getUserRepos(userId) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.repos.values()).filter(r => r.user_id === userId);
    }

    const result = await this.db.execute({
      sql: 'SELECT * FROM repos WHERE user_id = ? ORDER BY created_at DESC',
      args: [userId]
    });

    return result.rows;
  }

  async updateRepo(repoId, data) {
    if (this.useInMemory) {
      const repo = this.memoryStore.repos.get(repoId);
      if (repo) {
        Object.assign(repo, data);
      }
      return repo;
    }

    const fields = Object.keys(data).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(data), repoId];

    await this.db.execute({
      sql: `UPDATE repos SET ${fields} WHERE id = ?`,
      args: values
    });

    const result = await this.db.execute({
      sql: 'SELECT * FROM repos WHERE id = ?',
      args: [repoId]
    });

    return result.rows[0];
  }

  // PRs
  async createPR(data) {
    const id = this.generateId();
    const pr = {
      id,
      user_id: data.user_id,
      repo_id: data.repo_id,
      awesome_list: data.awesome_list,
      pr_url: data.pr_url || null,
      status: 'pending',
      attempts: 1,
      credits_consumed: data.credits_consumed || 0,
      original_content: JSON.stringify(data.original_content || {}),
      created_at: Date.now(),
      merged_at: null
    };

    if (this.useInMemory) {
      this.memoryStore.prs.set(id, pr);
      return pr;
    }

    await this.db.execute({
      sql: `INSERT INTO prs (id, user_id, repo_id, awesome_list, pr_url, status, attempts, credits_consumed, original_content, created_at, merged_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [pr.id, pr.user_id, pr.repo_id, pr.awesome_list, pr.pr_url, pr.status, pr.attempts, pr.credits_consumed, pr.original_content, pr.created_at, pr.merged_at]
    });

    return pr;
  }

  async getUserPRs(userId) {
    if (this.useInMemory) {
      return Array.from(this.memoryStore.prs.values()).filter(p => p.user_id === userId);
    }

    const result = await this.db.execute({
      sql: 'SELECT * FROM prs WHERE user_id = ? ORDER BY created_at DESC',
      args: [userId]
    });

    return result.rows;
  }

  async getPR(prId) {
    if (this.useInMemory) {
      return this.memoryStore.prs.get(prId) || null;
    }

    const result = await this.db.execute({
      sql: 'SELECT * FROM prs WHERE id = ?',
      args: [prId]
    });

    return result.rows[0] || null;
  }

  async getPRByUrl(prUrl) {
    if (this.useInMemory) {
      for (const pr of this.memoryStore.prs.values()) {
        if (pr.pr_url === prUrl) return pr;
      }
      return null;
    }

    const result = await this.db.execute({
      sql: 'SELECT * FROM prs WHERE pr_url = ?',
      args: [prUrl]
    });

    return result.rows[0] || null;
  }

  async updatePR(prId, data) {
    if (this.useInMemory) {
      const pr = this.memoryStore.prs.get(prId);
      if (pr) {
        Object.assign(pr, data);
      }
      return pr;
    }

    const fields = Object.keys(data).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(data), prId];

    await this.db.execute({
      sql: `UPDATE prs SET ${fields} WHERE id = ?`,
      args: values
    });

    return this.getPR(prId);
  }

  // Patterns
  async createPattern(data) {
    const id = this.generateId();
    const pattern = {
      id,
      awesome_list: data.awesome_list,
      pattern_type: data.pattern_type || 'generic',
      pattern_description: data.pattern_description,
      effectiveness_score: data.effectiveness_score || 0.5,
      times_used: 0,
      success_rate: 0,
      metadata: JSON.stringify(data.metadata || {}),
      created_at: Date.now(),
      updated_at: Date.now()
    };

    if (this.useInMemory) {
      this.memoryStore.patterns.set(id, pattern);
      return pattern;
    }

    await this.db.execute({
      sql: `INSERT INTO patterns (id, awesome_list, pattern_type, pattern_description, effectiveness_score, times_used, success_rate, metadata, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [pattern.id, pattern.awesome_list, pattern.pattern_type, pattern.pattern_description, pattern.effectiveness_score, pattern.times_used, pattern.success_rate, pattern.metadata, pattern.created_at, pattern.updated_at]
    });

    return pattern;
  }

  async getPatterns(awesomeList = null) {
    if (this.useInMemory) {
      const patterns = Array.from(this.memoryStore.patterns.values());
      return awesomeList ? patterns.filter(p => p.awesome_list === awesomeList) : patterns;
    }

    const sql = awesomeList
      ? 'SELECT * FROM patterns WHERE awesome_list = ? ORDER BY effectiveness_score DESC'
      : 'SELECT * FROM patterns ORDER BY effectiveness_score DESC';
    
    const result = await this.db.execute({
      sql,
      args: awesomeList ? [awesomeList] : []
    });

    return result.rows;
  }

  async updatePattern(patternId, data) {
    if (this.useInMemory) {
      const pattern = this.memoryStore.patterns.get(patternId);
      if (pattern) {
        Object.assign(pattern, data, { updated_at: Date.now() });
      }
      return pattern;
    }

    const fields = Object.keys(data).map(k => `${k} = ?`).join(', ');
    const values = [...Object.values(data), Date.now(), patternId];

    await this.db.execute({
      sql: `UPDATE patterns SET ${fields}, updated_at = ? WHERE id = ?`,
      args: values
    });

    const result = await this.db.execute({
      sql: 'SELECT * FROM patterns WHERE id = ?',
      args: [patternId]
    });

    return result.rows[0];
  }

  async getPublicStats() {
    if (this.useInMemory) {
      const prs = Array.from(this.memoryStore.prs.values());
      const merged = prs.filter(p => p.status === 'merged').length;
      return {
        total_prs: prs.length,
        merged_prs: merged,
        success_rate: prs.length > 0 ? (merged / prs.length * 100).toFixed(1) : 0,
        total_patterns: this.memoryStore.patterns.size
      };
    }

    const totalResult = await this.db.execute('SELECT COUNT(*) as count FROM prs');
    const mergedResult = await this.db.execute("SELECT COUNT(*) as count FROM prs WHERE status = 'merged'");
    const patternsResult = await this.db.execute('SELECT COUNT(*) as count FROM patterns');

    const total = totalResult.rows[0].count;
    const merged = mergedResult.rows[0].count;

    return {
      total_prs: total,
      merged_prs: merged,
      success_rate: total > 0 ? ((merged / total) * 100).toFixed(1) : 0,
      total_patterns: patternsResult.rows[0].count
    };
  }
}

// ============================================================================
// GITHUB SERVICE
// ============================================================================

class GitHubService {
  constructor(token) {
    this.token = token;
    this.baseUrl = 'https://api.github.com';
    this.headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Awesome-AI-Platform'
    };
  }

  async validateToken() {
    try {
      const response = await fetch(`${this.baseUrl}/user`, {
        headers: this.headers
      });

      if (!response.ok) {
        throw new Error('Invalid GitHub token');
      }

      const data = await response.json();
      return {
        valid: true,
        username: data.login,
        avatar: data.avatar_url
      };
    } catch (error) {
      return { valid: false, error: error.message };
    }
  }

  async getUserRepos() {
    try {
      const response = await fetch(`${this.baseUrl}/user/repos?per_page=100&sort=updated`, {
        headers: this.headers
      });

      if (!response.ok) {
        throw new Error('Failed to fetch repositories');
      }

      const repos = await response.json();

      return repos.map(repo => ({
        id: repo.id,
        name: repo.name,
        full_name: repo.full_name,
        description: repo.description,
        html_url: repo.html_url,
        stars: repo.stargazers_count,
        language: repo.language,
        license: repo.license?.spdx_id || null,
        updated_at: repo.updated_at,
        owner: repo.owner.login
      }));
    } catch (error) {
      throw new Error(`GitHub API error: ${error.message}`);
    }
  }

  async getRepoContent(owner, repo, path) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/contents/${path}`, {
        headers: this.headers
      });

      if (!response.ok) {
        if (response.status === 404) {
          return null;
        }
        throw new Error('Failed to fetch file');
      }

      const data = await response.json();
      const content = Buffer.from(data.content, 'base64').toString('utf-8');

      return content;
    } catch (error) {
      return null;
    }
  }

  async createBranch(owner, repo, branchName, fromBranch = 'main') {
    try {
      const refResponse = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/refs/heads/${fromBranch}`, {
        headers: this.headers
      });

      const refData = await refResponse.json();
      const sha = refData.object.sha;

      const response = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/refs`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          ref: `refs/heads/${branchName}`,
          sha: sha
        })
      });

      return response.ok;
    } catch (error) {
      throw new Error(`Failed to create branch: ${error.message}`);
    }
  }

  async commitFiles(owner, repo, branch, files, message) {
    try {
      const refResponse = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
        headers: this.headers
      });
      const refData = await refResponse.json();
      const latestCommitSha = refData.object.sha;

      const commitResponse = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/commits/${latestCommitSha}`, {
        headers: this.headers
      });
      const commitData = await commitResponse.json();
      const treeSha = commitData.tree.sha;

      const blobs = [];
      for (const file of files) {
        const blobResponse = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/blobs`, {
          method: 'POST',
          headers: this.headers,
          body: JSON.stringify({
            content: file.content,
            encoding: 'utf-8'
          })
        });
        const blobData = await blobResponse.json();
        blobs.push({
          path: file.path,
          mode: '100644',
          type: 'blob',
          sha: blobData.sha
        });
      }

      const treeResponse = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/trees`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          base_tree: treeSha,
          tree: blobs
        })
      });
      const treeData = await treeResponse.json();

      const newCommitResponse = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/commits`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          message: message,
          tree: treeData.sha,
          parents: [latestCommitSha]
        })
      });
      const newCommitData = await newCommitResponse.json();

      await fetch(`${this.baseUrl}/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
        method: 'PATCH',
        headers: this.headers,
        body: JSON.stringify({
          sha: newCommitData.sha,
          force: true
        })
      });

      return true;
    } catch (error) {
      throw new Error(`Failed to commit files: ${error.message}`);
    }
  }

  async createPR(targetOwner, targetRepo, prData) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${targetOwner}/${targetRepo}/pulls`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(prData)
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create PR');
      }

      const data = await response.json();

      return {
        url: data.html_url,
        number: data.number,
        state: data.state
      };
    } catch (error) {
      throw new Error(`Failed to create PR: ${error.message}`);
    }
  }

  async getPR(owner, repo, prNumber) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/pulls/${prNumber}`, {
        headers: this.headers
      });

      if (!response.ok) {
        throw new Error('Failed to fetch PR');
      }

      return await response.json();
    } catch (error) {
      throw new Error(`Failed to get PR: ${error.message}`);
    }
  }

  async getPRComments(owner, repo, prNumber) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/issues/${prNumber}/comments`, {
        headers: this.headers
      });

      if (!response.ok) {
        throw new Error('Failed to fetch comments');
      }

      return await response.json();
    } catch (error) {
      throw new Error(`Failed to get comments: ${error.message}`);
    }
  }

  async replyToComment(owner, repo, prNumber, message) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${owner}/${repo}/issues/${prNumber}/comments`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({ body: message })
      });

      return response.ok;
    } catch (error) {
      throw new Error(`Failed to reply: ${error.message}`);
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

  async complete(prompt, options = {}) {
    const handlers = {
      openai: () => this.callOpenAI(prompt, options),
      claude: () => this.callClaude(prompt, options),
      gemini: () => this.callGemini(prompt, options),
      groq: () => this.callGroq(prompt, options),
      openrouter: () => this.callOpenRouter(prompt, options)
    };

    const handler = handlers[this.provider];
    if (!handler) {
      throw new Error(`Unsupported AI provider: ${this.provider}`);
    }

    return await handler();
  }

  async callOpenAI(prompt, options) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: options.temperature || 0.7,
        response_format: options.json ? { type: 'json_object' } : undefined
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`OpenAI error: ${error.error?.message || 'Unknown error'}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  }

  async callClaude(prompt, options) {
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

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Claude error: ${error.error?.message || 'Unknown error'}`);
    }

    const data = await response.json();
    return data.content[0].text;
  }

  async callGemini(prompt, options) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/${this.model}:generateContent?key=${this.apiKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Gemini error: ${error.error?.message || 'Unknown error'}`);
    }

    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  }

  async callGroq(prompt, options) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: options.temperature || 0.7
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`Groq error: ${error.error?.message || 'Unknown error'}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
  }

  async callOpenRouter(prompt, options) {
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

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`OpenRouter error: ${error.error?.message || 'Unknown error'}`);
    }

    const data = await response.json();
    return data.choices[0].message.content;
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

  parseAIResponse(text) {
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

      return JSON.parse(jsonStr);
    } catch (error) {
      throw new Error(`AI response parsing failed: ${error.message}`);
    }
  }

  // Auth
  async login(githubToken) {
    const github = new GitHubService(githubToken);
    const validation = await github.validateToken();

    if (!validation.valid) {
      throw new Error('Invalid GitHub token');
    }

    let user = await this.db.getUserByUsername(validation.username);

    if (!user) {
      user = await this.db.createUser({
        github_username: validation.username,
        github_token: githubToken
      });
    } else {
      user = await this.db.updateUser(user.id, {
        github_token: githubToken
      });
    }

    return {
      success: true,
      user: {
        id: user.id,
        username: user.github_username,
        avatar: validation.avatar,
        credits_used: user.credits_used,
        credits_limit: user.credits_limit,
        is_admin: user.is_admin
      }
    };
  }

  async getUser(userId) {
    const user = await this.db.getUser(userId);
    if (!user) {
      throw new Error('User not found');
    }
    return user;
  }

  async updateAIConfig(userId, config) {
    await this.db.updateUser(userId, {
      ai_provider: config.provider,
      ai_api_key: config.apiKey,
      ai_model: config.model
    });

    return { success: true };
  }

  // Repos
  async fetchUserRepos(userId) {
    const user = await this.getUser(userId);
    const github = new GitHubService(user.github_token);
    const repos = await github.getUserRepos();

    return { success: true, repos };
  }

  async analyzeRepo(userId, repoData, awesomeList) {
    const user = await this.getUser(userId);
    
    if (!user.ai_provider || !user.ai_api_key) {
      throw new Error('AI provider not configured');
    }

    const github = new GitHubService(user.github_token);
    const [owner, repo] = repoData.full_name.split('/');

    // Fetch repo files
    const readme = await github.getRepoContent(owner, repo, 'README.md');
    const license = await github.getRepoContent(owner, repo, 'LICENSE');

    // Get patterns for this awesome list
    const patterns = await this.db.getPatterns(awesomeList);

    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);

    const prompt = `
MISSION: Analyze this GitHub repository for submission to ${awesomeList}.

REPOSITORY INFO:
- Name: ${repoData.name}
- Description: ${repoData.description || 'No description'}
- Stars: ${repoData.stars}
- Language: ${repoData.language || 'Unknown'}
- License: ${repoData.license || 'None'}

README CONTENT:
${readme ? readme.substring(0, 3000) : 'No README found'}

LICENSE:
${license ? 'Present' : 'Missing'}

LEARNED PATTERNS (from previous successful PRs):
${patterns.length > 0 ? patterns.slice(0, 5).map(p => `- ${p.pattern_description} (effectiveness: ${(p.effectiveness_score * 100).toFixed(0)}%)`).join('\n') : 'No patterns learned yet'}

SCORING CRITERIA:
- README quality (20 points)
- License present (15 points)
- Stars count (15 points)
- Recent maintenance (15 points)
- Documentation (15 points)
- Usage examples (10 points)
- Badges present (10 points)

TASK:
Analyze the repository and provide a score (0-100) and identify gaps.

RETURN ONLY THIS JSON (no markdown, no explanation):
{
  "score": <number 0-100>,
  "gaps": [
    {
      "type": "README|LICENSE|MAINTENANCE|DOCUMENTATION|EXAMPLES|BADGES",
      "severity": "high|medium|low",
      "message": "Description of the issue"
    }
  ],
  "reasoning": "Brief explanation of the score"
}
`;

    const response = await ai.complete(prompt, { json: true });
    const analysis = this.parseAIResponse(response);

    // Save repo
    const savedRepo = await this.db.createRepo({
      user_id: userId,
      github_repo_url: repoData.html_url,
      repo_name: repoData.full_name,
      score: analysis.score
    });

    return {
      success: true,
      repo_id: savedRepo.id,
      analysis
    };
  }

  async optimizeRepo(userId, repoData, awesomeList, analysis) {
    const user = await this.getUser(userId);

    if (!user.ai_provider || !user.ai_api_key) {
      throw new Error('AI provider not configured');
    }

    const github = new GitHubService(user.github_token);
    const [owner, repo] = repoData.full_name.split('/');

    // Fetch current files
    const readme = await github.getRepoContent(owner, repo, 'README.md');
    const license = await github.getRepoContent(owner, repo, 'LICENSE');

    // Get awesome list requirements
    const awesomeOwner = 'sindresorhus';
    const awesomeRepoMap = {
      'awesome-python': 'awesome-python',
      'awesome-javascript': 'awesome',
      'awesome-nodejs': 'awesome-nodejs',
      'awesome-react': 'awesome-react',
      'awesome-vue': 'awesome-vue'
    };
    const awesomeRepo = awesomeRepoMap[awesomeList] || 'awesome';

    const contributing = await github.getRepoContent(awesomeOwner, awesomeRepo, 'CONTRIBUTING.md');
    const awesomeReadme = await github.getRepoContent(awesomeOwner, awesomeRepo, 'README.md');

    // Get patterns
    const patterns = await this.db.getPatterns(awesomeList);

    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);

    const prompt = `
MISSION: Generate optimizations for ${repoData.full_name} to submit to ${awesomeList}.

CURRENT README:
${readme || 'No README'}

CURRENT LICENSE:
${license || 'No LICENSE'}

AWESOME LIST REQUIREMENTS:
${contributing ? contributing.substring(0, 2000) : 'Standard awesome list requirements'}

AWESOME LIST STRUCTURE:
${awesomeReadme ? awesomeReadme.substring(0, 2000) : ''}

ANALYSIS GAPS:
${JSON.stringify(analysis.gaps, null, 2)}

LEARNED PATTERNS:
${patterns.slice(0, 5).map(p => `- ${p.pattern_description}`).join('\n')}

REQUIREMENTS:
1. Optimized README with:
   - Awesome badge: [![Awesome](https://awesome.re/badge.svg)](https://awesome.re)
   - Clear description
   - Installation instructions
   - Usage examples (2-3 code snippets)
   - Documentation link
   - License mention

2. License file (if missing): Use MIT by default

3. Additional badges: stars, license, CI/CD

4. PR title and description optimized for acceptance

RETURN ONLY THIS JSON:
{
  "optimizations": {
    "readme": "Full optimized README.md content",
    "license": "MIT|Apache-2.0|GPL-3.0|null",
    "licenseContent": "Full license text if needed, null otherwise",
    "addAwesomeBadge": true,
    "badges": ["stars", "license", "ci"],
    "examples": ["Code example 1", "Code example 2"],
    "category": "Appropriate category in awesome list",
    "prTitle": "Add ${repoData.name} - Brief description",
    "prDescription": "Detailed PR description explaining why this project belongs in the list"
  },
  "reasoning": "Why these optimizations will help"
}
`;

    const response = await ai.complete(prompt);
    const optimizations = this.parseAIResponse(response);

    return {
      success: true,
      optimizations: optimizations.optimizations,
      reasoning: optimizations.reasoning
    };
  }

  async submitPR(userId, repoData, awesomeList, optimizations) {
    const user = await this.getUser(userId);

    // Check credits (first attempt is free)
    const userPRs = await this.db.getUserPRs(userId);
    const existingPR = userPRs.find(pr => 
      pr.repo_id === repoData.repo_id && 
      pr.awesome_list === awesomeList
    );

    let creditsConsumed = 0;
    if (existingPR && existingPR.attempts > 0) {
      // This is a retry
      creditsConsumed = 1;
      
      if (!user.is_admin && (user.credits_used + creditsConsumed) > user.credits_limit) {
        throw new Error('Insufficient credits');
      }
    }

    const github = new GitHubService(user.github_token);
    const [owner, repo] = repoData.full_name.split('/');

    // Create branch
    const branchName = `awesome-optimization-${Date.now()}`;
    await github.createBranch(owner, repo, branchName);

    // Prepare files to commit
    const files = [
      {
        path: 'README.md',
        content: optimizations.readme
      }
    ];

    if (optimizations.licenseContent) {
      files.push({
        path: 'LICENSE',
        content: optimizations.licenseContent
      });
    }

    // Commit changes
    await github.commitFiles(owner, repo, branchName, files, 'chore: optimize for awesome list submission');

    // Wait 5 minutes before creating PR (rate limit protection)
    console.log('⏱️  Waiting 5 minutes before creating PR...');
    await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));

    // Create PR
    const awesomeOwner = 'sindresorhus';
    const awesomeRepoMap = {
      'awesome-python': 'awesome-python',
      'awesome-javascript': 'awesome',
      'awesome-nodejs': 'awesome-nodejs'
    };
    const awesomeRepo = awesomeRepoMap[awesomeList] || 'awesome';

    const pr = await github.createPR(awesomeOwner, awesomeRepo, {
      title: optimizations.prTitle,
      body: optimizations.prDescription,
      head: `${user.github_username}:${branchName}`,
      base: 'main'
    });

    // Save PR to database
    const savedPR = await this.db.createPR({
      user_id: userId,
      repo_id: repoData.repo_id,
      awesome_list: awesomeList,
      pr_url: pr.url,
      credits_consumed: creditsConsumed,
      original_content: {
        optimizations,
        repoData
      }
    });

    // Update user credits
    if (creditsConsumed > 0) {
      await this.db.updateUser(userId, {
        credits_used: user.credits_used + creditsConsumed
      });
    }

    return {
      success: true,
      pr: {
        id: savedPR.id,
        url: pr.url,
        number: pr.number,
        credits_consumed: creditsConsumed
      }
    };
  }

  async checkPRStatus(userId, prId) {
    const pr = await this.db.getPR(prId);
    
    if (!pr) {
      throw new Error('PR not found');
    }

    if (pr.user_id !== userId) {
      throw new Error('Unauthorized');
    }

    const user = await this.getUser(userId);
    const github = new GitHubService(user.github_token);

    // Extract owner, repo, PR number from URL
    const urlParts = pr.pr_url.split('/');
    const prNumber = urlParts[urlParts.length - 1];
    const repo = urlParts[urlParts.length - 3];
    const owner = urlParts[urlParts.length - 4];

    const prData = await github.getPR(owner, repo, prNumber);

    // Update PR status if changed
    if (prData.merged && pr.status !== 'merged') {
      await this.db.updatePR(prId, {
        status: 'merged',
        merged_at: Date.now()
      });

      // Learn from success
      await this.learnFromSuccess(pr, prData);
    } else if (prData.state === 'closed' && !prData.merged && pr.status !== 'rejected') {
      await this.db.updatePR(prId, {
        status: 'rejected'
      });
    }

    // Check for new comments
    const comments = await github.getPRComments(owner, repo, prNumber);

    return {
      success: true,
      status: prData.state,
      merged: prData.merged,
      comments: comments.map(c => ({
        author: c.user.login,
        body: c.body,
        created_at: c.created_at
      }))
    };
  }

  async autoCorrect(userId, prId, feedback) {
    const pr = await this.db.getPR(prId);

    if (!pr || pr.user_id !== userId) {
      throw new Error('PR not found or unauthorized');
    }

    if (pr.attempts >= 3) {
      throw new Error('Maximum correction attempts reached');
    }

    const user = await this.getUser(userId);
    const ai = new AIService(user.ai_provider, user.ai_api_key, user.ai_model);

    const originalContent = JSON.parse(pr.original_content);

    const prompt = `
CONTEXT: Your PR to ${pr.awesome_list} received feedback that needs correction.

ORIGINAL OPTIMIZATIONS:
${JSON.stringify(originalContent.optimizations, null, 2)}

MAINTAINER FEEDBACK:
${feedback}

TASK: Generate corrected content addressing the feedback.

RETURN ONLY THIS JSON:
{
  "correctedReadme": "Full corrected README content",
  "responseMessage": "Polite message to maintainer explaining changes",
  "changes": "Summary of what was changed"
}
`;

    const response = await ai.complete(prompt);
    const correction = this.parseAIResponse(response);

    const github = new GitHubService(user.github_token);

    // Extract repo info
    const urlParts = pr.pr_url.split('/');
    const prNumber = urlParts[urlParts.length - 1];
    const targetRepo = urlParts[urlParts.length - 3];
    const targetOwner = urlParts[urlParts.length - 4];

    // Get user's repo info
    const [userOwner, userRepo] = originalContent.repoData.full_name.split('/');
    const branchName = `awesome-optimization-${pr.created_at}`;

    // Apply correction
    await github.commitFiles(userOwner, userRepo, branchName, [
      {
        path: 'README.md',
        content: correction.correctedReadme
      }
    ], `fix: ${correction.changes}`);

    // Reply to maintainer
    await github.replyToComment(targetOwner, targetRepo, prNumber, correction.responseMessage);

    // Update PR attempts
    await this.db.updatePR(prId, {
      attempts: pr.attempts + 1
    });

    return {
      success: true,
      attempt: pr.attempts + 1,
      correction
    };
  }

  async learnFromSuccess(pr, prData) {
    const originalContent = JSON.parse(pr.original_content);

    const pattern = {
      awesome_list: pr.awesome_list,
      pattern_type: 'success',
      pattern_description: `Successful pattern: ${originalContent.optimizations.category}`,
      effectiveness_score: 0.8,
      times_used: 1,
      success_rate: 1.0,
      metadata: {
        readme_structure: originalContent.optimizations.readme.substring(0, 500),
        badges_used: originalContent.optimizations.badges,
        merge_time: Date.now() - pr.created_at
      }
    };

    await this.db.createPattern(pattern);
  }

  async getPublicStats() {
    return await this.db.getPublicStats();
  }

  async getPatterns(awesomeList = null) {
    return await this.db.getPatterns(awesomeList);
  }

  async verifyAdmin(adminKey) {
    return adminKey === process.env.ADMIN_KEY;
  }
}