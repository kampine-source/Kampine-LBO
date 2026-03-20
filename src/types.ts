export interface HistoricalDataPoint {
  year: string;
  revenue: number;
  ebitda: number;
  industryRevenueAvg: number;
  industryEbitdaAvg: number;
}

export interface LBOScenario {
  entryMultiple: number;
  leverageMultiple: number;
  exitMultiple: number;
  exitYear: number;
  costOfDebt: number;
  transactionFeesPercent: number;
  revenueGrowthRate: number;       // decimal, e.g. 0.07
  ebitdaMarginImprovement: number; // bps per year, e.g. 50
}

export interface CompanyData {
  ticker: string;
  name: string;
  sector: string;
  description: string;
  revenue: number;           // LTM $M
  ebitda: number;            // LTM $M
  ebitdaMargin: number;      // decimal
  revenueGrowthRate: number; // historical CAGR decimal
  netDebt: number;           // $M
  fcfConversionRate: number; // FCF/EBITDA decimal
  capexPercent: number;      // CapEx/Revenue decimal
  taxRate: number;
  daPercent: number;         // D&A/Revenue decimal
  wcChangePercent: number;   // WC change/Revenue decimal
  moat: string;
  riskFactors: string[];
  historicalData: HistoricalDataPoint[];
  suggestedScenario: {
    base: LBOScenario;
    bull: LBOScenario;
    bear: LBOScenario;
  };
}

export interface YearlyData {
  year: number;
  revenue: number;
  ebitda: number;
  ebitdaMargin: number;
  da: number;
  ebit: number;
  interest: number;
  ebt: number;
  tax: number;
  netIncome: number;
  capex: number;
  wcChange: number;
  freeCashFlow: number;
  debtPaydown: number;
  endingDebt: number;
  leverage: number;
  interestCoverage: number;
  dscr: number;
}

export interface CreditRatios {
  avgInterestCoverage: number;
  minDSCR: number;
  finalLeverage: number;
  peakLeverage: number;
}

export interface SensitivityMatrix {
  multiples: number[];
  leverages: number[];
  irrResults: number[][];
}

export interface ReturnsAttribution {
  revenueGrowthContrib: number;
  marginExpansionContrib: number;
  multipleExpansionContrib: number;
  debtPaydownContrib: number;
  initialEquity: number;
  exitEquity: number;
}

export interface LBOResult {
  purchasePrice: number;
  transactionFees: number;
  totalSources: { debt: number; equity: number };
  totalUses: { purchasePrice: number; fees: number };
  irr: number;
  moic: number;
  exitEnterpriseValue: number;
  exitEquity: number;
  exitEbitda: number;
  initialDebt: number;
  totalDebtPaidDown: number;
  yearlyData: YearlyData[];
  creditRatios: CreditRatios;
  sensitivity: SensitivityMatrix;
  returnsAttribution: ReturnsAttribution;
}

export interface LBORecommendation {
  ticker: string;
  name: string;
  description: string;
  rationale: string;
  financialHighlights: {
    ebitdaMargin: string;
    fcfConversion: string;
    historicalGrowth: string;
  };
}

export interface InvestmentAnalysis {
  verdict: 'YES' | 'MAYBE' | 'NO';
  rationale: string;
  memo: string;
  keyRisks: string[];
  keyOpportunities: string[];
  comparableTransactions: string[];
}

export type ScenarioPreset = 'bear' | 'base' | 'bull';

export interface SavedAnalysis {
  id: string;
  ticker: string;
  name: string;
  irr: number;
  moic: number;
  verdict: string;
  timestamp: number;
}
