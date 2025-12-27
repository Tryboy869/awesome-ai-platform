// server.js - AWESOME AI PLATFORM - Business Logic
import { createClient } from '@libsql/client';
import { marked } from 'marked';
import yaml from 'js-yaml';

export class BackendService {
  constructor() {
    this.db = null;
    this.useInMemory = false;
    this.inMemoryStore = {
      users: new Map(),
      repos: new Map(),
      prs: new Map(),
      patterns: new Map(),
      testimonials: new Map()
    };
    this.aiProviders = {
      openai: 'https://api.openai.com/v1',
      claude: 'https://api.anthropic.com/v1',
      gemini: 'https://generativelanguage.googleapis.com/v1',
      groq: 'https://api.groq.com/openai/v1',
      openrouter: 'https://openrouter.ai/api/v1'
    };
  }

  async init() {
    // Try Turso first, fallback to in-memory
    const tursoUrl = process.env.TURSO_DB_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;
    
    if (!tursoUrl || !tursoToken || tursoUrl === 'your_database_url' || tursoToken === 'your_turso_token') {
      console.log('⚠️  Turso not configured, using in-memory database');
      console.log('📝 To use persistent storage:');
      console.log('   1. Create Turso database: https://turso.tech');
      console.log('   2. Set TURSO_DB_URL in environment');
      console.log('   3. Set TURSO_AUTH_TOKEN in environment');
      this.useInMemory = true;
      await this.initInMemoryStore();
    } else {
      try {
        this.db = createClient({
          url: tursoUrl,
          authToken: tursoToken
        });
        await this.initDatabase();
        console.log('✅ Connected to Turso database');
      } catch (error) {
        console.error('❌ Turso connection failed:', error.message);
        console.log('⚠️  Falling back to in-memory database');
        this.useInMemory = true;
        await this.initInMemoryStore();
      }
    }
  }

  async initInMemoryStore() {
    console.log('✅ In-memory database initialized');
    console.log('⚠️  Data will be lost on server restart');
  }

