// server.js - AWESOME AI PLATFORM - Backend Service
import { createClient } from '@libsql/client';
import dotenv from 'dotenv';

dotenv.config();

export class BackendService {
  constructor() {
    this.db = null;
    this.useInMemory = false;
    this.inMemoryData = {
      users: new Map(),
      repos: new Map(),
      prs: new Map(),
      patterns: new Map()
    };
  }

  async init() {
    try {
      if (process.env.TURSO_DB_URL && process.env.TURSO_AUTH_TOKEN) {
        this.db = createClient({
          url: process.env.TURSO_DB_URL,
          authToken: process.env.TURSO_AUTH_TOKEN
        });
        
        await this.createTables();
        console.log('✅ Turso database connected');
      } else {
        console.log('⚠️  Using in-memory database (no Turso credentials)');
        this.useInMemory = true;
      }
    } catch (error) {
      console.error('❌ Database init failed, using in-memory:', error.message);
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
    return `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  // ==================== USERS ====================

  async createUser(githubUsername, githubToken) {
    const userId = this.generateId();
    const now = Date.now();

    if (this.useInMemory) {
      const user = {
        id: userId,
        github_username: githubUsername,
        github_token: githubToken,
        ai_provider: null,
        ai_api_key: null,
        ai_model: null,
        credits_used: 0,
        credits_limit: 3,
        is_admin: 0,
        created_at: now,
        updated_at: now
      };
      this.inMemoryData.users.set(userId, user);
      return user;
    }

    await this.db.execute({
      sql: `INSERT INTO users (id, github_username, github_token, created_at, updated_at) 
            VALUES (?, ?, ?, ?, ?)`,
      args: [userId, githubUsername, githubToken, now, now]
    });

    return this.getUser(userId);
  }

  async getUser(identifier) {
    if (this.useInMemory) {
      for (const user of this.inMemoryData.users.values()) {
        if (user.id === identifier || user.github_username === identifier) {
          return user;
        }
      }
      return null;
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM users WHERE id = ? OR github_username = ? LIMIT 1`,
      args: [identifier, identifier]
    });

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  async updateUser(userId, updates) {
    const now = Date.now();

    if (this.useInMemory) {
      const user = this.inMemoryData.users.get(userId);
      if (!user) return null;
      
      Object.assign(user, updates, { updated_at: now });
      return user;
    }

    const setClauses = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = [...Object.values(updates), now, userId];

    await this.db.execute({
      sql: `UPDATE users SET ${setClauses}, updated_at = ? WHERE id = ?`,
      args: values
    });

    return this.getUser(userId);
  }

