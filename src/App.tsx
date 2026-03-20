import React, { useState, useEffect, useRef } from 'react';
import { CompanyData, InvestmentAnalysis, LBORecommendation, LBOResult, LBOScenario, SavedAnalysis, ScenarioPreset } from './types';
import { findLBOCandidates, fetchCompanyFinancials, streamAnalysis } from './services/api';
import { calculateLBO, formatCompact, formatPercent } from './utils/lboMath';
import { jsPDF } from 'jspdf';
import {
  TrendingUp, Search, ShieldAlert, ChevronRight, Loader2, FileText,
  RefreshCw, ArrowLeft, Layers, BarChart3, ShieldCheck, Target,
  Globe, Database, Cpu, CheckCircle, XCircle, AlertTriangle,
  History, Download, Zap, Clock, BookOpen, TrendingDown,
} from 'lucide-react';
import {
  CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area,
  XAxis, YAxis, LineChart, Line, Legend, BarChart, Bar, Cell,
} from 'recharts';

// ── Helpers ──────────────────────────────────────────────────────────────────

const irrColor = (irr: number) =>
  irr >= 0.25 ? 'text-emerald-400' : irr >= 0.18 ? 'text-yellow-400' : 'text-red-400';

const sensitivityBg = (irr: number) => {
  if (irr >= 0.30) return 'bg-emerald-500/20 text-emerald-300 font-bold';
  if (irr >= 0.25) return 'bg-emerald-500/10 text-emerald-400 font-bold';
  if (irr >= 0.20) return 'bg-yellow-500/10 text-yellow-300';
  if (irr >= 0.15) return 'bg-orange-500/10 text-orange-400';
  return 'text-neutral-700';
};

const SCENARIO_LABELS: Record<ScenarioPreset, string> = {
  bear: 'Bear',
  base: 'Base',
  bull: 'Bull',
};

const SCENARIO_COLORS: Record<ScenarioPreset, string> = {
  bear: 'text-red-400 border-red-500/40 bg-red-500/10',
  base: 'text-blue-400 border-blue-500/40 bg-blue-500/10',
  bull: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10',
};

const HISTORY_KEY = 'lbo_history';

function loadHistory(): SavedAnalysis[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]'); } catch { return []; }
}

function saveToHistory(entry: SavedAnalysis) {
  const hist = loadHistory().filter(h => h.ticker !== entry.ticker);
  localStorage.setItem(HISTORY_KEY, JSON.stringify([entry, ...hist].slice(0, 10)));
}

// ── App ───────────────────────────────────────────────────────────────────────

