'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { runAudit, generateReport, type AuditResult, type ScanData } from '@/lib/scoring'
import { Search, ChevronDown, ChevronUp, Download, Loader2, Check, Minus } from 'lucide-react'

type StepStatus = 'waiting' | 'running' | 'done'

interface Step {
  label: string
  status: StepStatus
}

function ScoreCircle({ score, size = 120, strokeWidth = 8 }: { score: number; size?: number; strokeWidth?: number }) {
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (score / 100) * circumference
  const color = score >= 80 ? '#22c55e' : score >= 40 ? '#eab308' : '#ef4444'

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={strokeWidth} className="text-white/10" />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} className="transition-all duration-1000 ease-out" />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className="text-3xl font-bold" style={{ color, fontSize: size * 0.28 }}>{score}</span>
        <span className="text-xs text-neutral-500" style={{ fontSize: size * 0.1 }}>/100</span>
      </div>
    </div>
  )
}

function MiniScoreCircle({ score, max, size = 48 }: { score: number; max: number; size?: number }) {
  const pct = max > 0 ? (score / max) * 100 : 0
  const radius = (size - 4) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (pct / 100) * circumference
  const color = pct >= 80 ? '#22c55e' : pct >= 40 ? '#eab308' : '#ef4444'

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={3} className="text-white/10" />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} />
      </svg>
      <span className="absolute text-xs font-semibold" style={{ color }}>{score}</span>
    </div>
  )
}

function StepIndicator({ steps }: { steps: Step[] }) {
  return (
    <div className="space-y-2 py-4">
      {steps.map((step, i) => (
        <div key={i} className="flex items-center gap-3 text-sm">
          {step.status === 'done' ? (
            <Check className="h-4 w-4 text-green-500" />
          ) : step.status === 'running' ? (
            <Loader2 className="h-4 w-4 text-white animate-spin" />
          ) : (
            <Minus className="h-4 w-4 text-white/20" />
          )}
          <span className={step.status === 'waiting' ? 'text-neutral-500' : 'text-white'}>
            {step.label}
          </span>
        </div>
      ))}
    </div>
  )
}

