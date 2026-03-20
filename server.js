import express from 'express';
import cors from 'cors';
import Anthropic from '@anthropic-ai/sdk';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── Health ──────────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// ── Find LBO candidates ─────────────────────────────────────────────────────

app.post('/api/candidates', async (req, res) => {
  const { query } = req.body;
  try {
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 2000,
      messages: [{
        role: 'user',
        content: `You are a senior PE analyst at a top buyout fund. Identify 4 publicly-traded companies in the "${query}" sector that are excellent LBO candidates.

Ideal characteristics: stable/recurring free cash flows, pricing power, low cyclicality, strong market position, meaningful margin improvement opportunity, supportable leverage (4-7x), fragmented end markets for bolt-ons.

Return ONLY a valid JSON array (no markdown, no explanation):
[
  {
    "ticker": "TICKER",
    "name": "Full Company Name",
    "description": "2-sentence company description and why it's a strong LBO candidate",
    "rationale": "One specific compelling reason this is a strong LBO candidate",
    "financialHighlights": {
      "ebitdaMargin": "28%",
      "fcfConversion": "85%",
      "historicalGrowth": "9% CAGR"
    }
  }
]`
      }]
    });

    let text = message.content[0].text.trim();
    text = text.replace(/^```json?\n?/, '').replace(/\n?```$/, '');
    res.json(JSON.parse(text));
  } catch (err) {
    console.error('/api/candidates error:', err);
    res.status(500).json({ error: 'Failed to find candidates' });
  }
});

// ── Fetch company financials ────────────────────────────────────────────────

app.post('/api/company', async (req, res) => {
  const { ticker } = req.body;
  try {
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 3500,
      messages: [{
        role: 'user',
        content: `You are a financial analyst with deep knowledge of public company financials. Provide realistic LTM (last twelve months, as of late 2024) financial data for the company with ticker: ${ticker}.

All monetary values in USD millions. Return ONLY valid JSON (no markdown, no explanation):
{
  "ticker": "${ticker}",
  "name": "Full Company Name",
  "sector": "Sector Name",
  "description": "2-3 sentence company overview",
  "revenue": 5000,
  "ebitda": 1200,
  "ebitdaMargin": 0.24,
  "revenueGrowthRate": 0.08,
  "netDebt": 800,
  "fcfConversionRate": 0.82,
  "capexPercent": 0.04,
  "taxRate": 0.22,
  "daPercent": 0.06,
  "wcChangePercent": 0.01,
  "moat": "Specific description of competitive advantage / economic moat",
  "riskFactors": ["Risk 1", "Risk 2", "Risk 3", "Risk 4", "Risk 5"],
  "historicalData": [
    {"year": "2020", "revenue": 3200, "ebitda": 680, "industryRevenueAvg": 2800, "industryEbitdaAvg": 560},
    {"year": "2021", "revenue": 3800, "ebitda": 820, "industryRevenueAvg": 3100, "industryEbitdaAvg": 620},
    {"year": "2022", "revenue": 4300, "ebitda": 980, "industryRevenueAvg": 3500, "industryEbitdaAvg": 700},
    {"year": "2023", "revenue": 4700, "ebitda": 1100, "industryRevenueAvg": 3900, "industryEbitdaAvg": 780},
    {"year": "2024", "revenue": 5000, "ebitda": 1200, "industryRevenueAvg": 4200, "industryEbitdaAvg": 840}
  ],
  "suggestedScenario": {
    "base": {
      "entryMultiple": 12.0,
      "leverageMultiple": 5.5,
      "exitMultiple": 12.0,
      "exitYear": 5,
      "costOfDebt": 0.075,
      "transactionFeesPercent": 0.02,
      "revenueGrowthRate": 0.07,
      "ebitdaMarginImprovement": 50
    },
    "bull": {
      "entryMultiple": 12.0,
      "leverageMultiple": 5.5,
      "exitMultiple": 13.5,
      "exitYear": 5,
      "costOfDebt": 0.075,
      "transactionFeesPercent": 0.02,
      "revenueGrowthRate": 0.10,
      "ebitdaMarginImprovement": 100
    },
    "bear": {
      "entryMultiple": 12.0,
      "leverageMultiple": 5.5,
      "exitMultiple": 10.5,
      "exitYear": 6,
      "costOfDebt": 0.09,
      "transactionFeesPercent": 0.02,
      "revenueGrowthRate": 0.04,
      "ebitdaMarginImprovement": 0
    }
  }
}

Use your best knowledge of ${ticker}'s actual public financials. Make all numbers realistic and internally consistent.`
      }]
    });

    let text = message.content[0].text.trim();
    text = text.replace(/^```json?\n?/, '').replace(/\n?```$/, '');
    res.json(JSON.parse(text));
  } catch (err) {
    console.error('/api/company error:', err);
    res.status(500).json({ error: 'Failed to fetch company data' });
  }
});

