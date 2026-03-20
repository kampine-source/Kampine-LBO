import { CompanyData, LBOScenario, LBOResult, YearlyData } from '../types';

export function calculateLBO(company: CompanyData, scenario: LBOScenario): LBOResult {
  const {
    entryMultiple, leverageMultiple, exitMultiple, exitYear,
    costOfDebt, transactionFeesPercent, revenueGrowthRate, ebitdaMarginImprovement
  } = scenario;

  // ── Entry structure ────────────────────────────────────────────────────────
  const entryEbitda = company.ebitda;
  const purchasePrice = entryEbitda * entryMultiple;
  const transactionFees = purchasePrice * transactionFeesPercent;
  const initialDebt = entryEbitda * leverageMultiple;
  const initialEquity = purchasePrice + transactionFees - initialDebt;

  // ── Year-by-year projection ────────────────────────────────────────────────
  const yearlyData: YearlyData[] = [];
  let revenue = company.revenue;
  let ebitdaMargin = company.ebitdaMargin;
  let debt = initialDebt;

  for (let year = 1; year <= exitYear; year++) {
    revenue = revenue * (1 + revenueGrowthRate);
    ebitdaMargin = ebitdaMargin + (ebitdaMarginImprovement / 10000); // bps → decimal

    const ebitda = revenue * ebitdaMargin;
    const da = revenue * company.daPercent;
    const ebit = ebitda - da;
    const interest = debt * costOfDebt;
    const ebt = ebit - interest;
    const tax = Math.max(0, ebt * company.taxRate);
    const netIncome = ebt - tax;
    const capex = revenue * company.capexPercent;
    const wcChange = revenue * company.wcChangePercent;
    const freeCashFlow = netIncome + da - capex - wcChange;
    const debtPaydown = Math.max(0, freeCashFlow);
    const endingDebt = Math.max(0, debt - debtPaydown);
    const leverage = ebitda > 0 ? endingDebt / ebitda : 0;
    const interestCoverage = interest > 0 ? ebitda / interest : 99;

    // DSCR = (EBITDA - Tax - CapEx) / Debt Service
    const debtService = interest + Math.max(0, initialDebt / exitYear);
    const dscr = debtService > 0 ? Math.max(0, ebitda - tax - capex) / debtService : 99;

    yearlyData.push({
      year, revenue, ebitda, ebitdaMargin,
      da, ebit, interest, ebt, tax, netIncome,
      capex, wcChange, freeCashFlow, debtPaydown,
      endingDebt, leverage, interestCoverage, dscr
    });

    debt = endingDebt;
  }

  // ── Exit ───────────────────────────────────────────────────────────────────
  const exitData = yearlyData[exitYear - 1];
  const exitEbitda = exitData.ebitda;
  const exitEV = exitEbitda * exitMultiple;
  const exitNetDebt = exitData.endingDebt;
  const exitEquity = exitEV - exitNetDebt;

  // ── Returns ────────────────────────────────────────────────────────────────
  const moic = initialEquity > 0 ? exitEquity / initialEquity : 0;
  const irr = moic > 0 ? Math.pow(moic, 1 / exitYear) - 1 : -1;

  // ── Credit ratios ──────────────────────────────────────────────────────────
  const avgInterestCoverage = yearlyData.reduce((s, y) => s + y.interestCoverage, 0) / yearlyData.length;
  const minDSCR = Math.min(...yearlyData.map(y => y.dscr));
  const finalLeverage = exitData.leverage;
  const peakLeverage = Math.max(...yearlyData.map(y => y.leverage));

  // ── Sensitivity matrix ────────────────────────────────────────────────────
  const baseMult = exitMultiple;
  const baseLev = leverageMultiple;
  const exitMultiples = [baseMult - 2, baseMult - 1, baseMult, baseMult + 1, baseMult + 2].filter(m => m > 0);
  const leverageMultiples = [baseLev - 1, baseLev - 0.5, baseLev, baseLev + 0.5, baseLev + 1].filter(l => l > 0);

  const irrResults: number[][] = leverageMultiples.map(lev => {
    const levDebt = entryEbitda * lev;
    const levEquity = purchasePrice + transactionFees - levDebt;
    if (levEquity <= 0) return exitMultiples.map(() => -1);
    // Scale exit debt proportionally
    const debtScale = lev / leverageMultiple;
    const scaledExitDebt = Math.max(0, exitNetDebt * debtScale);
    return exitMultiples.map(exitMult => {
      const exitEV_s = exitEbitda * exitMult;
      const exitEq_s = exitEV_s - scaledExitDebt;
      const moic_s = exitEq_s / levEquity;
      return moic_s > 0 ? Math.pow(moic_s, 1 / exitYear) - 1 : -1;
    });
  });

  // ── Returns attribution ────────────────────────────────────────────────────
  // Each driver's contribution expressed as a multiple of initial equity
  const revenueGrowthContrib =
    (exitData.revenue - company.revenue) * company.ebitdaMargin * entryMultiple / initialEquity;
  const marginExpansionContrib =
    (exitData.ebitdaMargin - company.ebitdaMargin) * exitData.revenue * entryMultiple / initialEquity;
  const multipleExpansionContrib =
    (exitMultiple - entryMultiple) * exitEbitda / initialEquity;
  const debtPaydownContrib =
    (initialDebt - exitNetDebt) / initialEquity;

  return {
    purchasePrice,
    transactionFees,
    totalSources: { debt: initialDebt, equity: initialEquity },
    totalUses: { purchasePrice, fees: transactionFees },
    irr,
    moic,
    exitEnterpriseValue: exitEV,
    exitEquity,
    exitEbitda,
    initialDebt,
    totalDebtPaidDown: initialDebt - exitNetDebt,
    yearlyData,
    creditRatios: { avgInterestCoverage, minDSCR, finalLeverage, peakLeverage },
    sensitivity: { multiples: exitMultiples, leverages: leverageMultiples, irrResults },
    returnsAttribution: {
      revenueGrowthContrib,
      marginExpansionContrib,
      multipleExpansionContrib,
      debtPaydownContrib,
      initialEquity,
      exitEquity,
    }
  };
}

export function formatCompact(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}B`;
  if (abs >= 1) return `${sign}$${abs.toFixed(0)}M`;
  return `${sign}$${abs.toFixed(1)}M`;
}

export function formatPercent(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}