  async validateGitHubToken(token) {
    try {
      const response = await fetch('https://api.github.com/user', {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github+json'
        }
      });

      if (!response.ok) return null;

      const userData = await response.json();
      return userData.login;
    } catch (error) {
      return null;
    }
  }

  // ==================== REPOS ====================

  async createRepo(userId, repoData) {
    const repoId = this.generateId();
    const now = Date.now();

    if (this.useInMemory) {
      const repo = {
        id: repoId,
        user_id: userId,
        github_repo_url: repoData.url,
        repo_name: repoData.name,
        score: 0,
        optimized: 0,
        created_at: now
      };
      this.inMemoryData.repos.set(repoId, repo);
      return repo;
    }

    await this.db.execute({
      sql: `INSERT INTO repos (id, user_id, github_repo_url, repo_name, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      args: [repoId, userId, repoData.url, repoData.name, now]
    });

    return this.getRepo(repoId);
  }

  async getRepo(repoId) {
    if (this.useInMemory) {
      return this.inMemoryData.repos.get(repoId) || null;
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM repos WHERE id = ? LIMIT 1`,
      args: [repoId]
    });

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  async getUserRepos(userId) {
    if (this.useInMemory) {
      return Array.from(this.inMemoryData.repos.values()).filter(r => r.user_id === userId);
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM repos WHERE user_id = ? ORDER BY created_at DESC`,
      args: [userId]
    });

    return result.rows;
  }

  async updateRepo(repoId, updates) {
    if (this.useInMemory) {
      const repo = this.inMemoryData.repos.get(repoId);
      if (!repo) return null;
      
      Object.assign(repo, updates);
      return repo;
    }

    const setClauses = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = [...Object.values(updates), repoId];

    await this.db.execute({
      sql: `UPDATE repos SET ${setClauses} WHERE id = ?`,
      args: values
    });

    return this.getRepo(repoId);
  }

  // ==================== PRS ====================

  async createPR(userId, repoId, prData) {
    const prId = this.generateId();
    const now = Date.now();

    if (this.useInMemory) {
      const pr = {
        id: prId,
        user_id: userId,
        repo_id: repoId,
        awesome_list: prData.awesomeList,
        pr_url: prData.prUrl || null,
        status: 'pending',
        attempts: 1,
        credits_consumed: prData.creditsConsumed || 0,
        original_content: JSON.stringify(prData.originalContent || {}),
        created_at: now,
        merged_at: null
      };
      this.inMemoryData.prs.set(prId, pr);
      return pr;
    }

    await this.db.execute({
      sql: `INSERT INTO prs (id, user_id, repo_id, awesome_list, pr_url, credits_consumed, original_content, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        prId, 
        userId, 
        repoId, 
        prData.awesomeList, 
        prData.prUrl || null,
        prData.creditsConsumed || 0,
        JSON.stringify(prData.originalContent || {}),
        now
      ]
    });

    return this.getPR(prId);
  }

  async getPR(prId) {
    if (this.useInMemory) {
      return this.inMemoryData.prs.get(prId) || null;
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM prs WHERE id = ? LIMIT 1`,
      args: [prId]
    });

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  async getPRByUrl(prUrl) {
    if (this.useInMemory) {
      for (const pr of this.inMemoryData.prs.values()) {
        if (pr.pr_url === prUrl) return pr;
      }
      return null;
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM prs WHERE pr_url = ? LIMIT 1`,
      args: [prUrl]
    });

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  async getUserPRs(userId) {
    if (this.useInMemory) {
      return Array.from(this.inMemoryData.prs.values())
        .filter(pr => pr.user_id === userId)
        .sort((a, b) => b.created_at - a.created_at);
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM prs WHERE user_id = ? ORDER BY created_at DESC`,
      args: [userId]
    });

    return result.rows;
  }

  async getActivePRs() {
    if (this.useInMemory) {
      return Array.from(this.inMemoryData.prs.values())
        .filter(pr => pr.status === 'pending');
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM prs WHERE status = 'pending'`
    });

    return result.rows;
  }

  async updatePR(prId, updates) {
    if (this.useInMemory) {
      const pr = this.inMemoryData.prs.get(prId);
      if (!pr) return null;
      
      Object.assign(pr, updates);
      return pr;
    }

    const setClauses = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = [...Object.values(updates), prId];

    await this.db.execute({
      sql: `UPDATE prs SET ${setClauses} WHERE id = ?`,
      args: values
    });

    return this.getPR(prId);
  }

  // ==================== PATTERNS ====================

  async createPattern(patternData) {
    const patternId = this.generateId();
    const now = Date.now();

    if (this.useInMemory) {
      const pattern = {
        id: patternId,
        awesome_list: patternData.awesome_list,
        pattern_type: patternData.pattern_type || 'generic',
        pattern_description: patternData.pattern_description,
        effectiveness_score: patternData.effectiveness_score || 0.5,
        times_used: patternData.times_used || 0,
        success_rate: patternData.success_rate || 0,
        metadata: JSON.stringify(patternData.metadata || {}),
        created_at: now,
        updated_at: now
      };
      this.inMemoryData.patterns.set(patternId, pattern);
      return pattern;
    }

    await this.db.execute({
      sql: `INSERT INTO patterns (id, awesome_list, pattern_type, pattern_description, 
            effectiveness_score, times_used, success_rate, metadata, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        patternId,
        patternData.awesome_list,
        patternData.pattern_type || 'generic',
        patternData.pattern_description,
        patternData.effectiveness_score || 0.5,
        patternData.times_used || 0,
        patternData.success_rate || 0,
        JSON.stringify(patternData.metadata || {}),
        now,
        now
      ]
    });

    return this.getPattern(patternId);
  }

  async getPattern(patternId) {
    if (this.useInMemory) {
      return this.inMemoryData.patterns.get(patternId) || null;
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM patterns WHERE id = ? LIMIT 1`,
      args: [patternId]
    });

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  async getPatternsByAwesomeList(awesomeList) {
    if (this.useInMemory) {
      return Array.from(this.inMemoryData.patterns.values())
        .filter(p => p.awesome_list === awesomeList || p.pattern_type === 'generic')
        .sort((a, b) => b.effectiveness_score - a.effectiveness_score);
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM patterns 
            WHERE awesome_list = ? OR pattern_type = 'generic'
            ORDER BY effectiveness_score DESC`,
      args: [awesomeList]
    });

    return result.rows;
  }

  async getAllPatterns(limit = 100) {
    if (this.useInMemory) {
      return Array.from(this.inMemoryData.patterns.values())
        .sort((a, b) => b.effectiveness_score - a.effectiveness_score)
        .slice(0, limit);
    }

    const result = await this.db.execute({
      sql: `SELECT * FROM patterns ORDER BY effectiveness_score DESC LIMIT ?`,
      args: [limit]
    });

    return result.rows;
  }

  async updatePattern(patternId, updates) {
    const now = Date.now();

    if (this.useInMemory) {
      const pattern = this.inMemoryData.patterns.get(patternId);
      if (!pattern) return null;
      
      Object.assign(pattern, updates, { updated_at: now });
      return pattern;
    }

    const setClauses = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = [...Object.values(updates), now, patternId];

    await this.db.execute({
      sql: `UPDATE patterns SET ${setClauses}, updated_at = ? WHERE id = ?`,
      args: values
    });

    return this.getPattern(patternId);
  }

  // ==================== GITHUB OPERATIONS ====================

  async fetchUserRepos(githubToken) {
    try {
      const response = await fetch('https://api.github.com/user/repos?sort=updated&per_page=100', {
        headers: {
          'Authorization': `Bearer ${githubToken}`,
          'Accept': 'application/vnd.github+json'
        }
      });

      if (!response.ok) {
        throw new Error(`GitHub API error: ${response.status}`);
      }

      const repos = await response.json();
      
      return repos.map(repo => ({
        name: repo.name,
        full_name: repo.full_name,
        description: repo.description,
        url: repo.html_url,
        stars: repo.stargazers_count,
        language: repo.language,
        license: repo.license?.spdx_id || null,
        updated_at: repo.updated_at
      }));
    } catch (error) {
      throw new Error(`Failed to fetch repos: ${error.message}`);
    }
  }

  async fetchRepoContent(githubToken, owner, repo, path) {
    try {
      const response = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/contents/${path}`,
        {
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json'
          }
        }
      );

      if (!response.ok) {
        if (response.status === 404) return null;
        throw new Error(`GitHub API error: ${response.status}`);
      }

      const data = await response.json();
      
      if (data.content) {
        return Buffer.from(data.content, 'base64').toString('utf-8');
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }

  async createGitHubBranch(githubToken, owner, repo, newBranch, baseBranch = 'main') {
    try {
      const baseRef = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${baseBranch}`,
        {
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json'
          }
        }
      ).then(r => r.json());

      const response = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/refs`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            ref: `refs/heads/${newBranch}`,
            sha: baseRef.object.sha
          })
        }
      );

      return response.ok;
    } catch (error) {
      throw new Error(`Failed to create branch: ${error.message}`);
    }
  }

  async commitToGitHub(githubToken, owner, repo, branch, files, message) {
    try {
      const latestCommit = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${branch}`,
        {
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json'
          }
        }
      ).then(r => r.json());

      const commitSha = latestCommit.object.sha;

      const baseTree = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/commits/${commitSha}`,
        {
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json'
          }
        }
      ).then(r => r.json()).then(c => c.tree.sha);

      const blobs = await Promise.all(
        files.map(async file => {
          const blob = await fetch(
            `https://api.github.com/repos/${owner}/${repo}/git/blobs`,
            {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${githubToken}`,
                'Accept': 'application/vnd.github+json',
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                content: file.content,
                encoding: 'utf-8'
              })
            }
          ).then(r => r.json());

          return {
            path: file.path,
            mode: '100644',
            type: 'blob',
            sha: blob.sha
          };
        })
      );

      const newTree = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/trees`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            base_tree: baseTree,
            tree: blobs
          })
        }
      ).then(r => r.json());

      const newCommit = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/commits`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message,
            tree: newTree.sha,
            parents: [commitSha]
          })
        }
      ).then(r => r.json());

      await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${branch}`,
        {
          method: 'PATCH',
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            sha: newCommit.sha
          })
        }
      );

      return true;
    } catch (error) {
      throw new Error(`Failed to commit: ${error.message}`);
    }
  }

  async createPullRequest(githubToken, owner, repo, prData) {
    try {
      const response = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/pulls`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            title: prData.title,
            body: prData.body,
            head: prData.head,
            base: prData.base || 'main'
          })
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to create PR');
      }

      return response.json();
    } catch (error) {
      throw new Error(`Failed to create PR: ${error.message}`);
    }
  }

  async getPRStatus(githubToken, prUrl) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/');
      
      const response = await fetch(apiUrl, {
        headers: {
          'Authorization': `Bearer ${githubToken}`,
          'Accept': 'application/vnd.github+json'
        }
      });

      if (!response.ok) return null;

      return response.json();
    } catch (error) {
      return null;
    }
  }

  async getPRComments(githubToken, prUrl) {
    try {
      const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/') + '/comments';
      
      const response = await fetch(apiUrl, {
        headers: {
          'Authorization': `Bearer ${githubToken}`,
          'Accept': 'application/vnd.github+json'
        }
      });

      if (!response.ok) return [];

      return response.json();
    } catch (error) {
      return [];
    }
  }

  // ==================== AI OPERATIONS ====================

  async fetchAvailableModels(provider, apiKey) {
    const providers = {
      openai: async () => {
        const response = await fetch('https://api.openai.com/v1/models', {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        });
        
        if (!response.ok) throw new Error('Invalid OpenAI API key');
        
        const data = await response.json();
        return data.data
          .filter(m => m.id.includes('gpt'))
          .map(m => ({ id: m.id, name: m.id }));
      },

      claude: async () => {
        // Claude doesn't have a models endpoint, return known models
        return [
          { id: 'claude-opus-4-20250514', name: 'Claude Opus 4' },
          { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4 (Recommended)' },
          { id: 'claude-haiku-4-20250301', name: 'Claude Haiku 4 (Fast)' }
        ];
      },

      gemini: async () => {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1/models?key=${apiKey}`
        );
        
        if (!response.ok) throw new Error('Invalid Gemini API key');
        
        const data = await response.json();
        return data.models
          .filter(m => m.name.includes('gemini'))
          .map(m => ({ id: m.name.split('/')[1], name: m.displayName }));
      },

      groq: async () => {
        const response = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        });
        
        if (!response.ok) throw new Error('Invalid Groq API key');
        
        const data = await response.json();
        return data.data.map(m => ({ id: m.id, name: m.id }));
      },

      openrouter: async () => {
        const response = await fetch('https://openrouter.ai/api/v1/models', {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        });
        
        if (!response.ok) throw new Error('Invalid OpenRouter API key');
        
        const data = await response.json();
        return data.data
          .slice(0, 20)
          .map(m => ({ id: m.id, name: m.name }));
      }
    };

    if (!providers[provider]) {
      throw new Error(`Unsupported AI provider: ${provider}`);
    }

    return providers[provider]();
  }

  async callAI(provider, apiKey, model, prompt) {
    const providers = {
      openai: async () => {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: model || 'gpt-4-turbo-preview',
            messages: [{ role: 'user', content: prompt }],
            response_format: { type: 'json_object' }
          })
        });

        if (!response.ok) {
          throw new Error(`OpenAI API error: ${response.status}`);
        }

        const data = await response.json();
        return data.choices[0].message.content;
      },

      claude: async () => {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: model || 'claude-sonnet-4-20250514',
            max_tokens: 4000,
            messages: [{ role: 'user', content: prompt }]
          })
        });

        if (!response.ok) {
          throw new Error(`Claude API error: ${response.status}`);
        }

        const data = await response.json();
        return data.content[0].text;
      },

      gemini: async () => {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1/models/${model || 'gemini-pro'}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }]
            })
          }
        );

        if (!response.ok) {
          throw new Error(`Gemini API error: ${response.status}`);
        }

        const data = await response.json();
        return data.candidates[0].content.parts[0].text;
      },

      groq: async () => {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: model || 'llama-3.3-70b-versatile',
            messages: [{ role: 'user', content: prompt }]
          })
        });

        if (!response.ok) {
          throw new Error(`Groq API error: ${response.status}`);
        }

        const data = await response.json();
        return data.choices[0].message.content;
      },

      openrouter: async () => {
        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: model || 'meta-llama/llama-3.2-3b-instruct:free',
            messages: [{ role: 'user', content: prompt }]
          })
        });

        if (!response.ok) {
          throw new Error(`OpenRouter API error: ${response.status}`);
        }

        const data = await response.json();
        return data.choices[0].message.content;
      }
    };

    if (!providers[provider]) {
      throw new Error(`Unsupported AI provider: ${provider}`);
    }

    return providers[provider]();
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
      throw new Error(`Failed to parse AI response: ${error.message}`);
    }
  }

  // ==================== STATS ====================

  async getStats() {
    if (this.useInMemory) {
      const totalPRs = this.inMemoryData.prs.size;
      const mergedPRs = Array.from(this.inMemoryData.prs.values()).filter(pr => pr.status === 'merged').length;
      const pendingPRs = Array.from(this.inMemoryData.prs.values()).filter(pr => pr.status === 'pending').length;
      const totalUsers = this.inMemoryData.users.size;
      const totalPatterns = this.inMemoryData.patterns.size;

      return {
        totalPRs,
        mergedPRs,
        pendingPRs,
        successRate: totalPRs > 0 ? Math.round((mergedPRs / totalPRs) * 100) : 0,
        totalUsers,
        totalPatterns
      };
    }

    const [prsResult, usersResult, patternsResult] = await Promise.all([
      this.db.execute('SELECT COUNT(*) as total, SUM(CASE WHEN status = "merged" THEN 1 ELSE 0 END) as merged, SUM(CASE WHEN status = "pending" THEN 1 ELSE 0 END) as pending FROM prs'),
      this.db.execute('SELECT COUNT(*) as total FROM users'),
      this.db.execute('SELECT COUNT(*) as total FROM patterns')
    ]);

    const prs = prsResult.rows[0];
    const users = usersResult.rows[0];
    const patterns = patternsResult.rows[0];

    return {
      totalPRs: prs.total,
      mergedPRs: prs.merged,
      pendingPRs: prs.pending,
      successRate: prs.total > 0 ? Math.round((prs.merged / prs.total) * 100) : 0,
      totalUsers: users.total,
      totalPatterns: patterns.total
    };
  }

  async healthCheck() {
    return {
      success: true,
      timestamp: Date.now(),
      database: this.useInMemory ? 'in-memory' : 'turso',
      status: 'healthy'
    };
  }
}