function CategoryCard({ name, score, maxScore, checks }: { name: string; score: number; maxScore: number; checks: AuditResult['categories'][0]['checks'] }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <Card className="border-white/10 bg-white/[0.02]">
      <button onClick={() => setExpanded(!expanded)} className="w-full text-left">
        <CardHeader className="flex-row items-center justify-between pb-0">
          <CardTitle className="text-sm font-medium">{name}</CardTitle>
          <div className="flex items-center gap-3">
            <MiniScoreCircle score={score} max={maxScore} />
            {expanded ? <ChevronUp className="h-4 w-4 text-neutral-500" /> : <ChevronDown className="h-4 w-4 text-neutral-500" />}
          </div>
        </CardHeader>
      </button>
      {expanded && (
        <CardContent className="pt-2">
          <div className="space-y-2">
            {checks.map((check, i) => (
              <div key={i} className="flex items-start gap-2 text-sm">
                <span className="shrink-0 mt-0.5">
                  {check.status === 'pass' ? '✅' : check.status === 'warn' ? '⚠️' : '❌'}
                </span>
                <div>
                  <span className="font-medium">{check.name}</span>
                  <span className="text-neutral-500 ml-1">({check.points}/{check.maxPoints})</span>
                  <p className="text-neutral-500 text-xs mt-0.5">{check.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      )}
    </Card>
  )
}

export default function HomePage() {
  const [url, setUrl] = useState('')
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<AuditResult | null>(null)
  const [error, setError] = useState('')
  const [steps, setSteps] = useState<Step[]>([])

  const updateStep = (index: number, status: StepStatus) => {
    setSteps(prev => prev.map((s, i) => i === index ? { ...s, status } : s))
  }

  async function handleScan() {
    if (!url.trim()) return
    setScanning(true)
    setResult(null)
    setError('')

    const initialSteps: Step[] = [
      { label: 'Fetching page...', status: 'running' },
      { label: 'Checking robots.txt, sitemap, llms.txt...', status: 'waiting' },
      { label: 'Analyzing structured data...', status: 'waiting' },
      { label: 'Checking agent interaction...', status: 'waiting' },
      { label: 'Scoring...', status: 'waiting' },
    ]
    setSteps(initialSteps)

    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Scan failed')
      }

      const scanData: ScanData = await res.json()

      updateStep(0, 'done')
      updateStep(1, 'running')
      await new Promise(r => setTimeout(r, 400))
      updateStep(1, 'done')
      updateStep(2, 'running')
      await new Promise(r => setTimeout(r, 400))
      updateStep(2, 'done')
      updateStep(3, 'running')
      await new Promise(r => setTimeout(r, 300))
      updateStep(3, 'done')
      updateStep(4, 'running')
      await new Promise(r => setTimeout(r, 300))

      const auditResult = runAudit(scanData)
      updateStep(4, 'done')
      setResult(auditResult)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setScanning(false)
    }
  }

  function handleDownload() {
    if (!result) return
    const md = generateReport(result)
    const blob = new Blob([md], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    const domain = new URL(result.url).hostname
    a.download = `agent-ready-${domain}-${new Date().toISOString().slice(0, 10)}.md`
    a.click()
  }

  const ratingLabel = result
    ? result.totalScore >= 80 ? 'Agent-Ready'
    : result.totalScore >= 60 ? 'Well Prepared'
    : result.totalScore >= 40 ? 'Partially Ready'
    : result.totalScore >= 20 ? 'Needs Work'
    : 'Not Agent-Ready'
    : ''

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="mx-auto max-w-2xl px-4 py-16 sm:py-24">
        {/* Header */}
        <div className="text-center mb-12">
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight mb-3">
            Agent Ready
          </h1>
          <p className="text-neutral-400 text-lg">
            How well does your website support AI agents?
          </p>
        </div>

        {/* Input */}
        <div className="flex gap-2 mb-8">
          <Input
            placeholder="https://example.com"
            value={url}
            onChange={e => setUrl(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !scanning && handleScan()}
            disabled={scanning}
            className="flex-1 bg-white/5 border-white/10 text-white placeholder:text-neutral-600 h-12 text-base"
          />
          <Button
            onClick={handleScan}
            disabled={scanning || !url.trim()}
            className="h-12 px-6 bg-white text-black hover:bg-neutral-200 font-medium"
          >
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span className="ml-2">Scan</span>
          </Button>
        </div>

        {/* Error */}
        {error && (
          <div className="text-red-400 text-sm mb-4 p-3 rounded-md bg-red-500/10 border border-red-500/20">
            {error}
          </div>
        )}

        {/* Progress */}
        {scanning && steps.length > 0 && <StepIndicator steps={steps} />}

        {/* Results */}
        {result && (
          <div className="space-y-6 animate-in fade-in duration-500">
            {/* Score + Type */}
            <div className="flex items-center gap-6 py-6 justify-center">
              <ScoreCircle score={result.totalScore} size={140} />
              <div>
                <p className="text-xl font-semibold">{ratingLabel}</p>
                <span className="inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium bg-white/10 text-neutral-300">
                  {result.siteType}
                </span>
              </div>
            </div>

            {/* Category Cards */}
            <div className="grid gap-3">
              {result.categories.map(cat => (
                <CategoryCard key={cat.name} name={cat.name} score={cat.score} maxScore={cat.maxScore} checks={cat.checks} />
              ))}
            </div>

            {/* Quick Wins */}
            {result.quickWins.length > 0 && (
              <Card className="border-white/10 bg-white/[0.02]">
                <CardHeader>
                  <CardTitle className="text-sm font-medium">🚀 Quick Wins</CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <ol className="space-y-1.5 text-sm list-decimal list-inside text-neutral-400">
                    {result.quickWins.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            )}

            {/* Download */}
            <Button variant="outline" onClick={handleDownload} className="w-full border-white/10 text-white hover:bg-white/5">
              <Download className="h-4 w-4 mr-2" />
              Download Full Report
            </Button>
          </div>
        )}

        {/* Footer */}
        <div className="mt-16 pt-8 border-t border-white/5 text-center text-xs text-neutral-600">
          Built by{' '}
          <a href="https://github.com/clawsenbergai" className="text-neutral-400 hover:text-white transition-colors" target="_blank" rel="noopener">
            Clawsenberg
          </a>
        </div>
      </div>
    </div>
  )
}