// ── Investment analysis (streaming SSE) ────────────────────────────────────

app.post('/api/analysis', async (req, res) => {
  const { company, scenario, result } = req.body;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const irrPct = (result.irr * 100).toFixed(1);
  const moicStr = result.moic.toFixed(2);

  const prompt = `You are a senior partner at a top-decile private equity fund. Analyze this LBO and produce a thorough investment committee memo.

COMPANY: ${company.name} (${company.ticker}) — ${company.sector}
MOAT: ${company.moat}

LBO ASSUMPTIONS:
- Entry: ${scenario.entryMultiple}x EV/EBITDA
- Leverage: ${scenario.leverageMultiple}x Debt/EBITDA
- Exit: ${scenario.exitMultiple}x EV/EBITDA after ${scenario.exitYear} years
- Revenue Growth: ${(scenario.revenueGrowthRate * 100).toFixed(1)}%/yr
- EBITDA Margin Improvement: ${scenario.ebitdaMarginImprovement}bps/yr
- Cost of Debt: ${(scenario.costOfDebt * 100).toFixed(1)}%

RETURNS:
- IRR: ${irrPct}%
- MOIC: ${moicStr}x
- Entry Equity: $${result.totalSources.equity.toFixed(0)}M
- Exit Equity: $${result.exitEquity.toFixed(0)}M
- Debt Paydown: $${result.totalDebtPaidDown.toFixed(0)}M (${((result.totalDebtPaidDown / result.initialDebt) * 100).toFixed(0)}% of initial)
- Exit Leverage: ${result.creditRatios.finalLeverage.toFixed(2)}x
- Avg Interest Coverage: ${result.creditRatios.avgInterestCoverage.toFixed(2)}x

COMPANY FINANCIALS:
- LTM Revenue: $${company.revenue.toFixed(0)}M | EBITDA: $${company.ebitda.toFixed(0)}M (${(company.ebitdaMargin * 100).toFixed(1)}% margin)
- FCF Conversion: ${(company.fcfConversionRate * 100).toFixed(0)}% | Revenue CAGR: ${(company.revenueGrowthRate * 100).toFixed(1)}%

Respond with ONLY a JSON object (no markdown fences):
{
  "verdict": "YES" | "MAYBE" | "NO",
  "rationale": "One sharp sentence explaining the verdict",
  "memo": "650-800 word investment memo with clear section headers: EXECUTIVE SUMMARY, BUSINESS QUALITY, VALUE CREATION PLAN, TRANSACTION STRUCTURE, RISKS & MITIGANTS, EXIT CONSIDERATIONS",
  "keyRisks": ["Risk 1", "Risk 2", "Risk 3", "Risk 4", "Risk 5"],
  "keyOpportunities": ["Opportunity 1", "Opportunity 2", "Opportunity 3", "Opportunity 4", "Opportunity 5"],
  "comparableTransactions": ["Deal name — details and implied multiple", "Deal name — details", "Deal name — details"]
}

Thresholds: YES = IRR ≥ 22% + strong business quality; MAYBE = IRR 17–22% or mixed signals; NO = IRR < 17% or fundamental business concerns.`;

  try {
    const stream = client.messages.stream({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 2500,
      messages: [{ role: 'user', content: prompt }]
    });

    let fullText = '';

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        fullText += event.delta.text;
        res.write(`data: ${JSON.stringify({ chunk: event.delta.text })}\n\n`);
      }
    }

    try {
      const cleaned = fullText.trim().replace(/^```json?\n?/, '').replace(/\n?```$/, '');
      const parsed = JSON.parse(cleaned);
      res.write(`data: ${JSON.stringify({ done: true, result: parsed })}\n\n`);
    } catch {
      res.write(`data: ${JSON.stringify({ done: true, error: 'JSON parse failed' })}\n\n`);
    }

    res.end();
  } catch (err) {
    console.error('/api/analysis error:', err);
    res.write(`data: ${JSON.stringify({ error: 'Analysis failed' })}\n\n`);
    res.end();
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`✓ LBO Analyzer API running on http://localhost:${PORT}`));