  async initDatabase() {
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        github_username TEXT UNIQUE NOT NULL,
        github_token TEXT NOT NULL,
        ai_provider TEXT DEFAULT 'claude',
        ai_api_key TEXT,
        ai_model TEXT,
        credits_used INTEGER DEFAULT 0,
        credits_limit INTEGER DEFAULT 3,
        created_at INTEGER DEFAULT (strftime('%s', 'now'))
      )
    `);

    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS repos (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        github_repo_url TEXT NOT NULL,
        repo_name TEXT,
        score INTEGER DEFAULT 0,
        optimized INTEGER DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        FOREIGN KEY (user_id) REFERENCES users(id)
      )
    `);

    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS prs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        repo_id TEXT NOT NULL,
        awesome_list TEXT NOT NULL,
        pr_url TEXT,
        status TEXT DEFAULT 'pending',
        attempts INTEGER DEFAULT 1,
        credits_consumed INTEGER DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        merged_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (repo_id) REFERENCES repos(id)
      )
    `);

    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS patterns (
        id TEXT PRIMARY KEY,
        awesome_list TEXT NOT NULL,
        pattern_type TEXT DEFAULT 'generic',
        pattern_description TEXT NOT NULL,
        effectiveness_score REAL DEFAULT 0.5,
        times_used INTEGER DEFAULT 0,
        success_rate REAL DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        updated_at INTEGER DEFAULT (strftime('%s', 'now'))
      )
    `);

    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS testimonials (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        pr_url TEXT,
        rating INTEGER NOT NULL,
        comment TEXT,
        approved INTEGER DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        FOREIGN KEY (user_id) REFERENCES users(id)
      )
    `);
  }

  // === GITHUB INTEGRATION ===

  async validateGitHubToken(token) {
    try {
      const response = await fetch('https://api.github.com/user', {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });

      if (!response.ok) {
        return { valid: false, error: 'Invalid token' };
      }

      const user = await response.json();
      return { valid: true, username: user.login };
    } catch (error) {
      return { valid: false, error: error.message };
    }
  }

  async fetchUserRepos(token) {
    try {
      const response = await fetch('https://api.github.com/user/repos?per_page=100&sort=updated', {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });

      if (!response.ok) {
        throw new Error('Failed to fetch repos');
      }

      const repos = await response.json();
      return repos.map(repo => ({
        id: repo.id,
        name: repo.name,
        full_name: repo.full_name,
        url: repo.html_url,
        description: repo.description,
        stars: repo.stargazers_count,
        language: repo.language,
        license: repo.license?.spdx_id,
        updated_at: repo.updated_at
      }));
    } catch (error) {
      throw new Error(`GitHub API error: ${error.message}`);
    }
  }

  async fetchRepoContent(token, owner, repo, path) {
    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });

      if (!response.ok) {
        return null;
      }

      const data = await response.json();
      const content = Buffer.from(data.content, 'base64').toString('utf-8');
      return content;
    } catch (error) {
      return null;
    }
  }

  async fetchAwesomeListDocs(token, awesomeList) {
    const owner = awesomeList.includes('/') ? awesomeList.split('/')[0] : 'sindresorhus';
    const repo = awesomeList.includes('/') ? awesomeList.split('/')[1] : awesomeList;

    const docs = {
      readme: await this.fetchRepoContent(token, owner, repo, 'README.md'),
      contributing: await this.fetchRepoContent(token, owner, repo, 'CONTRIBUTING.md'),
      githubActions: []
    };

    const workflowsResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/.github/workflows`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    if (workflowsResponse.ok) {
      const workflows = await workflowsResponse.json();
      for (const workflow of workflows) {
        if (workflow.name.endsWith('.yml') || workflow.name.endsWith('.yaml')) {
          const content = await this.fetchRepoContent(token, owner, repo, `.github/workflows/${workflow.name}`);
          if (content) {
            docs.githubActions.push({ name: workflow.name, content });
          }
        }
      }
    }

    return docs;
  }

  async fetchSimilarMergedPRs(token, awesomeList, limit = 3) {
    const owner = awesomeList.includes('/') ? awesomeList.split('/')[0] : 'sindresorhus';
    const repo = awesomeList.includes('/') ? awesomeList.split('/')[1] : awesomeList;

    try {
      const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls?state=closed&per_page=${limit * 2}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });

      if (!response.ok) return [];

      const prs = await response.json();
      const merged = prs.filter(pr => pr.merged_at).slice(0, limit);

      return merged.map(pr => ({
        title: pr.title,
        body: pr.body,
        url: pr.html_url,
        merged_at: pr.merged_at
      }));
    } catch (error) {
      return [];
    }
  }

  // === AI INTEGRATION ===

  async callAI(provider, apiKey, model, prompt) {
    const endpoints = {
      openai: `${this.aiProviders.openai}/chat/completions`,
      claude: `${this.aiProviders.claude}/messages`,
      gemini: `${this.aiProviders.gemini}/models/${model}:generateContent?key=${apiKey}`,
      groq: `${this.aiProviders.groq}/chat/completions`,
      openrouter: `${this.aiProviders.openrouter}/chat/completions`
    };

    const headers = {
      'Content-Type': 'application/json'
    };

    if (provider === 'openai' || provider === 'groq' || provider === 'openrouter') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    } else if (provider === 'claude') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    }

    const body = this.buildAIRequest(provider, model, prompt);

    try {
      const response = await fetch(endpoints[provider], {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      });

      if (!response.ok) {
        const error = await response.text();
        throw new Error(`AI API error: ${error}`);
      }

      const data = await response.json();
      return this.parseAIResponse(provider, data);
    } catch (error) {
      throw new Error(`AI call failed: ${error.message}`);
    }
  }

  buildAIRequest(provider, model, prompt) {
    if (provider === 'claude') {
      return {
        model,
        max_tokens: 4000,
        messages: [{ role: 'user', content: prompt }]
      };
    } else if (provider === 'gemini') {
      return {
        contents: [{ parts: [{ text: prompt }] }]
      };
    } else {
      return {
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 4000,
        temperature: 0.7
      };
    }
  }

  parseAIResponse(provider, data) {
    if (provider === 'claude') {
      return data.content[0].text;
    } else if (provider === 'gemini') {
      return data.candidates[0].content.parts[0].text;
    } else {
      return data.choices[0].message.content;
    }
  }

  async fetchAIModels(provider, apiKey) {
    const modelEndpoints = {
      openai: 'https://api.openai.com/v1/models',
      claude: null,
      gemini: null,
      groq: 'https://api.groq.com/openai/v1/models',
      openrouter: 'https://openrouter.ai/api/v1/models'
    };

    const staticModels = {
      claude: [
        'claude-sonnet-4-20250514',
        'claude-opus-4-20250514',
        'claude-haiku-4-20250313'
      ],
      gemini: [
        'gemini-2.0-flash-exp',
        'gemini-1.5-pro',
        'gemini-1.5-flash'
      ]
    };

    if (staticModels[provider]) {
      return staticModels[provider];
    }

    try {
      const response = await fetch(modelEndpoints[provider], {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) return [];

      const data = await response.json();
      return data.data.map(m => m.id);
    } catch (error) {
      return [];
    }
  }

  // === SCORING & ANALYSIS ===

  async analyzeRepo(token, repoUrl, awesomeList) {
    const [owner, repo] = this.parseRepoUrl(repoUrl);
    
    const repoData = await this.fetchRepoContent(token, owner, repo, 'README.md');
    const license = await this.fetchRepoContent(token, owner, repo, 'LICENSE');
    const contributing = await this.fetchRepoContent(token, owner, repo, 'CONTRIBUTING.md');

    const repoInfo = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    }).then(r => r.json());

    const score = this.calculateScore({
      readme: repoData,
      license,
      contributing,
      stars: repoInfo.stargazers_count,
      lastUpdate: repoInfo.updated_at,
      description: repoInfo.description
    });

    const gaps = this.detectGaps({
      readme: repoData,
      license,
      contributing,
      stars: repoInfo.stargazers_count,
      lastUpdate: repoInfo.updated_at
    });

    return { score, gaps, repoInfo };
  }

  calculateScore(data) {
    let score = 0;

    if (data.readme && data.readme.length > 500) score += 20;
    if (data.license) score += 15;
    if (data.stars >= 10) score += 15;
    if (data.stars >= 50) score += 5;
    if (data.contributing) score += 10;
    
    const lastUpdate = new Date(data.lastUpdate);
    const monthsOld = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24 * 30);
    if (monthsOld < 6) score += 15;
    else if (monthsOld < 12) score += 10;

    if (data.readme) {
      if (data.readme.includes('## Installation')) score += 5;
      if (data.readme.includes('## Usage') || data.readme.includes('## Example')) score += 5;
      if (data.readme.includes('![')) score += 5;
      if (data.readme.match(/```/g)?.length >= 2) score += 5;
    }

    if (data.description && data.description.length > 20) score += 5;

    return Math.min(score, 100);
  }

  detectGaps(data) {
    const gaps = [];

    if (!data.readme || data.readme.length < 500) {
      gaps.push({ type: 'README', severity: 'high', message: 'README too short or missing' });
    }
    if (!data.license) {
      gaps.push({ type: 'LICENSE', severity: 'high', message: 'No license file detected' });
    }
    if (data.stars < 10) {
      gaps.push({ type: 'STARS', severity: 'medium', message: 'Low star count (< 10)' });
    }
    
    const monthsOld = (Date.now() - new Date(data.lastUpdate)) / (1000 * 60 * 60 * 24 * 30);
    if (monthsOld > 6) {
      gaps.push({ type: 'MAINTENANCE', severity: 'medium', message: 'Last update > 6 months ago' });
    }

    if (data.readme && !data.readme.includes('## Installation')) {
      gaps.push({ type: 'DOCUMENTATION', severity: 'medium', message: 'Missing Installation section' });
    }
    if (data.readme && !data.readme.includes('## Usage')) {
      gaps.push({ type: 'DOCUMENTATION', severity: 'medium', message: 'Missing Usage/Examples section' });
    }

    return gaps;
  }

  parseRepoUrl(url) {
    const match = url.match(/github\.com\/([^\/]+)\/([^\/]+)/);
    if (!match) throw new Error('Invalid GitHub URL');
    return [match[1], match[2].replace('.git', '')];
  }

  // === OPTIMIZATION ===

  async optimizeRepo(user, repoUrl, awesomeList) {
    try {
      const docs = await this.fetchAwesomeListDocs(user.github_token, awesomeList);
      const similarPRs = await this.fetchSimilarMergedPRs(user.github_token, awesomeList);
      const patterns = await this.getPatterns(awesomeList);

      const prompt = this.buildOptimizationPrompt(repoUrl, awesomeList, docs, similarPRs, patterns);

      const aiResponse = await this.callAI(
        user.ai_provider,
        user.ai_api_key,
        user.ai_model,
        prompt
      );

      // AI response is already parsed JSON object
      if (typeof aiResponse === 'string') {
        throw new Error('AI returned string instead of JSON object');
      }

      // Validate response structure
      if (!aiResponse.optimizations || !aiResponse.optimizations.prTitle) {
        throw new Error('Invalid optimization response structure');
      }

      return aiResponse;
    } catch (error) {
      console.error('Optimization error:', error);
      throw new Error(`Failed to generate optimizations: ${error.message}`);
    }
  }

  buildOptimizationPrompt(repoUrl, awesomeList, docs, similarPRs, patterns) {
    return `You are an expert in getting projects accepted into awesome lists with 5+ years experience.

MISSION: Optimize GitHub repo for awesome list "${awesomeList}"

SOURCES OF TRUTH (IN ORDER):
1. Official awesome documentation (sindresorhus/awesome)
2. Target list documentation:
${docs.contributing ? `CONTRIBUTING.md:\n${docs.contributing}\n` : ''}
${docs.readme ? `README.md guidelines:\n${docs.readme.substring(0, 2000)}\n` : ''}

3. GitHub Actions (CRITICAL - these are exact rules PR must pass):
${docs.githubActions.map(w => `${w.name}:\n${w.content.substring(0, 1000)}`).join('\n\n')}

4. Recently merged PRs (learn from successful patterns):
${similarPRs.map(pr => `Title: ${pr.title}\nDescription: ${pr.body?.substring(0, 300)}`).join('\n\n')}

5. Collective memory patterns:
${patterns.map(p => `- ${p.pattern_description} (success rate: ${(p.success_rate * 100).toFixed(0)}%)`).join('\n')}

IMPORTANT: The awesome badge/branding refers to the OFFICIAL awesome badge (https://awesome.re), NOT regular GitHub badges.

REPO TO OPTIMIZE: ${repoUrl}

CRITICAL: You MUST respond with ONLY valid JSON. No markdown, no code blocks, no explanation before or after. Just pure JSON.

TASK: Generate comprehensive optimizations in this EXACT JSON format:

{
  "score": 75,
  "gaps": [
    {"type": "README", "severity": "high", "message": "README too short or missing"}
  ],
  "optimizations": {
    "readme": "Complete optimized README content here with all sections",
    "license": "MIT",
    "addAwesomeBadge": true,
    "badges": ["stars", "license", "ci"],
    "examples": ["Example code 1", "Example code 2"],
    "category": "Best category in awesome list",
    "prTitle": "Add project-name - Brief description",
    "prDescription": "Detailed PR description explaining why this project should be added"
  },
  "reasoning": "Explanation of why these changes will help PR acceptance"
}

RESPOND WITH ONLY THE JSON OBJECT ABOVE. NO MARKDOWN CODE BLOCKS. NO EXTRA TEXT.`;
  }

  async getPatterns(awesomeList) {
    const result = await this.db.execute({
      sql: 'SELECT * FROM patterns WHERE awesome_list = ? OR pattern_type = ? ORDER BY effectiveness_score DESC LIMIT 10',
      args: [awesomeList, 'generic']
    });
    return result.rows;
  }

  // === PR MANAGEMENT ===

  async commitOptimizations(token, repoUrl, optimizations, generateChangelog) {
    const [owner, repo] = this.parseRepoUrl(repoUrl);
    
    const branch = `awesome-optimization-${Date.now()}`;
    
    const mainBranchResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/main`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });
    
    if (!mainBranchResponse.ok) {
      throw new Error('Failed to get main branch');
    }
    
    const mainBranch = await mainBranchResponse.json();
    const baseSha = mainBranch.object.sha;
    
    const newBranchResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ref: `refs/heads/${branch}`,
        sha: baseSha
      })
    });
    
    if (!newBranchResponse.ok) {
      throw new Error('Failed to create branch');
    }
    
    const files = [];
    
    if (optimizations.readme) {
      files.push({
        path: 'README.md',
        content: optimizations.readme
      });
    }
    
    if (optimizations.license) {
      const licenseTemplate = await this.getLicenseTemplate(optimizations.license);
      files.push({
        path: 'LICENSE',
        content: licenseTemplate
      });
    }
    
    if (generateChangelog) {
      const changelog = this.generateChangelog(optimizations);
      files.push({
        path: 'CHANGELOG-OPTIMIZATION.md',
        content: changelog
      });
    }
    
    const treeItems = [];
    for (const file of files) {
      const blobResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/blobs`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          content: file.content,
          encoding: 'utf-8'
        })
      });
      
      const blob = await blobResponse.json();
      
      treeItems.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blob.sha
      });
    }
    
    const treeResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        base_tree: baseSha,
        tree: treeItems
      })
    });
    
    const tree = await treeResponse.json();
    
    const commitResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: `Optimize for ${optimizations.awesomeList || 'awesome list'}\n\nAutomated optimization by Awesome AI Platform`,
        tree: tree.sha,
        parents: [baseSha]
      })
    });
    
    const commit = await commitResponse.json();
    
    await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sha: commit.sha
      })
    });
    
    return { branch, commit: commit.sha };
  }

  async createPR(token, repoUrl, awesomeList, optimizations, branch) {
    const [owner, repo] = this.parseRepoUrl(repoUrl);
    const [targetOwner, targetRepo] = awesomeList.includes('/') 
      ? [awesomeList.split('/')[0], awesomeList.split('/')[1]]
      : ['sindresorhus', awesomeList];

    const prData = {
      title: optimizations.prTitle,
      body: optimizations.prDescription,
      head: `${owner}:${branch}`,
      base: 'main'
    };

    const response = await fetch(`https://api.github.com/repos/${targetOwner}/${targetRepo}/pulls`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(prData)
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to create PR');
    }

    return await response.json();
  }

  async getLicenseTemplate(licenseType) {
    const templates = {
      'MIT': `MIT License

Copyright (c) ${new Date().getFullYear()}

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

Copyright ${new Date().getFullYear()}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.`,
      'GPL-3.0': `GNU GENERAL PUBLIC LICENSE
Version 3, 29 June 2007

Copyright (C) ${new Date().getFullYear()}

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License.`
    };
    
    return templates[licenseType] || templates['MIT'];
  }

  generateChangelog(optimizations) {
    const date = new Date().toISOString().split('T')[0];
    
    let changelog = `# Optimization Changelog - ${date}\n\n`;
    changelog += `## Changes Made for ${optimizations.awesomeList || 'Awesome List'}\n\n`;
    
    if (optimizations.readme) {
      changelog += `### README.md\n`;
      changelog += `- Complete rewrite with proper sections\n`;
      changelog += `- Added Quick Start section\n`;
      changelog += `- Added usage examples\n`;
      changelog += `- Improved documentation structure\n\n`;
    }
    
    if (optimizations.license) {
      changelog += `### LICENSE\n`;
      changelog += `- Updated to ${optimizations.license}\n\n`;
    }
    
    if (optimizations.addAwesomeBadge) {
      changelog += `### Awesome Badge\n`;
      changelog += `- Added official awesome.re badge\n\n`;
    }
    
    if (optimizations.badges && optimizations.badges.length > 0) {
      changelog += `### Badges\n`;
      optimizations.badges.forEach(badge => {
        changelog += `- Added ${badge} badge\n`;
      });
      changelog += `\n`;
    }
    
    changelog += `## Why These Changes\n\n`;
    changelog += optimizations.reasoning || 'Automated optimization based on awesome list requirements.\n\n';
    
    changelog += `---\n\n`;
    changelog += `Generated by Awesome AI Platform\n`;
    
    return changelog;
  }

  async monitorPR(token, prUrl, userId, prId, maxAttempts = 3) {
    let attempts = 0;
    
    const checkInterval = setInterval(async () => {
      try {
        const prData = await this.fetchPRStatus(token, prUrl);
        
        if (prData.merged) {
          clearInterval(checkInterval);
          await this.updatePRStatus(prId, 'merged');
          await this.learnFromSuccess(prData);
          return;
        }
        
        if (prData.state === 'closed' && !prData.merged) {
          clearInterval(checkInterval);
          await this.updatePRStatus(prId, 'rejected');
          return;
        }
        
        const feedback = await this.extractFeedback(prData);
        
        if (feedback && attempts < maxAttempts) {
          attempts++;
          
          await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));
          
          const corrections = await this.generateCorrections(token, prUrl, feedback);
          await this.applyCorrections(token, prUrl, corrections);
          
          await this.updatePRAttempts(prId, attempts);
        }
        
        if (attempts >= maxAttempts && prData.state === 'open') {
          clearInterval(checkInterval);
          await this.updatePRStatus(prId, 'rejected');
        }
      } catch (error) {
        console.error('PR monitoring error:', error);
      }
    }, 10 * 60 * 1000);
  }

  async fetchPRStatus(token, prUrl) {
    const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/');
    
    const response = await fetch(apiUrl, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });
    
    return await response.json();
  }

  async extractFeedback(prData) {
    if (!prData.comments || prData.comments === 0) return null;
    
    const commentsUrl = prData.comments_url;
    const response = await fetch(commentsUrl);
    const comments = await response.json();
    
    const maintainerComments = comments.filter(c => 
      c.author_association === 'OWNER' || 
      c.author_association === 'COLLABORATOR' ||
      c.author_association === 'MEMBER'
    );
    
    if (maintainerComments.length === 0) return null;
    
    return {
      type: this.classifyFeedback(maintainerComments[0].body),
      message: maintainerComments[0].body
    };
  }

  classifyFeedback(comment) {
    const lower = comment.toLowerCase();
    
    if (lower.includes('description') || lower.includes('clarify')) {
      return 'REQUEST_CLARIFICATION';
    }
    if (lower.includes('format') || lower.includes('style')) {
      return 'FORMAT_ISSUE';
    }
    if (lower.includes('duplicate') || lower.includes('already exists')) {
      return 'DUPLICATE';
    }
    if (lower.includes('category') || lower.includes('section')) {
      return 'WRONG_CATEGORY';
    }
    
    return 'REQUEST_CHANGES';
  }

  async generateCorrections(token, prUrl, feedback) {
    return {
      type: 'update_description',
      content: `Updated based on feedback: ${feedback.message}`
    };
  }

  async applyCorrections(token, prUrl, corrections) {
    const apiUrl = prUrl.replace('github.com', 'api.github.com/repos').replace('/pull/', '/pulls/');
    
    await fetch(apiUrl, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        body: corrections.content
      })
    });
  }

  async learnFromSuccess(prData) {
    console.log('Learning from successful PR:', prData.html_url);
  }

  // === DATABASE OPERATIONS ===

  async createUser(githubUsername, githubToken) {
    const id = this.generateId();
    
    if (this.useInMemory) {
      this.inMemoryStore.users.set(githubUsername, {
        id,
        github_username: githubUsername,
        github_token: githubToken,
        ai_provider: null,
        ai_api_key: null,
        ai_model: null,
        credits_used: 0,
        credits_limit: 3,
        created_at: Date.now()
      });
      return id;
    }
    
    await this.db.execute({
      sql: 'INSERT INTO users (id, github_username, github_token) VALUES (?, ?, ?)',
      args: [id, githubUsername, githubToken]
    });
    return id;
  }

  async getUser(githubUsername) {
    if (this.useInMemory) {
      return this.inMemoryStore.users.get(githubUsername) || null;
    }
    
    const result = await this.db.execute({
      sql: 'SELECT * FROM users WHERE github_username = ?',
      args: [githubUsername]
    });
    return result.rows[0];
  }

  async checkAdminStatus(userId) {
    if (this.useInMemory) {
      for (const user of this.inMemoryStore.users.values()) {
        if (user.id === userId) {
          return user.is_admin === true;
        }
      }
      return false;
    }
    
    const result = await this.db.execute({
      sql: 'SELECT is_admin FROM users WHERE id = ?',
      args: [userId]
    });
    
    return result.rows[0]?.is_admin === 1;
  }

  async getUserCredits(userId) {
    const isAdmin = await this.checkAdminStatus(userId);
    
    if (isAdmin) {
      return {
        credits_used: 0,
        credits_limit: 999999,
        is_admin: true
      };
    }
    
    if (this.useInMemory) {
      for (const user of this.inMemoryStore.users.values()) {
        if (user.id === userId) {
          return {
            credits_used: user.credits_used || 0,
            credits_limit: user.credits_limit || 3
          };
        }
      }
      return { credits_used: 0, credits_limit: 3 };
    }
    
    const result = await this.db.execute({
      sql: 'SELECT credits_used, credits_limit FROM users WHERE id = ?',
      args: [userId]
    });
    
    return result.rows[0];
  }

  async updateUserAIConfig(userId, provider, apiKey, model) {
    if (this.useInMemory) {
      for (const [username, user] of this.inMemoryStore.users.entries()) {
        if (user.id === userId) {
          user.ai_provider = provider;
          user.ai_api_key = apiKey;
          user.ai_model = model;
          this.inMemoryStore.users.set(username, user);
          return;
        }
      }
      return;
    }
    
    await this.db.execute({
      sql: 'UPDATE users SET ai_provider = ?, ai_api_key = ?, ai_model = ? WHERE id = ?',
      args: [provider, apiKey, model, userId]
    });
  }

  async getStats() {
    if (this.useInMemory) {
      const totalPrs = this.inMemoryStore.prs.size;
      let mergedPrs = 0;
      
      for (const pr of this.inMemoryStore.prs.values()) {
        if (pr.status === 'merged') mergedPrs++;
      }
      
      return {
        total_prs: totalPrs,
        merged_prs: mergedPrs,
        success_rate: totalPrs > 0 ? ((mergedPrs / totalPrs) * 100).toFixed(1) : 0,
        total_users: this.inMemoryStore.users.size
      };
    }
    
    const stats = await this.db.execute('SELECT COUNT(*) as total_prs FROM prs');
    const merged = await this.db.execute('SELECT COUNT(*) as merged_prs FROM prs WHERE status = ?', ['merged']);
    const users = await this.db.execute('SELECT COUNT(*) as total_users FROM users');

    return {
      total_prs: stats.rows[0].total_prs,
      merged_prs: merged.rows[0].merged_prs,
      success_rate: stats.rows[0].total_prs > 0 ? (merged.rows[0].merged_prs / stats.rows[0].total_prs * 100).toFixed(1) : 0,
      total_users: users.rows[0].total_users
    };
  }

  async getPatterns(awesomeList) {
    if (this.useInMemory) {
      const patterns = [];
      for (const pattern of this.inMemoryStore.patterns.values()) {
        if (pattern.awesome_list === awesomeList || pattern.pattern_type === 'generic') {
          patterns.push(pattern);
        }
      }
      return patterns.sort((a, b) => b.effectiveness_score - a.effectiveness_score).slice(0, 10);
    }
    
    const result = await this.db.execute({
      sql: 'SELECT * FROM patterns WHERE awesome_list = ? OR pattern_type = ? ORDER BY effectiveness_score DESC LIMIT 10',
      args: [awesomeList, 'generic']
    });
    return result.rows;
  }

  generateId() {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  // === HEALTH CHECK ===

  async healthCheck() {
    try {
      if (this.useInMemory) {
        return { 
          success: true, 
          status: 'healthy', 
          database: 'in-memory',
          warning: 'Using in-memory storage. Data will be lost on restart.',
          timestamp: Date.now() 
        };
      }
      
      await this.db.execute('SELECT 1');
      return { 
        success: true, 
        status: 'healthy', 
        database: 'turso',
        timestamp: Date.now() 
      };
    } catch (error) {
      return { 
        success: false, 
        status: 'unhealthy', 
        database: this.useInMemory ? 'in-memory' : 'turso',
        error: error.message 
      };
    }
  }
}