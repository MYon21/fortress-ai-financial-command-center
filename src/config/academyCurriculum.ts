export type AcademyDiagramType = "flow" | "bars" | "layers" | "curve";

export interface AcademySimulation {
  label: string;
  inputLabel: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  compute: (value: number) => string;
}

export interface AcademyModuleRich {
  id: string;
  number: number;
  title: string;
  level: "Beginner" | "Intermediate" | "Advanced";
  duration: string;
  explanation: string;
  eli15: string;
  diagramType: AcademyDiagramType;
  diagramLabels: [string, string, string];
  exercise: string;
  cheatSheet: string[];
  simulation: AcademySimulation;
  quizQuestion: string;
  quizOptions: [string, string, string];
  correctIndex: 0 | 1 | 2;
}

export const ACADEMY_16_MODULES: AcademyModuleRich[] = [
  {
    id: "mod-01-cash-flow",
    number: 1,
    title: "Household Cash Flow Foundations",
    level: "Beginner",
    duration: "8 min",
    explanation:
      "Monthly cash flow is net take-home income minus all household expenses, minimum debt payments, and planned savings transfers. Positive cash flow funds resilience; negative cash flow signals reliance on savings or credit.",
    eli15:
      "Think of cash flow like a bathtub: paychecks are the faucet, bills are the drain, and your bank balance is the water level.",
    diagramType: "flow",
    diagramLabels: ["Net Income", "Fixed Bills", "Surplus"],
    exercise:
      "List your last 30 days of deposits and recurring bills. Verify the gap matches your checking balance change.",
    cheatSheet: [
      "Always track net take-home pay, not gross salary.",
      "Exclude internal account transfers to prevent double counting.",
      "Review surplus every payday before spending discretionary funds.",
    ],
    simulation: {
      label: "Monthly Surplus Estimator",
      inputLabel: "Discretionary Spend ($)",
      min: 0,
      max: 2500,
      step: 50,
      defaultValue: 750,
      compute: (spend) => {
        const net = 5400 - 3400 - spend;
        return `Estimated surplus on $5,400 income & $3,400 essentials: ${net >= 0 ? "+" : ""}$${net.toLocaleString()}/mo`;
      },
    },
    quizQuestion: "Which transfer should be excluded when calculating household spending?",
    quizOptions: [
      "Checking-to-savings internal transfer",
      "Monthly electric utility payment",
      "Minimum credit card payment",
    ],
    correctIndex: 0,
  },
  {
    id: "mod-02-50-30-20",
    number: 2,
    title: "Customizable 50/30/20 Allocation",
    level: "Beginner",
    duration: "10 min",
    explanation:
      "The 50/30/20 framework splits net take-home pay into 50% Needs (housing, groceries, utilities, minimum debt payments), 30% Wants (lifestyle), and 20% Savings & Extra Debt Repayment. High-cost-of-living or debt-recovery households can customize weights (e.g., 60/10/30 or 70/10/20).",
    eli15:
      "Every dollar gets one of three jobs before the month starts: keep the lights on, enjoy life, or build tomorrow.",
    diagramType: "bars",
    diagramLabels: ["50% Needs", "30% Wants", "20% Save/Debt"],
    exercise:
      "Open the Budget Allocation Engine and test Standard 50/30/20 against High Cost of Living 70/10/20.",
    cheatSheet: [
      "Minimum debt payments belong in Needs; extra principal goes to Savings/Debt.",
      "Percentages must reconcile to exactly 100%.",
      "Adjust ratios during hardship instead of abandoning your budget.",
    ],
    simulation: {
      label: "Needs Share Impact ($6,000/mo)",
      inputLabel: "Needs Allocation (%)",
      min: 30,
      max: 85,
      step: 5,
      defaultValue: 50,
      compute: (pct) => {
        const needs = Math.round(6000 * (pct / 100));
        const rest = 6000 - needs;
        return `Needs bucket: $${needs.toLocaleString()} · Remaining for Wants + Savings/Debt: $${rest.toLocaleString()}`;
      },
    },
    quizQuestion: "Where does an EXTRA credit card principal payment belong in 50/30/20?",
    quizOptions: ["Needs bucket", "Wants bucket", "Savings & Extra Debt bucket"],
    correctIndex: 2,
  },
  {
    id: "mod-03-emergency-fund",
    number: 3,
    title: "Emergency Reserves & Liquidity Tiers",
    level: "Beginner",
    duration: "9 min",
    explanation:
      "An emergency fund protects households from turning surprise repairs or job disruptions into high-APR debt. Start with a $1,000–$2,000 starter buffer, then build toward 3–6 months of core essential expenses held in liquid, FDIC-insured accounts.",
    eli15:
      "It is a financial airbag: boring to hold in the car, priceless the moment you actually hit a pothole.",
    diagramType: "layers",
    diagramLabels: ["Starter Buffer", "3-Month Core", "6-Month Fortress"],
    exercise:
      "Multiply one month of bare-bones essential bills by 3 and compare it to your current liquid savings.",
    cheatSheet: [
      "Calculate targets off essentials only, not total lifestyle spend.",
      "Keep emergency cash separate from daily checking.",
      "Replenish after any withdrawal before restarting extra investments.",
    ],
    simulation: {
      label: "Months of Runway ($3,200/mo essentials)",
      inputLabel: "Liquid Reserve ($)",
      min: 0,
      max: 30000,
      step: 500,
      defaultValue: 9600,
      compute: (cash) => `Estimated essential runway: ${(cash / 3200).toFixed(1)} months`,
    },
    quizQuestion: "Where is an emergency fund best stored?",
    quizOptions: [
      "High-yield liquid savings account",
      "Volatile single-company stock",
      "Uninsured cash under a mattress",
    ],
    correctIndex: 0,
  },
  {
    id: "mod-04-debt-avalanche",
    number: 4,
    title: "Debt Avalanche vs. Snowball",
    level: "Beginner",
    duration: "11 min",
    explanation:
      "Both strategies pay minimums on all debts and direct every extra dollar to one target balance. Avalanche targets the highest APR first to minimize total interest paid; Snowball targets the smallest balance first to free cash flow and momentum faster.",
    eli15:
      "Avalanche is the cheapest math path; Snowball is the fastest way to knock pins down and keep going.",
    diagramType: "bars",
    diagramLabels: ["24% APR Card", "14% Personal", "6% Auto"],
    exercise:
      "Compare Avalanche and Snowball in the Debt workspace to inspect the interest difference.",
    cheatSheet: [
      "Never miss a minimum payment on any account.",
      "Roll each eliminated minimum payment into the next target.",
      "Pick the method you will stick with consistently for 12+ months.",
    ],
    simulation: {
      label: "Extra Monthly Debt Accelerator",
      inputLabel: "Extra Payment ($/mo)",
      min: 0,
      max: 1200,
      step: 50,
      defaultValue: 250,
      compute: (extra) =>
        `Annual extra principal applied on top of minimums: $${(extra * 12).toLocaleString()} (approx. $${Math.round(extra * 12 * 0.22).toLocaleString()} saved at 22% APR)`,
    },
    quizQuestion: "Which payoff method strictly minimizes total interest paid?",
    quizOptions: ["Debt Avalanche (highest APR first)", "Debt Snowball", "Equal split across balances"],
    correctIndex: 0,
  },
  {
    id: "mod-05-sinking-funds",
    number: 5,
    title: "Sinking Funds for Irregular Expenses",
    level: "Beginner",
    duration: "7 min",
    explanation:
      "Irregular expenses like car insurance renewals, property taxes, holidays, and medical deductibles are predictable even if they do not occur monthly. Dividing annual totals by 12 turns shocks into calm monthly line items.",
    eli15:
      "Instead of getting hit by a $1,200 wave once a year, set aside $100 a month and walk right over it.",
    diagramType: "flow",
    diagramLabels: ["Annual Bill", "Divide by 12", "Paid Calmly"],
    exercise:
      "Identify 3 annual bills and create dedicated savings targets for each.",
    cheatSheet: [
      "Sinking funds are planned spending, separate from emergencies.",
      "Automate small transfers on each payday.",
      "Audit annual totals every 6 months for inflation drift.",
    ],
    simulation: {
      label: "Monthly Sinking Fund Calculator",
      inputLabel: "Annual Irregular Costs ($)",
      min: 600,
      max: 12000,
      step: 200,
      defaultValue: 3600,
      compute: (annual) => `Set aside $${Math.round(annual / 12).toLocaleString()}/mo ($${Math.round(annual / 26).toLocaleString()} per biweekly paycheck)`,
    },
    quizQuestion: "How do sinking funds differ from an emergency fund?",
    quizOptions: [
      "Sinking funds cover expected irregular costs",
      "Sinking funds are only for retirement",
      "There is no difference",
    ],
    correctIndex: 0,
  },
  {
    id: "mod-06-paycheck-timing",
    number: 6,
    title: "Paycheck Timing & Bill Alignment",
    level: "Intermediate",
    duration: "9 min",
    explanation:
      "Biweekly paychecks produce 26 paydays per year (two 'extra' paycheck months) while bills follow monthly cycles. Normalizing paychecks to monthly averages avoids over-budgeting in normal months and creates two bonus months for debt or reserves.",
    eli15:
      "Budget as if you only get two paychecks a month, then let those two extra paydays turbocharge your goals.",
    diagramType: "flow",
    diagramLabels: ["Biweekly x26", "Divide by 12", "True Monthly"],
    exercise:
      "Map bill due dates against paydays in the Bills Calendar to eliminate mid-month cash crunches.",
    cheatSheet: [
      "Weekly income × 52 ÷ 12 = monthly equivalent.",
      "Biweekly income × 26 ÷ 12 = monthly equivalent.",
      "Request due-date shifts from lenders if clustering hurts liquidity.",
    ],
    simulation: {
      label: "Biweekly Paycheck Normalizer",
      inputLabel: "Net Biweekly Check ($)",
      min: 800,
      max: 6000,
      step: 100,
      defaultValue: 2200,
      compute: (check) =>
        `Normalized monthly avg: $${Math.round((check * 26) / 12).toLocaleString()} · 2-check baseline: $${(check * 2).toLocaleString()}`,
    },
    quizQuestion: "How many paychecks occur per year on a biweekly schedule?",
    quizOptions: ["24", "26", "28"],
    correctIndex: 1,
  },
  {
    id: "mod-07-credit-utilization",
    number: 7,
    title: "Credit Utilization & Scoring Factors",
    level: "Intermediate",
    duration: "10 min",
    explanation:
      "Payment history and revolving credit utilization drive the largest share of standard consumer credit scores. Keeping both overall and per-card utilization below 30%—and ideally under 10%—protects borrowing power.",
    eli15:
      "Using $200 of a $1,000 limit tells lenders you are calm; maxing out $950 tells them you are stretched.",
    diagramType: "bars",
    diagramLabels: ["Under 10%", "Under 30%", "Over 50%"],
    exercise:
      "Calculate balance ÷ credit limit across every revolving card in the Credit Intelligence Center.",
    cheatSheet: [
      "Statement closing balances are usually reported, not due-date balances.",
      "Both aggregate and individual card ratios matter.",
      "Paying before the statement closes lowers reported utilization.",
    ],
    simulation: {
      label: "Utilization Ratio Checker ($10,000 limit)",
      inputLabel: "Reported Statement Balance ($)",
      min: 0,
      max: 9500,
      step: 250,
      defaultValue: 1500,
      compute: (bal) => {
        const pct = (bal / 10000) * 100;
        const band = pct < 10 ? "Optimal" : pct < 30 ? "Healthy" : "Elevated risk";
        return `Utilization: ${pct.toFixed(1)}% (${band})`;
      },
    },
    quizQuestion: "Which utilization threshold is generally considered optimal?",
    quizOptions: ["Under 10%", "Between 50% and 60%", "90% before paying in full"],
    correctIndex: 0,
  },
  {
    id: "mod-08-fcra-metro2",
    number: 8,
    title: "FCRA Rights & Metro 2 Consistency",
    level: "Intermediate",
    duration: "12 min",
    explanation:
      "Under the Fair Credit Reporting Act (FCRA § 611, 15 U.S.C. § 1681i), consumers may dispute inaccurate or unverifiable items on credit reports. Bureaus generally have 30 days (up to 45 if extended or from a free annual report) to investigate. Metro 2 compliance checks focus on logical consistency across account status, balances, and dates.",
    eli15:
      "Your credit report is like a report card: you have the legal right to question any grade that doesn't match the real record.",
    diagramType: "layers",
    diagramLabels: ["Source Records", "Metro 2 Fields", "FCRA §611 Audit"],
    exercise:
      "Import or load sample tradelines in the Credit Intelligence Center and review Mode A vs. Mode B findings.",
    cheatSheet: [
      "Only dispute genuinely inaccurate, outdated, or unverifiable facts.",
      "Never fabricate identity theft claims or use synthetic identifiers.",
      "Track receipt dates carefully to monitor statutory 30/45-day deadlines.",
    ],
    simulation: {
      label: "FCRA Dispute Window Estimator",
      inputLabel: "Days Elapsed Since Receipt",
      min: 0,
      max: 50,
      step: 1,
      defaultValue: 18,
      compute: (days) =>
        days <= 30
          ? `${30 - days} days remaining in standard 30-day investigation window`
          : days <= 45
          ? `Past 30 days · ${45 - days} days left if 15-day extension / annual report applies`
          : "Past 45-day statutory deadline — review bureau response status",
    },
    quizQuestion: "What is the standard FCRA § 611 bureau reinvestigation window?",
    quizOptions: ["10 calendar days", "30 days (up to 45 if extended/annual)", "180 calendar days"],
    correctIndex: 1,
  },
  {
    id: "mod-09-subscriptions",
    number: 9,
    title: "Recurring Leakage & Fee Audits",
    level: "Beginner",
    duration: "7 min",
    explanation:
      "Small forgotten subscriptions, overdraft fees, and convenience charges silently compound over a year. A quarterly statement audit flags low-value recurring outflows for cancellation or downgrade.",
    eli15:
      "A few tiny leaks in a bucket empty more water than one splash you notice.",
    diagramType: "flow",
    diagramLabels: ["Statements", "Audit Subscriptions", "Reclaim Cash"],
    exercise:
      "Sort transactions by recurring merchants and tag any unused subscription for cancellation.",
    cheatSheet: [
      "Multiply monthly subscriptions by 12 to see true annual cost.",
      "Watch annual renewals that charge in lump sums.",
      "Route reclaimed cash directly to savings or highest-APR debt.",
    ],
    simulation: {
      label: "Annualized Savings From Cancellations",
      inputLabel: "Monthly Cut ($/mo)",
      min: 0,
      max: 500,
      step: 10,
      defaultValue: 85,
      compute: (cut) => `Reclaimed: $${(cut * 12).toLocaleString()}/year · $${(cut * 60).toLocaleString()} over 5 years (before interest)`,
    },
    quizQuestion: "How much does a $25/month unused subscription cost over 4 years?",
    quizOptions: ["$300", "$600", "$1,200"],
    correctIndex: 2,
  },
  {
    id: "mod-10-digital-twin",
    number: 10,
    title: "Scenario Planning & Stress Testing",
    level: "Intermediate",
    duration: "10 min",
    explanation:
      "A household Digital Twin tests 'what if' shocks—such as a 15% income drop, higher rent, or an unexpected medical bill—before they happen. Comparing baseline, conservative, and stress scenarios surfaces weak points early.",
    eli15:
      "It is a flight simulator for your money so you practice turbulence before takeoff.",
    diagramType: "curve",
    diagramLabels: ["Stress", "Baseline", "Growth"],
    exercise:
      "Open Digital Twin and run a 20% temporary income drop scenario for 6 months.",
    cheatSheet: [
      "Always pair optimistic plans with a downside stress case.",
      "Check how many months reserves last during disruption.",
      "Pre-decide which discretionary expenses pause first.",
    ],
    simulation: {
      label: "Income Shock Stress Test ($5,500 base)",
      inputLabel: "Temporary Income Drop (%)",
      min: 0,
      max: 50,
      step: 5,
      defaultValue: 20,
      compute: (drop) => {
        const reduced = Math.round(5500 * (1 - drop / 100));
        return `Adjusted income: $${reduced.toLocaleString()}/mo · Delta: -$${(5500 - reduced).toLocaleString()}/mo`;
      },
    },
    quizQuestion: "What is the primary purpose of financial stress testing?",
    quizOptions: [
      "Guarantee stock market returns",
      "Reveal liquidity vulnerabilities before a crisis occurs",
      "Replace tax preparation software",
    ],
    correctIndex: 1,
  },
  {
    id: "mod-11-inflation-purchasing",
    number: 11,
    title: "Inflation & Real Purchasing Power",
    level: "Intermediate",
    duration: "8 min",
    explanation:
      "Nominal balances grow with interest, but real purchasing power reflects returns after inflation. Evaluating long-term savings and retirement goals in inflation-adjusted dollars keeps targets honest.",
    eli15:
      "If a burger doubles in price, having twice as much cash doesn't mean you got richer.",
    diagramType: "bars",
    diagramLabels: ["Today", "10 Years @3%", "20 Years @3%"],
    exercise:
      "Check the Retirement workspace toggle between nominal and inflation-adjusted projections.",
    cheatSheet: [
      "Rough rule: at 3% inflation, prices double roughly every 24 years.",
      "Real return ≈ nominal return minus inflation rate.",
      "Long horizons need growth assets above cash inflation drag.",
    ],
    simulation: {
      label: "Real Value of $1,000 in 15 Years",
      inputLabel: "Annual Inflation (%)",
      min: 1,
      max: 8,
      step: 0.5,
      defaultValue: 3,
      compute: (inf) => `Purchasing power left: $${Math.round(1000 / Math.pow(1 + inf / 100, 15)).toLocaleString()}`,
    },
    quizQuestion: "If cash earns 1% while inflation is 3%, real purchasing power:",
    quizOptions: ["Grows by 2% per year", "Stays unchanged", "Shrinks by ~2% per year"],
    correctIndex: 2,
  },
  {
    id: "mod-12-compounding",
    number: 12,
    title: "Compound Growth & Time Horizon",
    level: "Beginner",
    duration: "9 min",
    explanation:
      "Compounding earns returns on both original contributions and previously reinvested gains. Starting earlier often outweighs contributing larger amounts later because time exponentially widens the curve.",
    eli15:
      "Think of a snowball rolling downhill: the longer the hill, the bigger the final boulder.",
    diagramType: "curve",
    diagramLabels: ["Year 1", "Year 15", "Year 30"],
    exercise:
      "Model monthly contributions in Wealth Builder across 10-, 20-, and 30-year horizons.",
    cheatSheet: [
      "Rule of 72: 72 ÷ annual return % ≈ years to double.",
      "Fees quietly compound against you just like returns compound for you.",
      "Consistency beats trying to time perfect entry days.",
    ],
    simulation: {
      label: "30-Year Monthly Compounding (7% avg)",
      inputLabel: "Monthly Contribution ($)",
      min: 50,
      max: 2000,
      step: 50,
      defaultValue: 400,
      compute: (pmt) => {
        const r = 0.07 / 12;
        const n = 360;
        const fv = Math.round(pmt * ((Math.pow(1 + r, n) - 1) / r));
        return `Projected value: $${fv.toLocaleString()} (contributed: $${(pmt * n).toLocaleString()})`;
      },
    },
    quizQuestion: "Roughly how long does money take to double at 6% annual growth?",
    quizOptions: ["6 years", "12 years", "24 years"],
    correctIndex: 1,
  },
  {
    id: "mod-13-tax-advantaged",
    number: 13,
    title: "Tax-Advantaged Retirement Buckets",
    level: "Advanced",
    duration: "12 min",
    explanation:
      "Payroll 401(k)/403(b) contributions, HSAs, and IRAs shelter compounding from annual tax drag. Exclude payroll retirement deferrals from checking-account spending totals so savings are never double-counted.",
    eli15:
      "Think of tax-advantaged accounts as greenhouses that let your money grow without annual frost.",
    diagramType: "layers",
    diagramLabels: ["Employer Match", "HSA / Roth / IRA", "Taxable Brokerage"],
    exercise:
      "Verify any payroll retirement deferral is recorded separately in the Paycheck Allocation normalizer.",
    cheatSheet: [
      "Always evaluate capturing your full employer match first.",
      "Diversifying Traditional (pre-tax) and Roth (post-tax) adds flexibility.",
      "Confirm annual IRS contribution limits each tax year.",
    ],
    simulation: {
      label: "Annual 401(k) Match Value",
      inputLabel: "Annual Salary ($)",
      min: 30000,
      max: 200000,
      step: 5000,
      defaultValue: 75000,
      compute: (sal) => `A 4% employer match adds $${Math.round(sal * 0.04).toLocaleString()}/year directly to retirement`,
    },
    quizQuestion: "Why should payroll 401(k) deferrals be excluded from take-home budget spending?",
    quizOptions: [
      "To avoid double-counting them as cash checking expenses",
      "Because they are never part of net worth",
      "Because they are taxed twice immediately",
    ],
    correctIndex: 0,
  },
  {
    id: "mod-14-net-worth",
    number: 14,
    title: "Net Worth Balance Sheet Tracking",
    level: "Intermediate",
    duration: "8 min",
    explanation:
      "Net worth equals total owned assets minus total owed liabilities. Tracking it monthly focuses household decisions on equity growth and debt reduction rather than short-term cash balances alone.",
    eli15:
      "Net worth is the scoreboard of everything you truly own once you pay off everyone you owe.",
    diagramType: "bars",
    diagramLabels: ["Total Assets", "Liabilities", "Net Worth"],
    exercise:
      "Update asset valuations and liability balances inside the Net Worth workspace once a month.",
    cheatSheet: [
      "Pay down liabilities or build assets—both lift net worth.",
      "Use conservative market estimates for homes and vehicles.",
      "Focus on the 12-month trend rather than weekly market noise.",
    ],
    simulation: {
      label: "Net Worth Delta Simulator ($180k base assets)",
      inputLabel: "Total Debt Reduction ($)",
      min: 0,
      max: 50000,
      step: 1000,
      defaultValue: 12000,
      compute: (paid) => `Net worth improvement from payoff alone: +$${paid.toLocaleString()}`,
    },
    quizQuestion: "How is net worth defined?",
    quizOptions: [
      "Annual salary minus taxes",
      "Total assets minus total liabilities",
      "Checking balance plus credit limit",
    ],
    correctIndex: 1,
  },
  {
    id: "mod-15-risk-recovery",
    number: 15,
    title: "Financial Early Warning & Recovery",
    level: "Advanced",
    duration: "10 min",
    explanation:
      "When essential obligations exceed take-home income, households enter stabilization mode: protect housing, utilities, food, and transportation first, pause discretionary spending, communicate early with lenders, and build a realistic recovery schedule.",
    eli15:
      "During a storm, lower the sails and protect the hull first—speed can wait until the sky clears.",
    diagramType: "layers",
    diagramLabels: ["Shelter & Food", "Minimum Debt", "Pause Extras"],
    exercise:
      "Inspect the Early Warning workspace to review current risk scores and recovery priorities.",
    cheatSheet: [
      "Never ignore negative cash flow—activate stabilization early.",
      "Prioritize survival essentials before unsecured debt extras.",
      "Document hardship agreements and confirmation numbers.",
    ],
    simulation: {
      label: "Hardship Expense Trim ($4,800 income)",
      inputLabel: "Monthly Discretionary Cut ($)",
      min: 0,
      max: 1500,
      step: 50,
      defaultValue: 450,
      compute: (trim) => `Cash-flow gap narrowed by $${trim.toLocaleString()}/mo ($${(trim * 6).toLocaleString()} over 6 months)`,
    },
    quizQuestion: "When essential bills exceed income, what takes top priority?",
    quizOptions: [
      "High-risk speculative investments",
      "Housing, food, utilities, and core transportation",
      "Luxury subscription bundles",
    ],
    correctIndex: 1,
  },
  {
    id: "mod-16-automation-governance",
    number: 16,
    title: "Human-in-the-Loop Financial Governance",
    level: "Advanced",
    duration: "9 min",
    explanation:
      "Automation excels at categorization, alerts, reconciliation checks, and drafting proposals—but consequential actions (budget activations, external exports, credit dispute submissions, and payments) always require explicit human approval.",
    eli15:
      "Your AI team prepares the flight plan and spots the weather, but you are always the captain holding the controls.",
    diagramType: "flow",
    diagramLabels: ["AI Draft", "Human Review", "Approved Action"],
    exercise:
      "Review pending proposals in Approvals & Controls and confirm privacy masking toggles.",
    cheatSheet: [
      "Never grant autonomous bank transfer or auto-dispute authority.",
      "Verify source statements before acting on generated insights.",
      "Use Privacy Mode whenever sharing screens or speaking aloud.",
    ],
    simulation: {
      label: "Approval Threshold Policy",
      inputLabel: "Require Sign-Off Above ($)",
      min: 0,
      max: 2000,
      step: 50,
      defaultValue: 100,
      compute: (limit) =>
        limit === 0
          ? "Strict mode: every financial change requires explicit approval."
          : `All proposals over $${limit.toLocaleString()} require explicit owner approval before activation.`,
    },
    quizQuestion: "Which action should NEVER be auto-submitted without human approval?",
    quizOptions: [
      "Calculating a monthly budget variance",
      "Filing a formal credit bureau dispute letter",
      "Displaying an overdue bill reminder",
    ],
    correctIndex: 1,
  },
];
