// Agent-Ready Scoring Engine
// Implements the full scoring model from scoring.md

export interface ScanData {
  url: string
  html: string
  htmlStatus: number
  responseTimeMs: number
  robotsTxt: string | null
  robotsStatus: number
  sitemapXml: string | null
  sitemapStatus: number
  llmsTxt: string | null
  llmsStatus: number
  llmsFullTxt: string | null
  llmsFullStatus: number
  agentCardJson: string | null
  agentCardStatus: number
  agentsJson: string | null
  agentsStatus: number
  mcpJson: string | null
  mcpStatus: number
}

export interface Check {
  name: string
  points: number
  maxPoints: number
  status: 'pass' | 'warn' | 'fail'
  detail: string
}

export interface Category {
  name: string
  checks: Check[]
  score: number
  maxScore: number
}

export type SiteType = 'E-commerce' | 'Web App' | 'Content/Docs' | 'Marketing/Corporate'

export interface AuditResult {
  url: string
  totalScore: number
  siteType: SiteType
  categories: Category[]
  quickWins: string[]
}

// --- Helpers ---

function stripScriptsAndStyles(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getMetaContent(html: string, nameOrProp: string): string | null {
  const re = new RegExp(
    `<meta\\s+(?:[^>]*?)(?:name|property)=["']${nameOrProp}["'][^>]*?content=["']([^"']*)["']|<meta\\s+(?:[^>]*?)content=["']([^"']*)["'][^>]*?(?:name|property)=["']${nameOrProp}["']`,
    'i'
  )
  const m = html.match(re)
  return m ? (m[1] || m[2] || null) : null
}

const MAJOR_BOTS = ['GPTBot', 'ClaudeBot', 'PerplexityBot']

// --- Site Type Detection ---

export function detectSiteType(html: string): SiteType {
  const lower = html.toLowerCase()
  const ecomSignals = ['add to cart', 'add-to-cart', 'addtocart', 'product', 'price', 'checkout', 'shopping cart', '"@type":"product"', '"@type": "product"'].filter(s => lower.includes(s)).length
  const appSignals = ['login', 'sign in', 'signin', 'dashboard', 'my account', 'saas', 'app.'].filter(s => lower.includes(s)).length
  const contentSignals = ['article', 'blog', 'documentation', 'docs', 'tutorial', 'guide', '"@type":"article"', '"@type": "article"'].filter(s => lower.includes(s)).length
  const marketingSignals = ['contact us', 'our services', 'about us', 'portfolio', 'testimonial'].filter(s => lower.includes(s)).length

  const scores = [
    { type: 'E-commerce' as SiteType, score: ecomSignals },
    { type: 'Web App' as SiteType, score: appSignals },
    { type: 'Content/Docs' as SiteType, score: contentSignals },
    { type: 'Marketing/Corporate' as SiteType, score: marketingSignals },
  ]
  scores.sort((a, b) => b.score - a.score)
  return scores[0].score > 0 ? scores[0].type : 'Marketing/Corporate'
}

// --- Category 1: Discovery (20 pts) ---

function scoreDiscovery(data: ScanData): Category {
  const checks: Check[] = []

  const robotsExists = data.robotsStatus === 200
  checks.push({
    name: 'robots.txt exists',
    points: robotsExists ? 4 : 0,
    maxPoints: 4,
    status: robotsExists ? 'pass' : 'fail',
    detail: robotsExists ? 'robots.txt found' : 'robots.txt not found or returned error',
  })

  let botPoints = 0
  let botDetail = ''
  if (data.robotsTxt) {
    const txt = data.robotsTxt.toLowerCase()
    const blocked: string[] = []
    const allowed: string[] = []
    for (const bot of MAJOR_BOTS) {
      const botSection = new RegExp(`user-agent:\\s*${bot.toLowerCase()}[\\s\\S]*?(?=user-agent:|$)`, 'i')
      const section = txt.match(botSection)
      if (section) {
        if (section[0].includes('disallow: /') && !section[0].match(/disallow:\s*\/\s*\n.*allow/)) {
          blocked.push(bot)
        } else {
          allowed.push(bot)
        }
      } else {
        const wildcardSection = txt.match(/user-agent:\s*\*[\s\S]*?(?=user-agent:|$)/i)
        if (wildcardSection && wildcardSection[0].includes('disallow: /')) {
          blocked.push(bot)
        } else {
          allowed.push(bot)
        }
      }
    }
    botPoints = Math.min(6, Math.max(0, allowed.length * 2 - blocked.length * 2))
    botDetail = `Allowed: ${allowed.join(', ') || 'none'}. Blocked: ${blocked.join(', ') || 'none'}.`
  } else {
    botPoints = 6
    botDetail = 'No robots.txt — all bots allowed by default'
  }
  checks.push({
    name: 'AI bots allowed',
    points: botPoints,
    maxPoints: 6,
    status: botPoints >= 4 ? 'pass' : botPoints >= 2 ? 'warn' : 'fail',
    detail: botDetail,
  })

  const sitemapExists = data.sitemapStatus === 200
  let sitemapValid = false
  if (sitemapExists && data.sitemapXml) {
    sitemapValid = data.sitemapXml.includes('<urlset') || data.sitemapXml.includes('<sitemapindex')
  }
  checks.push({
    name: 'Sitemap.xml exists',
    points: sitemapExists && sitemapValid ? 4 : sitemapExists ? 2 : 0,
    maxPoints: 4,
    status: sitemapExists && sitemapValid ? 'pass' : sitemapExists ? 'warn' : 'fail',
    detail: sitemapValid ? 'Valid sitemap found' : sitemapExists ? 'Sitemap exists but may not be valid XML' : 'No sitemap.xml found',
  })

  const sitemapLinked = data.robotsTxt ? /sitemap:/i.test(data.robotsTxt) : false
  checks.push({
    name: 'Sitemap in robots.txt',
    points: sitemapLinked ? 2 : 0,
    maxPoints: 2,
    status: sitemapLinked ? 'pass' : 'fail',
    detail: sitemapLinked ? 'Sitemap directive found in robots.txt' : 'No Sitemap directive in robots.txt',
  })

  const hasRssLink = /<link[^>]+type=["']application\/(rss|atom)\+xml["'][^>]*>/i.test(data.html)
  checks.push({
    name: 'RSS/Atom feed',
    points: hasRssLink ? 4 : 0,
    maxPoints: 4,
    status: hasRssLink ? 'pass' : 'fail',
    detail: hasRssLink ? 'Feed linked in HTML head' : 'No RSS/Atom feed detected in HTML',
  })

  const score = checks.reduce((s, c) => s + c.points, 0)
  return { name: 'Discovery', checks, score, maxScore: 20 }
}

// --- Category 2: Content Accessibility (25 pts) ---

function scoreContentAccessibility(data: ScanData): Category {
  const checks: Check[] = []

  const llmsExists = data.llmsStatus === 200
  checks.push({
    name: '/llms.txt exists',
    points: llmsExists ? 6 : 0,
    maxPoints: 6,
    status: llmsExists ? 'pass' : 'fail',
    detail: llmsExists ? 'llms.txt found' : 'No llms.txt found',
  })

  let llmsQuality = 0
  const llmsQualityDetails: string[] = []
  if (data.llmsTxt) {
    if (/^#\s+.+/m.test(data.llmsTxt)) { llmsQuality += 1; llmsQualityDetails.push('Has H1') }
    if (/^>\s+.+/m.test(data.llmsTxt)) { llmsQuality += 1; llmsQualityDetails.push('Has blockquote') }
    if (/^##\s+.+/m.test(data.llmsTxt)) { llmsQuality += 1; llmsQualityDetails.push('Has sections') }
    if (/\[.+\]\(.+\)/.test(data.llmsTxt)) { llmsQuality += 1; llmsQualityDetails.push('Has links') }
  }
  checks.push({
    name: 'llms.txt quality',
    points: llmsQuality,
    maxPoints: 4,
    status: llmsQuality >= 3 ? 'pass' : llmsQuality >= 1 ? 'warn' : 'fail',
    detail: llmsQualityDetails.length ? llmsQualityDetails.join(', ') : 'No llms.txt to evaluate',
  })

  const llmsFullExists = data.llmsFullStatus === 200
  checks.push({
    name: '/llms-full.txt exists',
    points: llmsFullExists ? 3 : 0,
    maxPoints: 3,
    status: llmsFullExists ? 'pass' : 'fail',
    detail: llmsFullExists ? 'llms-full.txt found' : 'No llms-full.txt found',
  })

  const hasInlineLlms = /type=["']text\/llms\.txt["']/i.test(data.html)
  checks.push({
    name: 'Inline LLM instructions',
    points: hasInlineLlms ? 2 : 0,
    maxPoints: 2,
    status: hasInlineLlms ? 'pass' : 'fail',
    detail: hasInlineLlms ? 'Found <script type="text/llms.txt"> in HTML' : 'No inline LLM instructions found',
  })

  const bodyText = stripScriptsAndStyles(data.html.match(/<body[\s\S]*<\/body>/i)?.[0] || '')
  const contentLen = bodyText.length
  const contentPoints = contentLen > 500 ? 5 : contentLen > 200 ? 3 : contentLen > 50 ? 1 : 0
  checks.push({
    name: 'Server-side content',
    points: contentPoints,
    maxPoints: 5,
    status: contentPoints >= 5 ? 'pass' : contentPoints >= 3 ? 'warn' : 'fail',
    detail: `${contentLen} chars of visible text in HTML body`,
  })

  const rt = data.responseTimeMs
  const rtPoints = rt < 500 ? 5 : rt < 1000 ? 4 : rt < 2000 ? 3 : rt < 3000 ? 2 : rt < 5000 ? 1 : 0
  checks.push({
    name: 'Response time',
    points: rtPoints,
    maxPoints: 5,
    status: rtPoints >= 4 ? 'pass' : rtPoints >= 2 ? 'warn' : 'fail',
    detail: `${rt}ms response time`,
  })

  const score = checks.reduce((s, c) => s + c.points, 0)
  return { name: 'Content Accessibility', checks, score, maxScore: 25 }
}

// --- Category 3: Structured Data (20 pts) ---

function scoreStructuredData(data: ScanData): Category {
  const checks: Check[] = []

  const jsonLdBlocks = data.html.match(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || []
  checks.push({
    name: 'JSON-LD present',
    points: jsonLdBlocks.length > 0 ? 5 : 0,
    maxPoints: 5,
    status: jsonLdBlocks.length > 0 ? 'pass' : 'fail',
    detail: jsonLdBlocks.length > 0 ? `Found ${jsonLdBlocks.length} JSON-LD block(s)` : 'No JSON-LD found',
  })

  let ldQuality = 0
  const ldTypes: string[] = []
  for (const block of jsonLdBlocks) {
    const content = block.replace(/<[^>]+>/g, '')
    try {
      const parsed = JSON.parse(content)
      const items = parsed['@graph'] || [parsed]
      for (const item of Array.isArray(items) ? items : [items]) {
        if (item['@context']) ldQuality = Math.max(ldQuality, 1)
        if (item['@type']) {
          const types = Array.isArray(item['@type']) ? item['@type'] : [item['@type']]
          ldTypes.push(...types)
        }
      }
    } catch { /* invalid JSON */ }
  }
  const uniqueTypes = [...new Set(ldTypes)]
  const typePoints = Math.min(5, ldQuality + uniqueTypes.length)
  checks.push({
    name: 'JSON-LD quality',
    points: typePoints,
    maxPoints: 5,
    status: typePoints >= 4 ? 'pass' : typePoints >= 2 ? 'warn' : 'fail',
    detail: uniqueTypes.length > 0 ? `Types: ${uniqueTypes.join(', ')}` : 'No valid JSON-LD types found',
  })

  let ogPoints = 0
  const ogDetails: string[] = []
  if (getMetaContent(data.html, 'og:title')) { ogPoints++; ogDetails.push('og:title') }
  if (getMetaContent(data.html, 'og:description')) { ogPoints++; ogDetails.push('og:description') }
  if (getMetaContent(data.html, 'og:image')) { ogPoints++; ogDetails.push('og:image') }
  if (ogPoints === 3) ogPoints = 4
  checks.push({
    name: 'OpenGraph tags',
    points: ogPoints,
    maxPoints: 4,
    status: ogPoints >= 3 ? 'pass' : ogPoints >= 1 ? 'warn' : 'fail',
    detail: ogDetails.length > 0 ? `Found: ${ogDetails.join(', ')}` : 'No OpenGraph tags found',
  })

  const metaDesc = getMetaContent(data.html, 'description')
  checks.push({
    name: 'Meta description',
    points: metaDesc ? 2 : 0,
    maxPoints: 2,
    status: metaDesc ? 'pass' : 'fail',
    detail: metaDesc ? `"${metaDesc.slice(0, 80)}${metaDesc.length > 80 ? '...' : ''}"` : 'No meta description found',
  })

  const h1s = data.html.match(/<h1[\s>]/gi) || []
  const headings = data.html.match(/<h[1-6][\s>]/gi) || []
  const levels = headings.map(h => parseInt(h.match(/\d/)![0]))
  let skipIssue = false
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] > levels[i - 1] + 1) { skipIssue = true; break }
  }
  const headingPoints = (h1s.length === 1 ? 1 : 0) + (!skipIssue ? 1 : 0)
  checks.push({
    name: 'Heading hierarchy',
    points: headingPoints,
    maxPoints: 2,
    status: headingPoints === 2 ? 'pass' : headingPoints === 1 ? 'warn' : 'fail',
    detail: `${h1s.length} H1 tag(s)${skipIssue ? ', skipped heading levels detected' : ''}`,
  })

  let semanticPoints = 0
  const semanticFound: string[] = []
  for (const tag of ['main', 'article', 'nav', 'section']) {
    if (new RegExp(`<${tag}[\\s>]`, 'i').test(data.html)) {
      semanticPoints += 0.5
      semanticFound.push(`<${tag}>`)
    }
  }
  semanticPoints = Math.min(2, semanticPoints)
  checks.push({
    name: 'Semantic HTML',
    points: semanticPoints,
    maxPoints: 2,
    status: semanticPoints >= 2 ? 'pass' : semanticPoints >= 1 ? 'warn' : 'fail',
    detail: semanticFound.length > 0 ? `Found: ${semanticFound.join(', ')}` : 'No semantic HTML elements found',
  })

  const score = checks.reduce((s, c) => s + c.points, 0)
  return { name: 'Structured Data', checks, score, maxScore: 20 }
}

// --- Category 4: Agent Interaction (15 pts) ---

function scoreAgentInteraction(data: ScanData): Category {
  const checks: Check[] = []

  const hasToolname = /toolname=/i.test(data.html)
  const hasTooldesc = /tooldescription=/i.test(data.html)
  const wmcpAttr = (hasToolname ? 3 : 0) + (hasTooldesc ? 2 : 0)
  checks.push({
    name: 'WebMCP attributes',
    points: wmcpAttr,
    maxPoints: 5,
    status: wmcpAttr >= 4 ? 'pass' : wmcpAttr > 0 ? 'warn' : 'fail',
    detail: hasToolname || hasTooldesc ? `Found: ${[hasToolname && 'toolname', hasTooldesc && 'tooldescription'].filter(Boolean).join(', ')}` : 'No WebMCP attributes (this is expected for most sites in 2025)',
  })

  const hasModelContext = /navigator\.modelContext|modelContext\.registerTool/i.test(data.html)
  checks.push({
    name: 'WebMCP JS API',
    points: hasModelContext ? 3 : 0,
    maxPoints: 3,
    status: hasModelContext ? 'pass' : 'fail',
    detail: hasModelContext ? 'Found navigator.modelContext usage' : 'No WebMCP JS API detected (expected for most sites)',
  })

  let ariaPoints = 0
  const ariaDetails: string[] = []
  if (/<button[^>]+aria-label/i.test(data.html) || /<button[^>]*>[^<]+/i.test(data.html)) {
    ariaPoints++; ariaDetails.push('buttons')
  }
  if (/<a[^>]+aria-label/i.test(data.html) || /<a[^>]*>[^<]+/i.test(data.html)) {
    ariaPoints++; ariaDetails.push('links')
  }
  if (/<input[^>]+(?:aria-label|placeholder)/i.test(data.html) || /<label[^>]*>/.test(data.html)) {
    ariaPoints++; ariaDetails.push('inputs')
  }
  if (/<img[^>]+alt=["'][^"']+["']/i.test(data.html)) {
    ariaPoints++; ariaDetails.push('images')
  }
  checks.push({
    name: 'ARIA labels',
    points: Math.min(4, ariaPoints),
    maxPoints: 4,
    status: ariaPoints >= 3 ? 'pass' : ariaPoints >= 1 ? 'warn' : 'fail',
    detail: ariaDetails.length > 0 ? `Accessible: ${ariaDetails.join(', ')}` : 'No accessible names found on interactive elements',
  })

  const forms = data.html.match(/<form[\s\S]*?<\/form>/gi) || []
  if (forms.length === 0) {
    checks.push({
      name: 'Form accessibility',
      points: 3,
      maxPoints: 3,
      status: 'pass',
      detail: 'No forms to evaluate',
    })
  } else {
    const hasLabels = /<label/i.test(data.html) || /aria-label/i.test(data.html)
    const hasPlaceholders = /placeholder=/i.test(data.html)
    const formPoints = hasLabels ? 3 : hasPlaceholders ? 2 : 0
    checks.push({
      name: 'Form accessibility',
      points: formPoints,
      maxPoints: 3,
      status: formPoints >= 3 ? 'pass' : formPoints >= 2 ? 'warn' : 'fail',
      detail: hasLabels ? 'Forms have labeled inputs' : hasPlaceholders ? 'Forms use placeholders but no proper labels' : 'Forms lack labels and placeholders',
    })
  }

  const score = checks.reduce((s, c) => s + c.points, 0)
  return { name: 'Agent Interaction', checks, score, maxScore: 15 }
}

// --- Category 5: API & Integration (10 pts) ---

function scoreApiIntegration(data: ScanData): Category {
  const checks: Check[] = []

  checks.push({
    name: 'agents.json',
    points: data.agentsStatus === 200 ? 2 : 0,
    maxPoints: 2,
    status: data.agentsStatus === 200 ? 'pass' : 'fail',
    detail: data.agentsStatus === 200 ? 'agents.json found' : 'No agents.json found',
  })

  checks.push({
    name: 'agent-card.json',
    points: data.agentCardStatus === 200 ? 2 : 0,
    maxPoints: 2,
    status: data.agentCardStatus === 200 ? 'pass' : 'fail',
    detail: data.agentCardStatus === 200 ? '.well-known/agent-card.json found' : 'No agent-card.json found',
  })

  checks.push({
    name: 'MCP endpoint',
    points: data.mcpStatus === 200 ? 3 : 0,
    maxPoints: 3,
    status: data.mcpStatus === 200 ? 'pass' : 'fail',
    detail: data.mcpStatus === 200 ? '.well-known/mcp.json found' : 'No MCP endpoint found',
  })

  let apiPoints = 0
  const apiDetails: string[] = []
  if (/\/api\//i.test(data.html) || /\/api\//i.test(data.llmsTxt || '')) { apiPoints += 1; apiDetails.push('/api/ references') }
  if (/swagger|openapi/i.test(data.html) || /swagger|openapi/i.test(data.llmsTxt || '')) { apiPoints += 1; apiDetails.push('API docs') }
  if (/\/docs\//i.test(data.html)) { apiPoints += 1; apiDetails.push('/docs/ link') }
  apiPoints = Math.min(3, apiPoints)
  checks.push({
    name: 'API indicators',
    points: apiPoints,
    maxPoints: 3,
    status: apiPoints >= 2 ? 'pass' : apiPoints >= 1 ? 'warn' : 'fail',
    detail: apiDetails.length > 0 ? `Found: ${apiDetails.join(', ')}` : 'No API documentation indicators found',
  })

  const score = checks.reduce((s, c) => s + c.points, 0)
  return { name: 'API & Integration', checks, score, maxScore: 10 }
}

// --- Category 6: Security & Trust (10 pts) ---

function scoreSecurityTrust(data: ScanData): Category {
  const checks: Check[] = []

  const isHttps = data.url.startsWith('https://')
  checks.push({
    name: 'HTTPS',
    points: isHttps ? 3 : 0,
    maxPoints: 3,
    status: isHttps ? 'pass' : 'fail',
    detail: isHttps ? 'Site served over HTTPS' : 'Site not using HTTPS',
  })

  const bodyText = stripScriptsAndStyles(data.html)
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
  const emails = bodyText.match(emailRegex) || []
  const exposedEmails = emails.filter(e => !e.includes('example.com') && !e.includes('schema.org'))
  const piiPoints = exposedEmails.length === 0 ? 3 : Math.max(0, 3 - exposedEmails.length)
  checks.push({
    name: 'No exposed PII',
    points: piiPoints,
    maxPoints: 3,
    status: piiPoints === 3 ? 'pass' : piiPoints >= 1 ? 'warn' : 'fail',
    detail: exposedEmails.length === 0 ? 'No raw email addresses found' : `Found ${exposedEmails.length} exposed email(s)`,
  })

  const blocked = data.htmlStatus === 403 || data.htmlStatus === 429
  checks.push({
    name: 'No aggressive blocking',
    points: blocked ? 0 : 2,
    maxPoints: 2,
    status: blocked ? 'fail' : 'pass',
    detail: blocked ? `Site returned ${data.htmlStatus}` : 'Site accessible without blocking',
  })

  const hasPrivacy = /privacy|privacybeleid/i.test(data.html)
  const hasTerms = /terms of service|terms of use|algemene voorwaarden/i.test(data.html)
  const legalPoints = (hasPrivacy ? 1 : 0) + (hasTerms ? 1 : 0)
  checks.push({
    name: 'Privacy/terms linked',
    points: legalPoints,
    maxPoints: 2,
    status: legalPoints === 2 ? 'pass' : legalPoints === 1 ? 'warn' : 'fail',
    detail: [hasPrivacy && 'Privacy policy', hasTerms && 'Terms of service'].filter(Boolean).join(', ') || 'No privacy/terms links found',
  })

  const score = checks.reduce((s, c) => s + c.points, 0)
  return { name: 'Security & Trust', checks, score, maxScore: 10 }
}

// --- Quick Wins Generator ---

function generateQuickWins(categories: Category[], siteType: SiteType): string[] {
  const fails: { name: string; maxPoints: number; category: string }[] = []
  for (const cat of categories) {
    for (const check of cat.checks) {
      if (check.status === 'fail' && check.maxPoints > 0) {
        fails.push({ name: check.name, maxPoints: check.maxPoints, category: cat.name })
      }
    }
  }
  fails.sort((a, b) => b.maxPoints - a.maxPoints)

  const wins: string[] = []
  for (const f of fails.slice(0, 5)) {
    switch (f.name) {
      case '/llms.txt exists':
        wins.push('Add a /llms.txt file — helps AI agents understand your site (up to 6 pts)')
        break
      case 'JSON-LD present':
        wins.push('Add JSON-LD structured data — critical for AI understanding (up to 5 pts)')
        break
      case 'robots.txt exists':
        wins.push('Add a robots.txt with AI bot directives (up to 4 pts)')
        break
      case 'Sitemap.xml exists':
        wins.push('Create a sitemap.xml for better discoverability (up to 4 pts)')
        break
      case 'OpenGraph tags':
        wins.push('Add og:title, og:description, og:image meta tags (up to 4 pts)')
        break
      case 'RSS/Atom feed':
        wins.push('Add an RSS/Atom feed and link it in HTML <head> (up to 4 pts)')
        break
      case 'HTTPS':
        wins.push('Enable HTTPS — essential for trust and security (3 pts)')
        break
      case 'Meta description':
        wins.push('Add a <meta name="description"> tag (2 pts)')
        break
      case 'MCP endpoint':
        wins.push('Add .well-known/mcp.json for agent integration (3 pts)')
        break
      default:
        wins.push(`Fix: ${f.name} in ${f.category} (up to ${f.maxPoints} pts)`)
    }
  }
  return wins
}

// --- Main Scoring Function ---

export function runAudit(data: ScanData): AuditResult {
  const siteType = detectSiteType(data.html)
  const categories = [
    scoreDiscovery(data),
    scoreContentAccessibility(data),
    scoreStructuredData(data),
    scoreAgentInteraction(data),
    scoreApiIntegration(data),
    scoreSecurityTrust(data),
  ]
  const totalScore = categories.reduce((s, c) => s + c.score, 0)
  const quickWins = generateQuickWins(categories, siteType)

  return { url: data.url, totalScore: Math.round(totalScore), siteType, categories, quickWins }
}

// --- Markdown Report Generator ---

export function generateReport(result: AuditResult): string {
  const rating = result.totalScore >= 80 ? '★★★★★ Agent-Ready' :
    result.totalScore >= 60 ? '★★★★☆ Well Prepared' :
    result.totalScore >= 40 ? '★★★☆☆ Partially Ready' :
    result.totalScore >= 20 ? '★★☆☆☆ Needs Work' : '★☆☆☆☆ Not Agent-Ready'

  let md = `# Agent Readiness Audit: ${result.url}\n\n`
  md += `**Score: ${result.totalScore}/100** — ${rating}\n`
  md += `**Site Type:** ${result.siteType}\n\n`
  md += `## Score Breakdown\n\n`
  md += `| Category | Score |\n|---|---|\n`
  for (const cat of result.categories) {
    md += `| ${cat.name} | ${cat.score}/${cat.maxScore} |\n`
  }
  md += `\n## Detailed Findings\n\n`
  for (const cat of result.categories) {
    md += `### ${cat.name} (${cat.score}/${cat.maxScore})\n\n`
    for (const check of cat.checks) {
      const icon = check.status === 'pass' ? '✅' : check.status === 'warn' ? '⚠️' : '❌'
      md += `${icon} **${check.name}** (${check.points}/${check.maxPoints}) — ${check.detail}\n\n`
    }
  }
  if (result.quickWins.length > 0) {
    md += `## Top ${result.quickWins.length} Quick Wins\n\n`
    result.quickWins.forEach((w, i) => { md += `${i + 1}. ${w}\n` })
  }
  return md
}
