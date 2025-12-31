# Awesome AI Platform

> Automate your awesome list submissions with AI-powered optimization and monitoring

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen.svg)](https://nodejs.org/)

## Features

- **Smart Analysis**: AI scores your repo readiness (0-100) for awesome lists
- **Auto Optimization**: README, badges, examples generated automatically
- **Collective Memory**: Learn from successful patterns shared across all users
- **Auto Corrections**: AI responds to maintainer feedback (up to 3 times)
- **47+ Awesome Lists**: Python, JavaScript, Go, Rust, React, Vue, and more
- **Free Credits**: 3 submissions per month, first attempts always free

## Quick Start

### Prerequisites

- Node.js >= 18.0.0
- GitHub Personal Access Token
- AI Provider API Key (OpenAI, Claude, Groq, etc.)

### Installation

```bash
# Clone repository
git clone https://github.com/yourusername/awesome-ai-platform.git
cd awesome-ai-platform

# Install dependencies
npm install

# Configure environment
cp .env.example .env
nano .env  # Edit with your values

# Start server
npm start
```

Server runs at: `http://localhost:3000`

### Environment Variables

```bash
# Required
ADMIN_KEY=your_super_secret_admin_key
ENCRYPTION_KEY=generate_with_openssl_rand_hex_32

# Optional (fallback to in-memory)
TURSO_DB_URL=libsql://your-database.turso.io
TURSO_AUTH_TOKEN=your_turso_auth_token

# Optional
PORT=3000
NODE_ENV=production
```

Generate encryption key:
```bash
openssl rand -hex 32
```

## Usage

### 1. Login with GitHub

- Go to `http://localhost:3000/login.html`
- Create GitHub Personal Access Token with scopes:
  - `repo` (full repository access)
  - `write:discussion` (create PRs)
  - `read:user` (read profile)
- Enter token and login

### 2. Configure AI Provider

- Navigate to Settings
- Choose provider (Groq recommended for free tier)
- Enter API key
- Select model

### 3. Analyze Repository

- Go to My Repositories
- Select a repo
- Choose target awesome list
- Click "Analyze"
- View score and gaps

### 4. Optimize & Submit

- Click "Optimize Now"
- Review AI-generated changes
- Click "Submit PR"
- Monitor in PR Monitoring page

### 5. Auto-Monitoring

- System checks PRs every 5 minutes
- Auto-corrects based on maintainer feedback
- Max 3 correction attempts
- Notifications on merge/reject

## Architecture

```
awesome-ai-platform/
├── api.js              # API Gateway + Security + Logging
├── server.js           # Backend Logic (all business logic)
├── index.html          # Landing page
├── login.html          # GitHub auth
├── dashboard.html      # User dashboard
├── settings.html       # AI provider config
├── repos.html          # Repository list
├── analyze.html        # Analysis page
├── optimize.html       # Optimization preview
├── monitoring.html     # PR monitoring
├── patterns.html       # Collective memory
├── admin.html          # Admin dashboard
├── package.json        # Dependencies
├── .env               # Environment variables
└── logs/              # Security & API logs
```

## Admin Mode

Access admin dashboard:

1. Press `Ctrl + Shift + A` on any page
2. Enter admin key (from `.env`)
3. Access granted to `/admin.html`

Admin features:
- View all logs (API, security, errors)
- Monitor system stats
- Block suspicious IPs
- Real-time analytics

## Credits System

- **3 free submissions per month**
- **First attempt always free** (learning phase)
- **Retry costs 1 credit**
- Resets monthly on 1st

Example:
```
Scenario A: Success first try
├─ Attempt 1 → Merged ✅
└─ Credits: 0/3

Scenario B: Retry needed
├─ Attempt 1 → Rejected (free)
├─ Attempt 2 → Merged (1 credit)
└─ Credits: 1/3
```

## Supported Awesome Lists

- awesome-python
- awesome-javascript
- awesome-go
- awesome-rust
- awesome-java
- awesome-react
- awesome-vue
- awesome-nodejs
- awesome-mcp-servers
- awesome-selfhosted
- awesome-cli
- ... and 35+ more

## Security Features

- **Rate Limiting**: 100 requests per 15 minutes
- **Input Validation**: SQL injection & XSS detection
- **Encryption**: AES-256-GCM for sensitive data
- **Logging**: Complete audit trail
- **IP Blocking**: Auto-block malicious IPs

## Development

```bash
# Development mode with auto-reload
npm run dev

# Check logs
tail -f logs/api-$(date +%Y-%m-%d).log

# View security events
tail -f logs/security-$(date +%Y-%m-%d).log
```

## Deployment

### Render

1. Fork repository
2. Connect to Render
3. Add environment variables
4. Deploy

### Railway

1. Click "Deploy on Railway"
2. Add environment variables
3. Deploy

### Vercel

```bash
npm install -g vercel
vercel
```

## Troubleshooting

### Database Connection Failed

If Turso connection fails, app automatically falls back to in-memory storage. No action needed for development/testing.

### AI API Errors

- Verify API key is correct
- Check provider has credits/quota
- Review logs: `logs/errors-*.log`

### Rate Limit Exceeded

- Wait 15 minutes
- Check logs for suspicious activity
- Contact admin if blocked incorrectly

## Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing`)
5. Open Pull Request

## License

MIT License - see [LICENSE](LICENSE) file

## Credits

Built with:
- Node.js + Express
- Turso (database)
- Font Awesome (icons)
- Multiple AI providers (OpenAI, Claude, Groq, etc.)

## Support

- Documentation: This README
- Issues: GitHub Issues
- Email: support@yourplatform.com

## Roadmap

- [ ] Email notifications
- [ ] Webhooks support
- [ ] Advanced analytics
- [ ] Team features
- [ ] API access
- [ ] Mobile app

---

**Made with ❤️ by Anzize Daouda**