const App: React.FC = () => {
  const [view, setView] = useState<'home' | 'results' | 'detail'>('home');
  const [navigatedFrom, setNavigatedFrom] = useState<'home' | 'results'>('home');

  const [candidates, setCandidates] = useState<LBORecommendation[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<CompanyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [tickerQuery, setTickerQuery] = useState('');
  const [analysis, setAnalysis] = useState<InvestmentAnalysis | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);

  const [scenario, setScenario] = useState<LBOScenario>({
    entryMultiple: 12, leverageMultiple: 5.5, exitMultiple: 12,
    exitYear: 5, costOfDebt: 0.075, transactionFeesPercent: 0.02,
    revenueGrowthRate: 0.07, ebitdaMarginImprovement: 50,
  });
  const [activePreset, setActivePreset] = useState<ScenarioPreset>('base');
  const [lboResult, setLboResult] = useState<LBOResult | null>(null);
  const [history, setHistory] = useState<SavedAnalysis[]>(loadHistory);

  const applyCompanyData = async (company: CompanyData, from: 'home' | 'results', preset: ScenarioPreset = 'base') => {
    setSelectedCompany(company);
    setAnalysis(null);
    setStreamingText('');
    const newScenario = company.suggestedScenario[preset];
    setScenario(newScenario);
    setActivePreset(preset);
    const res = calculateLBO(company, newScenario);
    setLboResult(res);
    setNavigatedFrom(from);
    setView('detail');
    runAnalysis(company, newScenario, res);
  };

  const runAnalysis = (company: CompanyData, scen: LBOScenario, res: LBOResult) => {
    setAnalysis(null);
    setStreamingText('');
    setIsStreaming(true);
    streamAnalysis(
      company, scen, res,
      (chunk) => setStreamingText(prev => prev + chunk),
      (result) => { setAnalysis(result); setIsStreaming(false); },
      (_err) => setIsStreaming(false),
    );
  };

  const performSearch = async (query: string) => {
    setLoading(true); setError(null);
    try {
      setCandidates(await findLBOCandidates(query));
      setView('results');
    } catch { setError('Failed to fetch sector candidates. Please try again.'); }
    finally { setLoading(false); }
  };

  const handleTickerLookup = async (ticker: string) => {
    if (!ticker.trim()) return;
    setLoading(true); setError(null);
    try {
      const company = await fetchCompanyFinancials(ticker.toUpperCase());
      await applyCompanyData(company, 'home');
    } catch { setError(`No data found for "${ticker.toUpperCase()}".`); }
    finally { setLoading(false); }
  };

  const handleSelectCompany = async (ticker: string) => {
    setLoading(true); setError(null);
    try {
      const company = await fetchCompanyFinancials(ticker);
      await applyCompanyData(company, 'results');
    } catch { setError('Failed to load company data.'); }
    finally { setLoading(false); }
  };

  const handlePresetChange = (preset: ScenarioPreset) => {
    if (!selectedCompany) return;
    setActivePreset(preset);
    const newScenario = selectedCompany.suggestedScenario[preset];
    setScenario(newScenario);
    const res = calculateLBO(selectedCompany, newScenario);
    setLboResult(res);
    runAnalysis(selectedCompany, newScenario, res);
  };

  const handleRecalculate = async () => {
    if (!selectedCompany) return;
    setIsRecalculating(true);
    const res = calculateLBO(selectedCompany, scenario);
    setLboResult(res);
    runAnalysis(selectedCompany, scenario, res);
    setIsRecalculating(false);
  };

  // Save to history when analysis completes
  useEffect(() => {
    if (analysis && selectedCompany && lboResult) {
      const entry: SavedAnalysis = {
        id: Date.now().toString(),
        ticker: selectedCompany.ticker,
        name: selectedCompany.name,
        irr: lboResult.irr,
        moic: lboResult.moic,
        verdict: analysis.verdict,
        timestamp: Date.now(),
      };
      saveToHistory(entry);
      setHistory(loadHistory());
    }
  }, [analysis]);

  const handleExportPDF = () => {
    if (!selectedCompany || !lboResult || !analysis) {
      setError('Analysis is still loading. Please wait before exporting.');
      return;
    }
    const doc = new jsPDF();
    const m = 20;
    let y = m;

    doc.setFontSize(20); doc.setFont('helvetica', 'bold');
    doc.text('Kampine LBO Project — Investment Analysis', m, y); y += 10;
    doc.setFontSize(13); doc.setFont('helvetica', 'normal');
    doc.text(`${selectedCompany.name} (${selectedCompany.ticker}) — ${selectedCompany.sector}`, m, y); y += 12;

    const isYes = analysis.verdict === 'YES', isMaybe = analysis.verdict === 'MAYBE';
    const [r, g, b] = isYes ? [16, 185, 129] : isMaybe ? [234, 179, 8] : [220, 38, 38];
    doc.setFillColor(10, 10, 10); doc.rect(m, y, 170, 22, 'F');
    doc.setDrawColor(r, g, b); doc.rect(m, y, 170, 22);
    doc.setFont('helvetica', 'bold'); doc.setTextColor(r, g, b); doc.setFontSize(12);
    doc.text(`VERDICT: ${analysis.verdict}  —  IRR: ${formatPercent(lboResult.irr)}  |  MOIC: ${lboResult.moic.toFixed(2)}x`, m + 5, y + 9);
    doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(180, 180, 180);
    doc.text(analysis.rationale.slice(0, 90), m + 5, y + 17); y += 30;

    doc.setTextColor(0, 0, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    doc.text('Key Metrics', m, y); y += 8; doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    const metrics: [string, string][] = [
      ['Entry Multiple', `${scenario.entryMultiple}x`],
      ['Leverage', `${scenario.leverageMultiple}x`],
      ['Exit Multiple', `${scenario.exitMultiple}x`],
      ['Holding Period', `${scenario.exitYear} years`],
      ['Cost of Debt', formatPercent(scenario.costOfDebt)],
      ['Revenue Growth', formatPercent(scenario.revenueGrowthRate)],
      ['Margin Improvement', `${scenario.ebitdaMarginImprovement}bps/yr`],
      ['Exit Equity', formatCompact(lboResult.exitEquity)],
      ['Debt Paydown', formatCompact(lboResult.totalDebtPaidDown)],
    ];
    metrics.forEach(([l, v]) => { doc.text(l, m, y); doc.text(v, m + 90, y); y += 7; });
    y += 5;

    doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    doc.text('Investment Memorandum', m, y); y += 8;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.splitTextToSize(analysis.memo, 170).forEach((line: string) => {
      if (y > 270) { doc.addPage(); y = m; }
      doc.text(line, m, y); y += 5;
    });

    doc.save(`${selectedCompany.ticker}_LBO_Analysis.pdf`);
  };

  if (view === 'home') return (
    <>
      {error && <ErrorToast message={error} onDismiss={() => setError(null)} />}
      <HomeView
        onSearch={performSearch} searchQuery={searchQuery} setSearchQuery={setSearchQuery}
        onTickerLookup={handleTickerLookup} tickerQuery={tickerQuery} setTickerQuery={setTickerQuery}
        loading={loading} history={history}
        onHistorySelect={(ticker) => handleTickerLookup(ticker)}
      />
    </>
  );

  if (view === 'results') return (
    <>
      {error && <ErrorToast message={error} onDismiss={() => setError(null)} />}
      <ResultsView candidates={candidates} onSelect={handleSelectCompany} loading={loading}
        onBack={() => setView('home')} sector={searchQuery} />
    </>
  );

  if (view === 'detail' && selectedCompany && lboResult) return (
    <>
      {error && <ErrorToast message={error} onDismiss={() => setError(null)} />}
      <DetailView
        company={selectedCompany} result={lboResult} scenario={scenario}
        setScenario={setScenario} onRecalculate={handleRecalculate}
        isRecalculating={isRecalculating} onExportPDF={handleExportPDF}
        onBack={() => setView(navigatedFrom)} analysis={analysis}
        streamingText={streamingText} isStreaming={isStreaming}
        activePreset={activePreset} onPresetChange={handlePresetChange}
      />
    </>
  );

  return <div className="p-20 flex items-center justify-center"><Loader2 className="animate-spin text-blue-500" size={40} /></div>;
};

// ── ErrorToast ────────────────────────────────────────────────────────────────

const ErrorToast: React.FC<{ message: string; onDismiss: () => void }> = ({ message, onDismiss }) => (
  <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-3 bg-red-950 border border-red-500/40 text-red-300 text-sm font-bold px-6 py-4 rounded-2xl shadow-2xl animate-in slide-in-from-top-4 duration-300">
    <AlertTriangle size={16} className="text-red-400 shrink-0" />
    <span>{message}</span>
    <button onClick={onDismiss} className="ml-4 text-red-500 hover:text-white transition-colors text-xs uppercase tracking-widest">Dismiss</button>
  </div>
);

// ── HomeView ──────────────────────────────────────────────────────────────────

const HomeView: React.FC<{
  onSearch: (q: string) => void; searchQuery: string; setSearchQuery: (q: string) => void;
  onTickerLookup: (t: string) => void; tickerQuery: string; setTickerQuery: (t: string) => void;
  loading: boolean; history: SavedAnalysis[]; onHistorySelect: (ticker: string) => void;
}> = ({ onSearch, searchQuery, setSearchQuery, onTickerLookup, tickerQuery, setTickerQuery, loading, history, onHistorySelect }) => (
  <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-6 relative overflow-hidden">
    <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-blue-600/8 blur-[160px] rounded-full" />
    <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-indigo-600/8 blur-[160px] rounded-full" />

    <div className="max-w-6xl w-full z-10 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
      {/* Left */}
      <div className="space-y-8 animate-in fade-in slide-in-from-left-8 duration-1000">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-500/10 border border-blue-500/20 rounded-full text-blue-400 text-[10px] font-black uppercase tracking-[0.2em]">
          <Zap size={10} /> Strategic Sourcing Engine v5.0 · Claude
        </div>
        <h1 className="text-7xl md:text-8xl font-black text-white tracking-tighter leading-[0.9]">
          Kampine <span className="text-neutral-700">Project</span>
        </h1>
        <p className="text-xl text-neutral-400 font-light max-w-lg leading-relaxed">
          AI-powered LBO modeling with real-time streaming analysis. Source deals, model returns, and generate investment committee memos in seconds.
        </p>
        <div className="grid grid-cols-2 gap-4 pt-2">
          {[
            { icon: <Database className="text-blue-500 mb-2" size={18} />, title: 'Claude Intelligence', desc: 'Powered by Claude claude-opus-4-6 for institutional-grade analysis.' },
            { icon: <Cpu className="text-emerald-500 mb-2" size={18} />, title: 'Live Streaming', desc: 'Watch Claude build your investment memo in real time.' },
            { icon: <TrendingUp className="text-purple-500 mb-2" size={18} />, title: 'Bull / Base / Bear', desc: 'Instantly switch between three pre-built scenario presets.' },
            { icon: <Globe className="text-yellow-500 mb-2" size={18} />, title: 'Returns Bridge', desc: 'Visual attribution of revenue, margin, multiple, and debt drivers.' },
          ].map(({ icon, title, desc }) => (
            <div key={title} className="p-4 bg-neutral-900/50 border border-white/5 rounded-2xl hover:border-white/10 transition-colors">
              {icon}
              <h4 className="text-white text-sm font-bold">{title}</h4>
              <p className="text-neutral-500 text-xs mt-1">{desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Right */}
      <div className="space-y-5 animate-in fade-in slide-in-from-right-8 duration-1000 delay-200">
        {/* Sector search */}
        <div className="bg-[#0f0f0f] border border-white/5 p-7 rounded-[2rem] shadow-2xl relative overflow-hidden group hover:border-white/10 transition-colors">
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity"><Globe size={80} /></div>
          <h3 className="text-base font-bold text-white mb-1 flex items-center gap-2"><Target className="text-blue-500" size={18} /> Sector Scouting</h3>
          <p className="text-neutral-500 text-xs mb-5">AI sources 4 high-yield LBO candidates from any industry.</p>
          <form onSubmit={(e) => { e.preventDefault(); onSearch(searchQuery); }} className="flex gap-2">
            <input type="text" placeholder="e.g. HealthTech, Defense, Logistics..."
              className="flex-1 bg-black border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:border-blue-500 outline-none transition-all"
              value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            <button disabled={loading} className="bg-blue-600 hover:bg-blue-500 text-white px-5 rounded-xl font-bold transition-all active:scale-95 disabled:opacity-50">
              {loading ? <Loader2 className="animate-spin" size={18} /> : <ChevronRight size={18} />}
            </button>
          </form>
        </div>

        {/* Ticker lookup */}
        <div className="bg-[#0f0f0f] border border-white/5 p-7 rounded-[2rem] shadow-2xl relative overflow-hidden group hover:border-white/10 transition-colors">
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity"><FileText size={80} /></div>
          <h3 className="text-base font-bold text-white mb-1 flex items-center gap-2"><Search className="text-emerald-500" size={18} /> Direct Ticker Lookup</h3>
          <p className="text-neutral-500 text-xs mb-5">Jump directly to any public company with AI-populated parameters.</p>
          <form onSubmit={(e) => { e.preventDefault(); onTickerLookup(tickerQuery); }} className="flex gap-2">
            <input type="text" placeholder="e.g. MSFT, ADBE, VEEV..."
              className="flex-1 bg-black border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:border-emerald-500 outline-none transition-all uppercase"
              value={tickerQuery} onChange={(e) => setTickerQuery(e.target.value)} />
            <button disabled={loading} className="bg-emerald-600 hover:bg-emerald-500 text-white px-5 rounded-xl font-bold transition-all active:scale-95 disabled:opacity-50">
              {loading ? <Loader2 className="animate-spin" size={18} /> : <ChevronRight size={18} />}
            </button>
          </form>
        </div>

        {/* History */}
        {history.length > 0 && (
          <div className="bg-[#0f0f0f] border border-white/5 p-5 rounded-[1.5rem]">
            <h3 className="text-[10px] font-black text-neutral-600 uppercase tracking-widest mb-4 flex items-center gap-2"><History size={12} /> Recent Analyses</h3>
            <div className="space-y-2">
              {history.slice(0, 4).map(h => (
                <button key={h.id} onClick={() => onHistorySelect(h.ticker)}
                  className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-colors group">
                  <div className="flex items-center gap-3">
                    <span className="mono text-[10px] text-blue-500 bg-blue-500/10 px-2 py-0.5 rounded font-bold">{h.ticker}</span>
                    <span className="text-xs text-neutral-400 group-hover:text-white transition-colors truncate max-w-[120px]">{h.name}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-xs font-bold ${h.irr >= 0.22 ? 'text-emerald-400' : h.irr >= 0.17 ? 'text-yellow-400' : 'text-red-400'}`}>{formatPercent(h.irr)}</span>
                    <span className={`text-[9px] px-2 py-0.5 rounded-full font-black ${h.verdict === 'YES' ? 'bg-emerald-500/10 text-emerald-400' : h.verdict === 'MAYBE' ? 'bg-yellow-500/10 text-yellow-400' : 'bg-red-500/10 text-red-400'}`}>{h.verdict}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  </div>
);

// ── ResultsView ───────────────────────────────────────────────────────────────

const ResultsView: React.FC<{
  candidates: LBORecommendation[]; onSelect: (t: string) => void;
  loading: boolean; onBack: () => void; sector: string;
}> = ({ candidates, onSelect, loading, onBack, sector }) => (
  <div className="min-h-screen bg-[#050505] p-6 flex flex-col animate-in fade-in duration-500">
    <header className="max-w-7xl mx-auto w-full flex items-center justify-between mb-10">
      <button onClick={onBack} className="flex items-center gap-2 text-neutral-500 hover:text-white transition-colors group">
        <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" /> Back
      </button>
      <div className="flex items-center gap-2">
        <div className="h-2 w-2 rounded-full bg-blue-500 animate-pulse" />
        <span className="text-[10px] font-black text-neutral-600 uppercase tracking-widest">Market Scan Complete</span>
      </div>
    </header>
    <div className="max-w-7xl mx-auto w-full space-y-10">
      <div>
        <h2 className="text-5xl font-black text-white tracking-tighter">Universe: <span className="text-blue-500">{sector}</span></h2>
        <p className="text-neutral-500 mt-2">Claude identified 4 candidates with optimal cash-flow and leverage profiles.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {candidates.map((c, i) => (
          <div key={c.ticker} onClick={() => onSelect(c.ticker)}
            style={{ animationDelay: `${i * 100}ms` }}
            className="group bg-[#0f0f0f] border border-white/5 rounded-3xl p-8 cursor-pointer hover:border-blue-500/40 hover:bg-[#151515] transition-all animate-in slide-in-from-bottom-6 duration-700">
            <div className="flex justify-between items-start mb-5">
              <div>
                <span className="mono text-blue-500 font-bold text-[10px] bg-blue-500/10 px-3 py-1 rounded-full mb-3 inline-block uppercase tracking-wider">{c.ticker}</span>
                <h3 className="text-3xl font-bold text-white group-hover:text-blue-400 transition-colors tracking-tight">{c.name}</h3>
              </div>
              <ChevronRight className="text-neutral-700 group-hover:text-white transition-all transform group-hover:translate-x-1 mt-1" size={20} />
            </div>
            <p className="text-neutral-400 text-sm line-clamp-2 mb-6 leading-relaxed font-light">{c.description}</p>
            <div className="p-4 bg-blue-500/5 border border-blue-500/10 rounded-2xl mb-6">
              <p className="text-[10px] font-black text-blue-500 uppercase tracking-widest mb-1">Why LBO?</p>
              <p className="text-neutral-300 text-xs leading-relaxed">{c.rationale}</p>
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-white/5 pt-5">
              {[
                ['EBITDA Margin', c.financialHighlights.ebitdaMargin],
                ['FCF Conv.', c.financialHighlights.fcfConversion],
                ['Hist. Growth', c.financialHighlights.historicalGrowth],
              ].map(([label, val]) => (
                <div key={label}>
                  <p className="text-[9px] uppercase font-bold text-neutral-600 tracking-tighter mb-1">{label}</p>
                  <p className="text-white font-bold text-sm">{val}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
    {loading && (
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex flex-col items-center justify-center">
        <div className="p-10 bg-neutral-900 border border-white/10 rounded-[2.5rem] flex flex-col items-center">
          <Loader2 className="animate-spin text-blue-500 mb-6" size={50} />
          <h3 className="text-xl font-black text-white tracking-tighter">Loading Company Data</h3>
          <p className="text-neutral-500 mt-2 text-center text-sm">Claude is building your financial model...</p>
        </div>
      </div>
    )}
  </div>
);

// ── DetailView ────────────────────────────────────────────────────────────────

const DetailView: React.FC<{
  company: CompanyData; result: LBOResult; scenario: LBOScenario;
  setScenario: (s: LBOScenario) => void; onRecalculate: () => void;
  isRecalculating: boolean; onExportPDF: () => void; onBack: () => void;
  analysis: InvestmentAnalysis | null; streamingText: string; isStreaming: boolean;
  activePreset: ScenarioPreset; onPresetChange: (p: ScenarioPreset) => void;
}> = ({ company, result, scenario, setScenario, onRecalculate, isRecalculating, onExportPDF, onBack, analysis, streamingText, isStreaming, activePreset, onPresetChange }) => {

  const verdictStyle = analysis?.verdict === 'YES'
    ? { border: 'border-emerald-500/50', bg: 'bg-emerald-500/8', icon: <CheckCircle className="text-emerald-500" size={22} />, text: 'text-emerald-400' }
    : analysis?.verdict === 'MAYBE'
    ? { border: 'border-yellow-500/50', bg: 'bg-yellow-500/8', icon: <AlertTriangle className="text-yellow-400" size={22} />, text: 'text-yellow-400' }
    : { border: 'border-red-500/50', bg: 'bg-red-500/8', icon: <XCircle className="text-red-500" size={22} />, text: 'text-red-400' };

  const returnsData = [
    { name: 'Revenue\nGrowth', value: Math.max(0, result.returnsAttribution.revenueGrowthContrib), raw: result.returnsAttribution.revenueGrowthContrib, color: '#3b82f6' },
    { name: 'Margin\nExpansion', value: Math.max(0, result.returnsAttribution.marginExpansionContrib), raw: result.returnsAttribution.marginExpansionContrib, color: '#10b981' },
    { name: 'Multiple\nExpansion', value: result.returnsAttribution.multipleExpansionContrib, raw: result.returnsAttribution.multipleExpansionContrib, color: result.returnsAttribution.multipleExpansionContrib >= 0 ? '#8b5cf6' : '#ef4444' },
    { name: 'Debt\nPaydown', value: Math.max(0, result.returnsAttribution.debtPaydownContrib), raw: result.returnsAttribution.debtPaydownContrib, color: '#f59e0b' },
  ];

  return (
    <div className="min-h-screen bg-[#050505] flex flex-col animate-in fade-in duration-500">
      {/* Header */}
      <header className="h-16 border-b border-white/5 bg-black/60 backdrop-blur-md sticky top-0 z-50 flex items-center px-6 justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button onClick={onBack} className="p-2 hover:bg-white/5 rounded-full transition-colors shrink-0">
            <ArrowLeft size={18} className="text-neutral-400" />
          </button>
          <span className="mono font-bold text-blue-500 bg-blue-500/10 px-2 py-0.5 rounded text-xs shrink-0">{company.ticker}</span>
          <h1 className="text-white font-black tracking-tight text-sm truncate hidden sm:block">{company.name}</h1>
        </div>

        {/* Scenario presets */}
        <div className="flex items-center gap-1 bg-white/5 rounded-xl p-1 shrink-0">
          {(['bear', 'base', 'bull'] as ScenarioPreset[]).map(p => (
            <button key={p} onClick={() => onPresetChange(p)}
              className={`px-4 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all ${activePreset === p ? SCENARIO_COLORS[p] + ' border' : 'text-neutral-600 hover:text-neutral-300'}`}>
              {p === 'bear' ? '↓' : p === 'bull' ? '↑' : '—'} {SCENARIO_LABELS[p]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button onClick={onExportPDF} disabled={!analysis}
            title={!analysis ? 'Waiting for analysis...' : 'Export PDF'}
            className="flex items-center gap-2 text-xs font-bold text-neutral-400 hover:text-white border border-white/10 px-3 py-2 rounded-xl hover:bg-white/5 transition-all disabled:opacity-40 disabled:cursor-not-allowed">
            <Download size={13} /> <span className="hidden md:inline">Export</span>
          </button>
          <button onClick={onRecalculate} disabled={isRecalculating}
            className="flex items-center gap-2 text-xs font-bold text-white bg-blue-600 px-4 py-2 rounded-xl hover:bg-blue-500 transition-all shadow-lg shadow-blue-600/20 disabled:opacity-60">
            {isRecalculating ? <><Loader2 size={13} className="animate-spin" /> Calculating...</> : <><RefreshCw size={13} /> Recalculate</>}
          </button>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-12 overflow-hidden">
        {/* Sidebar */}
        <aside className="col-span-12 lg:col-span-3 border-r border-white/5 p-6 space-y-8 overflow-y-auto custom-scrollbar">
          {/* Verdict */}
          <div className={`p-5 rounded-[1.5rem] border-2 flex flex-col items-center text-center space-y-2 ${analysis ? verdictStyle.bg + ' ' + verdictStyle.border : 'bg-white/5 border-white/10'}`}>
            {analysis ? (
              <>
                <div className="flex items-center gap-2">{verdictStyle.icon}<span className={`text-xl font-black ${verdictStyle.text}`}>INVEST? {analysis.verdict}</span></div>
                <p className="text-[10px] text-neutral-300 leading-relaxed">{analysis.rationale}</p>
              </>
            ) : (
              <div className="flex items-center gap-2 py-2">
                <Loader2 className="animate-spin text-blue-500" size={18} />
                <span className="text-xs text-neutral-500 font-bold">{isStreaming ? 'Claude is analyzing...' : 'Processing...'}</span>
              </div>
            )}
          </div>

          {/* Scenario inputs */}
          <div>
            <h3 className="text-[10px] font-black text-neutral-600 uppercase tracking-widest mb-6 flex items-center gap-2"><Layers size={12} /> Transaction Inputs</h3>
            <div className="space-y-7">
              <AssumptionInput label="Entry Multiple"        value={scenario.entryMultiple}              step={0.1} min={4}  max={25} unit="x"    onChange={v => setScenario({ ...scenario, entryMultiple: v })} />
              <AssumptionInput label="Leverage (D/EBITDA)"  value={scenario.leverageMultiple}           step={0.1} min={1}  max={9}  unit="x"    onChange={v => setScenario({ ...scenario, leverageMultiple: v })} />
              <AssumptionInput label="Exit Multiple"        value={scenario.exitMultiple}               step={0.1} min={4}  max={25} unit="x"    onChange={v => setScenario({ ...scenario, exitMultiple: v })} />
              <AssumptionInput label="Holding Period"       value={scenario.exitYear}                   step={1}   min={2}  max={10} unit=" Yrs" onChange={v => setScenario({ ...scenario, exitYear: v })} />
              <AssumptionInput label="Revenue Growth"       value={scenario.revenueGrowthRate * 100}    step={0.5} min={0}  max={25} unit="%"    onChange={v => setScenario({ ...scenario, revenueGrowthRate: v / 100 })} />
              <AssumptionInput label="Margin Improvement"   value={scenario.ebitdaMarginImprovement}   step={10}  min={-100} max={300} unit="bps" onChange={v => setScenario({ ...scenario, ebitdaMarginImprovement: v })} />
              <AssumptionInput label="Cost of Debt"         value={scenario.costOfDebt * 100}           step={0.1} min={3}  max={18} unit="%"    onChange={v => setScenario({ ...scenario, costOfDebt: v / 100 })} />
              <AssumptionInput label="Transaction Fees"     value={scenario.transactionFeesPercent * 100} step={0.1} min={0} max={5} unit="%" onChange={v => setScenario({ ...scenario, transactionFeesPercent: v / 100 })} />
            </div>
          </div>

          {/* Sources & Uses */}
          <div className="border-t border-white/5 pt-7">
            <h3 className="text-[10px] font-black text-neutral-600 uppercase tracking-widest mb-5 flex items-center gap-2"><BookOpen size={12} /> Sources & Uses</h3>
            <div className="space-y-1 text-[11px] mono">
              <div className="flex justify-between text-neutral-500 pb-2 border-b border-white/5">
                <span className="font-black uppercase">Sources</span><span className="font-black uppercase">Uses</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-blue-400">Debt</span><span className="text-neutral-300">{formatCompact(result.totalSources.debt)}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-emerald-400">Equity</span><span className="text-neutral-300">{formatCompact(result.totalSources.equity)}</span>
              </div>
              <div className="flex justify-between py-1 border-t border-white/5 text-white font-black pt-2">
                <span>Total</span><span>{formatCompact(result.totalSources.debt + result.totalSources.equity)}</span>
              </div>
              <div className="mt-2 pt-2 border-t border-white/5 space-y-1">
                <div className="flex justify-between py-1"><span className="text-neutral-400">Purchase Price</span><span className="text-neutral-300">{formatCompact(result.purchasePrice)}</span></div>
                <div className="flex justify-between py-1"><span className="text-neutral-400">Fees</span><span className="text-neutral-300">{formatCompact(result.transactionFees)}</span></div>
              </div>
              <div className="flex justify-between text-[10px] text-neutral-600 pt-1">
                <span>Equity %</span>
                <span>{((result.totalSources.equity / (result.totalSources.debt + result.totalSources.equity)) * 100).toFixed(0)}%</span>
              </div>
            </div>
          </div>

          {/* Credit ratios */}
          <div className="border-t border-white/5 pt-7">
            <h3 className="text-[10px] font-black text-neutral-600 uppercase tracking-widest mb-5 flex items-center gap-2"><ShieldCheck size={12} /> Credit Performance</h3>
            <div className="space-y-3">
              <RatioGauge label="Int. Coverage (Avg)" value={result.creditRatios.avgInterestCoverage.toFixed(2) + 'x'} status={result.creditRatios.avgInterestCoverage > 3 ? 'Safe' : 'Watch'} />
              <RatioGauge label="Min DSCR" value={result.creditRatios.minDSCR.toFixed(2) + 'x'} status={result.creditRatios.minDSCR > 1.1 ? 'Safe' : 'Watch'} />
              <RatioGauge label="Peak Leverage" value={result.creditRatios.peakLeverage.toFixed(2) + 'x'} status={result.creditRatios.peakLeverage < 7 ? 'Safe' : 'High'} />
              <RatioGauge label="Exit Leverage" value={result.creditRatios.finalLeverage.toFixed(2) + 'x'} status={result.creditRatios.finalLeverage < 4 ? 'Safe' : 'High'} />
            </div>
          </div>
        </aside>

        {/* Main content */}
        <main className="col-span-12 lg:col-span-9 p-6 space-y-6 overflow-y-auto custom-scrollbar bg-[#050505]">
          {/* KPI cards */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <SummaryCard label="Projected IRR" value={formatPercent(result.irr)} irrValue={result.irr} />
            <SummaryCard label="Exit MOIC" value={result.moic.toFixed(2) + 'x'} neutral />
            <SummaryCard label="Exit Equity" value={formatCompact(result.exitEquity)} />
            <SummaryCard label="Debt Paydown" value={formatPercent(result.totalDebtPaidDown / result.initialDebt)} />
          </div>

          {/* Charts row 1 */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <ChartPanel title="Historical Performance" subtitle="vs Industry Average">
              <LineChart data={company.historicalData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" vertical={false} />
                <XAxis dataKey="year" stroke="#333" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis yAxisId="left" stroke="#3b82f6" fontSize={9} tickFormatter={v => `$${v / 1000}B`} tickLine={false} axisLine={false} />
                <YAxis yAxisId="right" orientation="right" stroke="#10b981" fontSize={9} tickFormatter={v => `$${v / 1000}B`} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ backgroundColor: '#0a0a0a', border: '1px solid #222', borderRadius: '12px', fontSize: '11px' }} />
                <Legend verticalAlign="top" height={30} wrapperStyle={{ fontSize: '9px', textTransform: 'uppercase', fontWeight: 'bold' }} />
                <Line yAxisId="left" type="monotone" dataKey="revenue" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 3, fill: '#3b82f6', strokeWidth: 0 }} name="Company Rev" />
                <Line yAxisId="right" type="monotone" dataKey="ebitda" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3, fill: '#10b981', strokeWidth: 0 }} name="Company EBITDA" />
                <Line yAxisId="left" type="monotone" dataKey="industryRevenueAvg" stroke="#3b82f6" strokeWidth={1} strokeDasharray="5 5" dot={false} name="Industry Rev" opacity={0.4} />
                <Line yAxisId="right" type="monotone" dataKey="industryEbitdaAvg" stroke="#10b981" strokeWidth={1} strokeDasharray="5 5" dot={false} name="Industry EBITDA" opacity={0.4} />
              </LineChart>
            </ChartPanel>

            <ChartPanel title="FCF Waterfall" subtitle="Projected $M">
              <AreaChart data={result.yearlyData}>
                <defs>
                  <linearGradient id="fcfGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" vertical={false} />
                <XAxis dataKey="year" stroke="#333" fontSize={10} tickFormatter={v => `YR${v}`} tickLine={false} axisLine={false} />
                <YAxis stroke="#333" fontSize={9} tickFormatter={v => `$${(v / 1000).toFixed(1)}B`} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ backgroundColor: '#0a0a0a', border: '1px solid #222', borderRadius: '12px', fontSize: '11px' }} />
                <Area type="monotone" dataKey="freeCashFlow" stroke="#3b82f6" strokeWidth={2.5} fillOpacity={1} fill="url(#fcfGrad)" name="Free Cash Flow" />
                <Area type="monotone" dataKey="ebitda" stroke="#10b981" strokeWidth={1.5} fill="transparent" strokeDasharray="8 4" name="EBITDA" />
              </AreaChart>
            </ChartPanel>
          </div>

          {/* Returns attribution + memo */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Returns attribution */}
            <div className="bg-[#0f0f0f] border border-white/5 p-6 rounded-[2rem] shadow-xl">
              <div className="flex items-center justify-between mb-6">
                <h4 className="text-sm font-black text-white flex items-center gap-2 uppercase tracking-widest"><TrendingUp size={14} /> Returns Bridge</h4>
                <span className="text-[9px] text-neutral-600 mono uppercase tracking-widest">Entry {formatCompact(result.returnsAttribution.initialEquity)} → Exit {formatCompact(result.exitEquity)}</span>
              </div>

              {/* MOIC bridge bar */}
              <div className="mb-6">
                <div className="flex h-5 rounded-full overflow-hidden gap-0.5 mb-2">
                  {returnsData.filter(d => d.value > 0).map(d => {
                    const total = returnsData.reduce((s, x) => s + Math.max(0, x.value), 0) + 1;
                    const pct = ((d.value / total) * 100).toFixed(0);
                    return <div key={d.name} style={{ width: `${pct}%`, backgroundColor: d.color }} className="rounded-sm opacity-80" title={d.name.replace('\n', ' ')} />;
                  })}
                  <div style={{ width: `${(1 / (returnsData.reduce((s, x) => s + Math.max(0, x.value), 0) + 1) * 100).toFixed(0)}%`, backgroundColor: '#374151' }} className="rounded-sm" />
                </div>
                <div className="flex justify-between text-[9px] text-neutral-600 mono">
                  <span>Entry 1.0x</span><span>Exit {result.moic.toFixed(2)}x</span>
                </div>
              </div>

              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={returnsData} layout="vertical" barSize={18}>
                    <XAxis type="number" stroke="#333" fontSize={9} tickFormatter={v => `+${v.toFixed(1)}x`} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="name" stroke="#333" fontSize={9} tickLine={false} axisLine={false} width={70} tick={{ fill: '#888' }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0a0a0a', border: '1px solid #222', borderRadius: '10px', fontSize: '11px' }}
                      formatter={(val: number) => [`${val >= 0 ? '+' : ''}${val.toFixed(2)}x MOIC`, 'Contribution']}
                    />
                    <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                      {returnsData.map((d, i) => <Cell key={i} fill={d.color} fillOpacity={0.85} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Exit capital structure */}
              <div className="mt-4 pt-5 border-t border-white/5 space-y-3">
                <CapEntry label="Exit Enterprise Value" value={formatCompact(result.exitEnterpriseValue)} />
                <CapEntry label="Residual Net Debt" value={formatCompact(result.exitEnterpriseValue - result.exitEquity)} color="text-red-400" />
                <div className="h-px bg-white/5" />
                <CapEntry label="Exit Equity" value={formatCompact(result.exitEquity)} color="text-emerald-400" isLarge />
              </div>
            </div>

            {/* AI Investment Memo (streaming) */}
            <div className="bg-blue-600/5 border border-blue-500/15 p-6 rounded-[2rem] shadow-xl overflow-hidden flex flex-col">
              <div className="flex items-center gap-2 text-blue-400 mb-4">
                <FileText size={16} />
                <h4 className="text-[10px] font-black uppercase tracking-[0.2em]">Investment Memo · Claude Haiku</h4>
                {isStreaming && <span className="ml-auto flex items-center gap-1 text-[9px] text-blue-500 font-bold animate-pulse"><Loader2 size={10} className="animate-spin" /> Streaming...</span>}
              </div>

              {analysis ? (
                <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                  {/* Key risks & opportunities */}
                  <div className="grid grid-cols-2 gap-3 mb-5">
                    <div className="bg-red-500/5 border border-red-500/15 rounded-2xl p-4">
                      <p className="text-[9px] font-black text-red-400 uppercase tracking-widest mb-2 flex items-center gap-1"><ShieldAlert size={10} /> Key Risks</p>
                      <ul className="space-y-1">
                        {analysis.keyRisks.slice(0, 3).map((r, i) => <li key={i} className="text-[10px] text-neutral-400 flex items-start gap-1"><span className="text-red-500 mt-0.5 shrink-0">•</span>{r}</li>)}
                      </ul>
                    </div>
                    <div className="bg-emerald-500/5 border border-emerald-500/15 rounded-2xl p-4">
                      <p className="text-[9px] font-black text-emerald-400 uppercase tracking-widest mb-2 flex items-center gap-1"><TrendingUp size={10} /> Opportunities</p>
                      <ul className="space-y-1">
                        {analysis.keyOpportunities.slice(0, 3).map((o, i) => <li key={i} className="text-[10px] text-neutral-400 flex items-start gap-1"><span className="text-emerald-500 mt-0.5 shrink-0">•</span>{o}</li>)}
                      </ul>
                    </div>
                  </div>

                  {/* Comparable transactions */}
                  {analysis.comparableTransactions.length > 0 && (
                    <div className="bg-purple-500/5 border border-purple-500/15 rounded-2xl p-4 mb-5">
                      <p className="text-[9px] font-black text-purple-400 uppercase tracking-widest mb-2">Comparable Transactions</p>
                      <ul className="space-y-1">
                        {analysis.comparableTransactions.map((c, i) => <li key={i} className="text-[10px] text-neutral-400 flex items-start gap-1"><span className="text-purple-500 mt-0.5 shrink-0">›</span>{c}</li>)}
                      </ul>
                    </div>
                  )}

                  <div className="text-neutral-400 text-xs leading-relaxed whitespace-pre-wrap font-light">{analysis.memo}</div>
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                  {streamingText ? (
                    <div className="text-neutral-600 text-[10px] leading-relaxed mono whitespace-pre-wrap">
                      {streamingText}<span className="cursor-blink text-blue-500">▋</span>
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center gap-3">
                      <Loader2 className="animate-spin text-blue-500" size={28} />
                      <p className="text-[10px] text-neutral-600 font-bold uppercase tracking-widest animate-pulse">Deliberating deal viability...</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Pro-forma table */}
          <div className="bg-[#0f0f0f] border border-white/5 rounded-[2rem] overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-white/5 bg-white/[0.02] flex justify-between items-center">
              <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-400 flex items-center gap-2"><BarChart3 size={12} /> Pro-Forma Summary</h4>
              <span className="text-[9px] text-neutral-700 mono font-bold">STRICTLY CONFIDENTIAL</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[10px] mono">
                <thead className="bg-black/40 text-neutral-600">
                  <tr>
                    <th className="px-5 py-3 text-left font-black tracking-widest">METRIC ($M)</th>
                    {result.yearlyData.map(y => <th key={y.year} className="px-5 py-3 text-right">YR {y.year}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  <DetailRow label="Revenue" values={result.yearlyData.map(y => y.revenue)} />
                  <DetailRow label="EBITDA" values={result.yearlyData.map(y => y.ebitda)} />
                  <DetailRow label="EBITDA Margin" values={result.yearlyData.map(y => y.ebitdaMargin)} isPercent />
                  <DetailRow label="Free Cash Flow" values={result.yearlyData.map(y => y.freeCashFlow)} isBold />
                  <DetailRow label="Debt Paydown" values={result.yearlyData.map(y => y.debtPaydown)} color="text-emerald-400" />
                  <DetailRow label="Ending Debt" values={result.yearlyData.map(y => y.endingDebt)} color="text-blue-400" />
                  <DetailRow label="Leverage (x)" values={result.yearlyData.map(y => y.leverage)} isMultiple />
                  <DetailRow label="Int. Coverage (x)" values={result.yearlyData.map(y => y.interestCoverage)} isMultiple />
                </tbody>
              </table>
            </div>
          </div>

          {/* Sensitivity matrix */}
          <div className="bg-[#0f0f0f] border border-white/5 p-6 rounded-[2rem] overflow-hidden shadow-xl">
            <div className="flex items-center justify-between mb-6">
              <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-400">IRR Sensitivity — Exit Multiple × Leverage</h4>
              <div className="hidden sm:flex items-center gap-3 text-[9px] font-black uppercase tracking-widest">
                <span className="text-red-400">{'<15%'}</span>
                <div className="w-20 h-1 rounded-full bg-gradient-to-r from-red-500/60 via-yellow-500/60 to-emerald-500/60" />
                <span className="text-emerald-400">{'>30%'}</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[10px] mono text-center border-collapse">
                <thead>
                  <tr>
                    <th className="p-2.5 text-neutral-600 font-black text-left">LEV \ EXIT</th>
                    {result.sensitivity.multiples.map(m => (
                      <th key={m} className="p-2.5 text-neutral-400 font-bold border-b border-white/5">{m.toFixed(1)}x</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.sensitivity.leverages.map((l, i) => (
                    <tr key={l}>
                      <td className="p-2.5 text-neutral-400 font-bold border-r border-white/5 text-left">{l.toFixed(1)}x</td>
                      {result.sensitivity.irrResults[i].map((val, idx) => (
                        <td key={idx} className={`p-2.5 border border-white/[0.04] transition-colors rounded ${sensitivityBg(val)}`}>
                          {val < 0 ? 'N/M' : formatPercent(val)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────────────

const ChartPanel: React.FC<{ title: string; subtitle: string; children: React.ReactNode }> = ({ title, subtitle, children }) => (
  <section className="bg-[#0f0f0f] border border-white/5 p-6 rounded-[2rem] shadow-xl">
    <div className="flex items-center justify-between mb-5">
      <h4 className="text-sm font-black text-white uppercase tracking-widest text-[11px]">{title}</h4>
      <span className="text-[9px] text-neutral-600 mono uppercase tracking-widest">{subtitle}</span>
    </div>
    <div className="h-[260px]">
      <ResponsiveContainer width="100%" height="100%">{children as React.ReactElement}</ResponsiveContainer>
    </div>
  </section>
);

const AssumptionInput: React.FC<{
  label: string; value: number; step: number; min: number; max: number; unit: string; onChange: (v: number) => void;
}> = ({ label, value, step, min, max, unit, onChange }) => (
  <div className="space-y-3">
    <div className="flex justify-between items-center">
      <label className="text-[10px] font-black text-neutral-500 uppercase tracking-[0.15em]">{label}</label>
      <span className="mono text-white text-xs bg-white/5 border border-white/10 px-2.5 py-1 rounded-full font-bold">
        {value % 1 === 0 ? value.toFixed(0) : value.toFixed(1)}{unit}
      </span>
    </div>
    <input type="range" step={step} min={min} max={max} value={value}
      onChange={e => onChange(parseFloat(e.target.value))}
      className="w-full h-[3px] bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-blue-500" />
  </div>
);

const RatioGauge: React.FC<{ label: string; value: string; status: 'Safe' | 'Watch' | 'High' }> = ({ label, value, status }) => (
  <div className="flex justify-between items-center p-3 bg-white/[0.03] border border-white/5 rounded-xl">
    <span className="text-[9px] text-neutral-500 font-black uppercase tracking-widest">{label}</span>
    <div className="flex items-center gap-2">
      <span className={`text-[8px] px-2 py-0.5 rounded-full font-black uppercase tracking-widest ${
        status === 'Safe' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
          : status === 'Watch' ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20'
          : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>{status}</span>
      <span className="mono text-white text-xs font-bold">{value}</span>
    </div>
  </div>
);

const SummaryCard: React.FC<{ label: string; value: string; irrValue?: number; neutral?: boolean }> = ({ label, value, irrValue, neutral }) => (
  <div className="bg-[#0f0f0f] border border-white/5 p-6 rounded-[2rem] hover:border-blue-500/20 transition-all shadow-xl relative overflow-hidden group">
    <div className="absolute top-0 left-0 w-0.5 h-full bg-blue-600 opacity-20 group-hover:opacity-80 transition-opacity" />
    <p className="text-[9px] uppercase font-black text-neutral-600 tracking-[0.2em] mb-2">{label}</p>
    <h3 className={`text-3xl font-black tracking-tighter ${irrValue !== undefined ? irrColor(irrValue) : neutral ? 'text-white' : 'text-emerald-400'}`}>
      {value}
    </h3>
  </div>
);

const CapEntry: React.FC<{ label: string; value: string; color?: string; isLarge?: boolean }> = ({ label, value, color, isLarge }) => (
  <div className="flex justify-between items-center">
    <span className="text-[10px] font-bold text-neutral-600 uppercase tracking-widest">{label}</span>
    <span className={`mono font-black ${color ?? 'text-white'} ${isLarge ? 'text-2xl tracking-tighter' : 'text-sm'}`}>{value}</span>
  </div>
);

const DetailRow: React.FC<{
  label: string; values: number[]; color?: string; isBold?: boolean; isPercent?: boolean; isMultiple?: boolean;
}> = ({ label, values, color, isBold, isPercent, isMultiple }) => (
  <tr className="hover:bg-white/[0.02] transition-colors group">
    <td className={`px-5 py-3 text-left font-bold uppercase tracking-widest text-[9px] ${isBold ? 'text-white' : 'text-neutral-600 group-hover:text-neutral-400'}`}>{label}</td>
    {values.map((v, i) => (
      <td key={i} className={`px-5 py-3 text-right font-bold text-[10px] ${color ?? (isBold ? 'text-white' : 'text-neutral-400')}`}>
        {isPercent ? `${(v * 100).toFixed(1)}%`
          : isMultiple ? `${v.toFixed(2)}x`
          : (v < 0 ? `-${formatCompact(Math.abs(v))}` : formatCompact(v))}
      </td>
    ))}
  </tr>
);

export default App;
