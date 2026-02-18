import { NextRequest, NextResponse } from 'next/server'

async function safeFetch(url: string, timeoutMs = 10000): Promise<{ body: string; status: number }> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AgentReadyAudit/1.0)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    })
    clearTimeout(timer)
    const body = await res.text()
    return { body, status: res.status }
  } catch {
    return { body: '', status: 0 }
  }
}

export async function POST(req: NextRequest) {
  try {
    const { url } = await req.json()
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 })
    }

    let normalizedUrl = url.trim()
    if (!normalizedUrl.startsWith('http://') && !normalizedUrl.startsWith('https://')) {
      normalizedUrl = 'https://' + normalizedUrl
    }

    let baseUrl: string
    try {
      const parsed = new URL(normalizedUrl)
      baseUrl = `${parsed.protocol}//${parsed.host}`
    } catch {
      return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
    }

    const startTime = Date.now()
    const mainPage = await safeFetch(normalizedUrl)
    const responseTimeMs = Date.now() - startTime

    const [robots, sitemap, llms, llmsFull, agentCard, agents, mcp] = await Promise.all([
      safeFetch(`${baseUrl}/robots.txt`),
      safeFetch(`${baseUrl}/sitemap.xml`),
      safeFetch(`${baseUrl}/llms.txt`),
      safeFetch(`${baseUrl}/llms-full.txt`),
      safeFetch(`${baseUrl}/.well-known/agent-card.json`),
      safeFetch(`${baseUrl}/agents.json`),
      safeFetch(`${baseUrl}/.well-known/mcp.json`),
    ])

    return NextResponse.json({
      url: normalizedUrl,
      html: mainPage.body.slice(0, 500000),
      htmlStatus: mainPage.status,
      responseTimeMs,
      robotsTxt: robots.status === 200 ? robots.body : null,
      robotsStatus: robots.status,
      sitemapXml: sitemap.status === 200 ? sitemap.body.slice(0, 100000) : null,
      sitemapStatus: sitemap.status,
      llmsTxt: llms.status === 200 ? llms.body : null,
      llmsStatus: llms.status,
      llmsFullTxt: llmsFull.status === 200 ? llmsFull.body.slice(0, 50000) : null,
      llmsFullStatus: llmsFull.status,
      agentCardJson: agentCard.status === 200 ? agentCard.body : null,
      agentCardStatus: agentCard.status,
      agentsJson: agents.status === 200 ? agents.body : null,
      agentsStatus: agents.status,
      mcpJson: mcp.status === 200 ? mcp.body : null,
      mcpStatus: mcp.status,
    })
  } catch {
    return NextResponse.json({ error: 'Scan failed' }, { status: 500 })
  }
}
