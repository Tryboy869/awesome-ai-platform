# Awesome AI Platform

Automatically optimize and submit your GitHub repositories to awesome lists with AI-powered analysis and monitoring.

## Features

- **AI-Powered Analysis**: Score your repository against awesome list requirements
- **Auto-Optimization**: Generate optimized README, badges, and documentation
- **Smart PR Submission**: Automatic submission with maintainer feedback handling
- **Auto-Correction**: AI responds to maintainer feedback and corrects issues (max 3 attempts)
- **Collective Memory**: Learn from successful submissions across all users
- **Real-time Monitoring**: Track PR status with automatic updates every 5 minutes
- **Multi-Provider Support**: OpenAI, Claude, Gemini, Groq, OpenRouter
- **Security & Logging**: Built-in rate limiting, validation, and comprehensive logging
- **Admin Dashboard**: Real-time monitoring of system health and security events

## Quick Start

### Prerequisites

- Node.js 18+
- GitHub Personal Access Token (with `repo`, `write:discussion`, `read:user` scopes)
- AI Provider API Key (OpenAI, Claude, Gemini, Groq, or OpenRouter)
- Turso Database (optional, falls back to in-memory)

### Installation

```bash
# Clone repository
git clone https://github.com/yourusername/awesome-ai-platform.git
cd awesome-ai-platform

# Install dependencies
npm install

# Setup environment
cp .env.example .env
# Edit .env with your credentials

# Start server
npm start
```

### Environment Variables

```bash
# Required
PORT=3000
ADMIN_KEY=your_admin_key_here

# Optional (Turso Database)
TURSO_DB_URL=libsql://your-database.turso.io
TURSO_AUTH_TOKEN=your_turso_token

# Optional (Rate Limiting)
RATE_LIMIT_REQUESTS=100
RATE_LIMIT_WINDOW_MS=900000
```

## Architecture

### NEXUS AXION Framework

This project uses the NEXUS AXION architecture:

- **api.js**: API Gateway with Security & Logging
- **server.js**: Backend Service with all business logic
- **Multi-page Frontend**: Independent HTML pages (mobile-first)
- **Turso Database**: Primary storage (with in-memory fallback)

### Key Components

**Security Layer**:
- Rate limiting (100 req/15min per IP)
- SQL injection detection
- XSS prevention
- Input validation
- IP blocking

**Logging System**:
- `logs/api-*.log`: All API calls
- `logs/security-*.log`: Security events
- `logs/errors-*.log`: Errors only
- Auto-rotation daily

**PR Monitoring**:
- Polls GitHub every 5 minutes
- Auto-correction based on maintainer feedback
- Pattern learning from successful merges
- Max 3 correction attempts per PR

## Usage

### 1. Login

Visit `http://localhost:3000` and click "Get Started". Enter your GitHub Personal Access Token.

### 2. Configure AI

Go to Settings and configure your preferred AI provider (Groq recommended for free tier).

### 3. Select Repository

Browse your GitHub repositories and click "Analyze Repository".

### 4. Analyze

Choose an awesome list and let AI analyze your repository. You'll get a score (0-100) and list of improvements needed.

### 5. Optimize

Click "Optimize Now" to generate:
- Improved README with awesome badge
- Proper LICENSE
- GitHub badges (stars, license, CI)
- Optimized PR title and description

### 6. Submit

Review the preview and click "Submit PR". The system will:
- Create a new branch in your repo
- Commit all changes
- Wait 5 minutes (GitHub rate limit protection)
- Submit PR to awesome list
- Monitor for feedback

### 7. Monitor

Check the Monitoring page to see:
- PR status (pending/merged/rejected)
- Auto-correction attempts
- Maintainer feedback
- Success/failure reasons

## Credits System

- **3 free submissions per month**
- **First attempt always free** (learning phase)
- **Retry costs 1 credit** (2nd attempt onwards)
- **Admin mode**: Unlimited credits (Ctrl+Shift+A)

## Admin Mode

Press `Ctrl+Shift+A` on any page to access admin dashboard:

- View system statistics
- Monitor security events
- Check recent logs
- Analyze traffic patterns
- Block suspicious IPs

## Supported Awesome Lists

47+ awesome lists including:
- awesome-python
- awesome-javascript
- awesome-go
- awesome-rust
- awesome-react
- awesome-vue
- awesome-nodejs
- awesome-mcp-servers
- awesome-selfhosted
- awesome-cli
- And many more...

## API Endpoints

### Public

- `GET /` - Homepage
- `GET /api/health` - Health check
- `GET /api/stats` - Platform statistics
- `GET /api/patterns` - Success patterns
- `POST /api/auth/login` - GitHub login

### Authenticated

- `POST /api/user/config-ai` - Configure AI provider
- `GET /api/repos/:userId` - Fetch user repos
- `POST /api/analyze` - Analyze repository
- `POST /api/optimize` - Generate optimizations
- `POST /api/submit-pr` - Submit PR
- `GET /api/prs/:userId` - Get user PRs

### Admin

- `POST /api/admin/verify` - Verify admin key
- `GET /api/admin/logs` - Get recent logs
- `GET /api/admin/stats` - Get security stats

## Development

```bash
# Development mode with auto-reload
npm run dev

# Check logs
tail -f logs/api-*.log

# Test rate limiting
node test-rate-limit.js

# Test SQL injection detection
node test-sql-injection.js
```

## Deployment

### Render

```bash
# Build command
npm install

# Start command
npm start

# Environment variables
Add TURSO_DB_URL, TURSO_AUTH_TOKEN, ADMIN_KEY
```

### Railway

```bash
# Auto-detected from package.json
# Add environment variables in dashboard
```

### Vercel

```bash
# Not recommended (serverless limitations)
# Use Render or Railway for persistent connections
```

## Security

- All tokens stored in Turso (not localStorage)
- Rate limiting per IP and user
- SQL injection and XSS detection
- Input validation on all endpoints
- Comprehensive logging
- IP blocking for threats

## Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing`)
5. Open Pull Request

## License

MIT License - see LICENSE file for details

## Support

- Issues: GitHub Issues
- Discussions: GitHub Discussions
- Email: support@example.com

## Credits

Built with:
- Express.js
- Turso (libSQL)
- Font Awesome
- Multiple AI Providers

**NEXUS AXION Architecture** by Anzize Daouda

---

Made with ❤️ for the open source community