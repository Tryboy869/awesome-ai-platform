# 🚀 Awesome AI Platform

**AI-powered platform to optimize and automatically submit GitHub repositories to awesome lists**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

---

## ✨ Features

- **AI-Powered Analysis**: Analyzes your repository against awesome list requirements
- **Auto-Optimization**: Generates optimized README, adds badges, and formats everything perfectly
- **Automated PRs**: Creates and submits pull requests automatically
- **Smart Monitoring**: Monitors PRs and auto-corrects based on maintainer feedback (up to 3 attempts)
- **Collective Memory**: Learns from successful PRs to improve future submissions
- **Multi-AI Support**: OpenAI, Claude, Gemini, Groq, OpenRouter
- **Free Credits**: 3 awesome list submissions per month, first attempt always free

---

## 🎯 How It Works

1. **Connect GitHub**: Enter your GitHub Personal Access Token
2. **Configure AI**: Choose your AI provider (OpenAI, Claude, Gemini, Groq, OpenRouter)
3. **Select Repository**: Browse and select a repository to submit
4. **AI Analysis**: Get a score (0-100) and identified gaps
5. **Auto-Optimization**: AI generates optimized content
6. **Submit & Monitor**: PR is created, monitored, and auto-corrected

---

## 🛠️ Installation

### Prerequisites

- Node.js 18+
- GitHub Personal Access Token with `repo`, `write:discussion`, `read:user` permissions
- AI Provider API Key (OpenAI, Claude, Gemini, Groq, or OpenRouter)
- Turso Database (optional, falls back to in-memory)

### Setup

```bash
# Clone repository
git clone https://github.com/yourusername/awesome-ai-platform.git
cd awesome-ai-platform

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env with your credentials

# Start server
npm start
```

Server runs on `http://localhost:3000`

---

## 📋 Environment Variables

```bash
# Server
PORT=3000
NODE_ENV=production

# Turso Database (optional)
TURSO_DB_URL=libsql://your-database.turso.io
TURSO_AUTH_TOKEN=your_turso_auth_token

# Admin
ADMIN_KEY=your_super_secret_admin_key

# Rate Limiting (optional)
RATE_LIMIT_REQUESTS=100
RATE_LIMIT_WINDOW_MS=900000
```

---

## 🏗️ Architecture

**NEXUS AXION** architecture with:

- **Frontend**: Multi-page HTML (mobile-first)
- **API Gateway** (api.js): Security, logging, rate limiting
- **Backend** (server.js): Business logic, AI, database
- **Database**: Turso (or in-memory fallback)

### Tech Stack

- **Backend**: Node.js + Express
- **Database**: Turso (libSQL)
- **Frontend**: HTML + Vanilla JS
- **AI**: OpenAI, Claude, Gemini, Groq, OpenRouter
- **Icons**: Font Awesome

---

## 📁 Project Structure

```
awesome-ai-platform/
├── api.js              # API Gateway (security, logging, routing)
├── server.js           # Backend logic (AI, database, GitHub API)
├── package.json        # Dependencies
├── .env               # Environment variables (DO NOT COMMIT)
├── .gitignore         # Git ignore rules
├── logs/              # Security & API logs
│   ├── api-*.log
│   ├── security-*.log
│   └── errors-*.log
├── index.html         # Landing page
├── login.html         # GitHub token authentication
├── dashboard.html     # User dashboard
├── settings.html      # AI provider configuration
├── repos.html         # Repository list
├── analyze.html       # Repository analysis
├── optimize.html      # Optimization preview
├── monitoring.html    # PR monitoring
├── patterns.html      # Public patterns library
└── admin.html         # Admin dashboard
```

---

## 🔐 Security Features

- **Rate Limiting**: 100 requests per 15 minutes per IP
- **Input Validation**: SQL injection & XSS detection
- **Token Storage**: Secure storage in Turso database
- **Logging**: Comprehensive security logs
- **Admin Mode**: Protected with secret key (Ctrl+Shift+A)

---

## 📊 Supported Awesome Lists

- awesome-python
- awesome-javascript
- awesome-nodejs
- awesome-react
- awesome-vue
- awesome-go
- awesome-rust
- awesome-java
- awesome-mcp-servers
- awesome-selfhosted
- And 40+ more...

---

## 🎮 Usage

### User Flow

1. **Login**: Enter GitHub Personal Access Token
2. **Configure**: Set up AI provider (Settings page)
3. **Select Repo**: Choose repository from your GitHub account
4. **Analyze**: Select target awesome list and get score
5. **Optimize**: Preview AI-generated optimizations
6. **Submit**: Create PR automatically
7. **Monitor**: Track PR status and auto-corrections

### Admin Mode

Press `Ctrl + Shift + A` on any page, enter admin key to unlock:

- ♾️ Unlimited credits
- ♾️ Unlimited retries
- 📊 Security dashboard
- 📝 Real-time logs

---

## 🧪 Testing

```bash
# Start server
npm start

# Test login
Open http://localhost:3000/login

# Test analysis
1. Login with valid GitHub token
2. Configure AI provider in settings
3. Select repository
4. Analyze against awesome list
5. Optimize and submit PR

# Test admin mode
Press Ctrl+Shift+A, enter admin key
```

---

## 🚀 Deployment

### Render

```bash
# Build Command
npm install

# Start Command
npm start

# Environment Variables
Set in Render dashboard:
- TURSO_DB_URL
- TURSO_AUTH_TOKEN
- ADMIN_KEY
- NODE_ENV=production
```

### Railway

```bash
# Deploy
railway up

# Environment Variables
railway variables set TURSO_DB_URL=...
railway variables set TURSO_AUTH_TOKEN=...
railway variables set ADMIN_KEY=...
```

### Vercel

```bash
# Deploy
vercel

# Environment Variables
Set in Vercel dashboard
```

---

## 🤝 Contributing

Contributions welcome! Please:

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing`)
5. Open Pull Request

---

## 📝 License

MIT License - see [LICENSE](LICENSE) file for details

---

## 🙏 Credits

- **Architecture**: NEXUS AXION by Anzize Daouda
- **AI Providers**: OpenAI, Anthropic, Google, Groq
- **Icons**: Font Awesome
- **Database**: Turso

---

## 📧 Support

- **Issues**: [GitHub Issues](https://github.com/yourusername/awesome-ai-platform/issues)
- **Discussions**: [GitHub Discussions](https://github.com/yourusername/awesome-ai-platform/discussions)

---

**Made with ❤️ for the Open Source Community**