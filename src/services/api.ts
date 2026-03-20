import { CompanyData, LBORecommendation, InvestmentAnalysis, LBOResult, LBOScenario } from '../types';

const BASE = '/api';

export async function findLBOCandidates(query: string): Promise<LBORecommendation[]> {
  const res = await fetch(`${BASE}/candidates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error('Failed to find candidates');
  return res.json();
}

export async function fetchCompanyFinancials(ticker: string): Promise<CompanyData> {
  const res = await fetch(`${BASE}/company`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticker }),
  });
  if (!res.ok) throw new Error('Failed to fetch company');
  return res.json();
}

export async function streamAnalysis(
  company: CompanyData,
  scenario: LBOScenario,
  result: LBOResult,
  onChunk: (chunk: string) => void,
  onDone: (analysis: InvestmentAnalysis) => void,
  onError: (err: string) => void,
): Promise<void> {
  const res = await fetch(`${BASE}/analysis`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company, scenario, result }),
  });

  if (!res.ok || !res.body) { onError('Analysis request failed'); return; }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      try {
        const data = JSON.parse(line.slice(6));
        if (data.chunk) onChunk(data.chunk);
        if (data.done && data.result) onDone(data.result);
        if (data.error) onError(data.error);
      } catch { /* skip malformed */ }
    }
  }
}
