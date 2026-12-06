// Token Radar — farm plans (make.fun token-radar-01).
//
// Every board row carries a six-step farm plan, generated from the
// protocol's own record: its category (what to do), its TVL (how much
// capital), its age (how long to hold), its first chain (where to act
// and what gas to assume). The economics are specified in
// research/farming-model.md. Gas ranges, the opportunity-cost benchmark
// and the allocation ranges are ASSUMPTIONS, labelled as such in every
// step and in the dashboard; the snapshot carries no gas, points or
// reward data, so none is invented.
//
// Pure functions only: no randomness, no clock, no network.

export interface FarmSubject {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface FarmPlan {
  chain: string;
  gasFamily: string;
  gasText: string;
  gasLow: number;
  gasHigh: number;
  capital: number;
  holdDays: number;
  weeklyActions: number;
  txLow: number;
  txHigh: number;
  gasCostLow: number;
  gasCostHigh: number;
  oppCost4: number;
  oppCost8: number;
  activeMinutes: number;
  action: string;
  riskLine: string;
  steps: FarmStep[];
}

// ---------------------------------------------------------------------------
// Chain -> gas family (ASSUMPTION, farming-model.md section 3.1)
// ---------------------------------------------------------------------------

const L2_CHAINS = new Set([
  'Arbitrum',
  'Arbitrum Nova',
  'Astar zkEVM',
  'Base',
  'Blast',
  'Boba',
  'Boba_Avax',
  'Boba_Bnb',
  'Cronos zkEVM',
  'Degen',
  'Fraxtal',
  'Immutable zkEVM',
  'Ink',
  'Katana',
  'Kroma',
  'Linea',
  'Lisk',
  'Manta',
  'Mantle',
  'MetalL2',
  'Mode',
  'Morph',
  'Op_Bnb',
  'Optimism',
  'Polygon zkEVM',
  'Scroll',
  'Soneium',
  'Sophon',
  'Starknet',
  'Swellchain',
  'Taiko',
  'Unichain',
  'World Chain',
  'X Layer',
  'Zircuit',
  'Zkfair',
  'zkLink',
  'zkSync Era',
  'Zora',
]);

export interface GasFamily {
  family: string;
  low: number;
  high: number;
  text: string;
}

export function gasFamily(chain: string): GasFamily {
  if (chain === 'Ethereum') return { family: 'Ethereum mainnet', low: 3, high: 20, text: '$3–$20' };
  if (L2_CHAINS.has(chain)) return { family: 'EVM L2', low: 0.1, high: 1, text: '$0.10–$1.00' };
  if (chain === 'Binance') return { family: 'Binance (BNB Chain)', low: 0.05, high: 0.5, text: '$0.05–$0.50' };
  if (chain === 'Solana') return { family: 'Solana', low: 0.01, high: 0.1, text: '$0.01–$0.10' };
  return { family: 'other chain', low: 0.1, high: 2, text: '$0.10–$2.00' };
}

/** The plan acts on the protocol's first listed chain (farming section 3.2). */
export function chainOf(p: FarmSubject): string {
  return p.chains.length > 0 ? p.chains[0] : 'Ethereum';
}

// ---------------------------------------------------------------------------
// Capital and hold (farming-model.md sections 1.2 and 2.2, PROPOSED)
// ---------------------------------------------------------------------------

export function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 5_000_000_000) return 250;
  if (tvlUsd >= 1_000_000_000) return 150;
  if (tvlUsd >= 200_000_000) return 100;
  if (tvlUsd >= 50_000_000) return 75;
  if (tvlUsd >= 10_000_000) return 50;
  return 25;
}

export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

export function weeklyActionsFor(holdDays: number): number {
  return Math.ceil(holdDays / 7);
}

// ---------------------------------------------------------------------------
// Category -> action and risk line (farming-model.md section 7)
// ---------------------------------------------------------------------------

const GENERIC_RISK =
  'Smart-contract risk applies: a bug or exploit can lose the capital; read the protocol\u2019s own documentation and audit reports before depositing.';

export function actionFor(p: FarmSubject, capital: number, chain: string): string {
  const name = p.name;
  const c = `$${capital}`;
  switch (p.category) {
    case 'Lending':
    case 'Collateral Markets':
    case 'Collateral Management':
    case 'Uncollateralized Lending':
      return `Supply ${c} of USDC to the ${name} lending pool on ${chain}`;
    case 'CDP':
      return `Deposit ${c} of USDC as collateral with ${name} on ${chain}`;
    case 'Dexs':
    case 'Yield':
    case 'Yield Aggregator':
    case 'Leveraged Farming':
    case 'Liquidity Manager':
    case 'Farm':
      return `Provide ${c} of USDC as liquidity in a stable pair on ${name} on ${chain}`;
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return `Bridge ${c} of USDC to ${chain} through ${name}`;
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Staking Pool':
      return `Stake ${c} of USDC-equivalent with ${name} on ${chain} and hold the receipt token`;
    case 'Derivatives':
    case 'Interest Rate Derivatives':
    case 'Options':
    case 'Options Vault':
    case 'Synthetics':
      return `Deposit ${c} of USDC as margin with ${name} on ${chain} and open only a small hedge`;
    case 'Prediction Market':
      return `Fund your account with ${c} of USDC on ${name} on ${chain} and take one small market position`;
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return `Deposit ${c} of USDC into a ${name} vault on ${chain} and keep the shares`;
    case 'Stablecoin Issuer':
    case 'Stablecoin Wrapper':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Anchor BTC':
    case 'Decentralized BTC':
    case 'Reserve Currency':
      return `Mint or deposit ${c} of the stable asset with ${name} on ${chain}`;
    case 'RWA':
      return `Mint ${c} of the yield-bearing asset from ${name} on ${chain}`;
    case 'Insurance':
      return `Buy ${c} of cover from ${name} on ${chain}`;
    case 'Chain':
      return `Bridge ${c} of USDC onto ${chain} through ${name} and use its core applications`;
    case 'Basis Trading':
      return `Deposit ${c} of USDC with ${name} on ${chain} for the basis position`;
    case 'Launchpad':
      return `Deposit ${c} of USDC into the ${name} launch pool on ${chain}`;
    case 'Indexes':
      return `Deposit ${c} of USDC into the ${name} index vault on ${chain}`;
    case 'NFT Marketplace':
      return `Deposit ${c} of USDC with ${name} on ${chain} and make one small trade on the marketplace`;
    case 'OTC Marketplace':
      return `Deposit ${c} of USDC with the ${name} OTC desk on ${chain}`;
    case 'Token Locker':
      return `Lock ${c} of USDC through ${name} on ${chain}`;
    case 'Privacy':
      return `Deposit ${c} of USDC through the ${name} privacy pool on ${chain}`;
    case 'Governance Incentives':
      return `Deposit ${c} of USDC with ${name} on ${chain} and take part in governance`;
    case 'Payments':
      return `Deposit ${c} of USDC with ${name} on ${chain} and make one payment through it`;
    default:
      return `Deposit ${c} of USDC into ${name} on ${chain}`;
  }
}

export function riskLineFor(category: string): string {
  switch (category) {
    case 'Lending':
    case 'Collateral Markets':
    case 'Collateral Management':
    case 'Uncollateralized Lending':
      return 'Supply only; do not borrow against the position \u2014 borrowing adds liquidation risk.';
    case 'CDP':
      return 'Supply only; do not borrow against the position \u2014 borrowing adds liquidation risk.';
    case 'Dexs':
    case 'Yield':
    case 'Yield Aggregator':
    case 'Leveraged Farming':
    case 'Liquidity Manager':
    case 'Farm':
      return 'Use a stable pair where the protocol offers one; a volatile pair adds impermanent loss the plan does not price.';
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return 'Bridge only what the plan\u2019s capital band names; bridged assets carry the bridge\u2019s own risk on top of the destination protocol\u2019s.';
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Staking Pool':
      return 'The receipt token can trade below its backing; the plan does not assume redemption at par.';
    case 'Derivatives':
    case 'Interest Rate Derivatives':
    case 'Options':
    case 'Options Vault':
    case 'Synthetics':
      return 'Derivatives carry liquidation risk; the plan never instructs a leveraged position.';
    case 'Prediction Market':
      return 'Prediction markets carry resolution risk; a position can lose its full stake.';
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return 'A curator vault is a bet on the curator\u2019s strategy as well as on the code; read the vault\u2019s strategy description on the protocol\u2019s own page before depositing.';
    case 'Stablecoin Issuer':
    case 'Stablecoin Wrapper':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Anchor BTC':
    case 'Decentralized BTC':
    case 'Reserve Currency':
      return 'A stable asset can lose its peg; the plan never treats a stable position as risk-free.';
    case 'RWA':
      return 'An RWA token is a claim on an off-chain issuer; the plan cannot verify the backing from this snapshot.';
    case 'Insurance':
      return 'Insurance carries payout and claims risk; read the cover terms on the protocol\u2019s own page.';
    case 'Chain':
      return 'A chain\u2019s token economics differ from an application\u2019s; the plan does not apply app-token reasoning.';
    case 'Basis Trading':
      return 'Basis positions depend on funding rates the snapshot does not record; check the live funding rate before depositing.';
    default:
      return GENERIC_RISK;
  }
}

// ---------------------------------------------------------------------------
// The six steps (farming-model.md section 12)
// ---------------------------------------------------------------------------

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function farmSteps(p: FarmSubject, age: number | null): FarmPlan {
  const chain = chainOf(p);
  const gas = gasFamily(chain);
  const capital = capitalFor(p.tvl_usd);
  const holdDays = holdDaysFor(age);
  const weeklyActions = weeklyActionsFor(holdDays);
  // Transactions (ASSUMPTION, farming section 3.3): the setup transaction
  // counts as the first week's qualifying action, so weekly transactions
  // are weekly actions minus one; the high case adds one approval
  // transaction. Low 6 / high 11 across the 30-60 day holds.
  const txLow = weeklyActions + 1;
  const txHigh = weeklyActions + 2;
  const gasCostLow = roundMoney(txLow * gas.low);
  const gasCostHigh = roundMoney(txHigh * gas.high);
  const oppCost4 = roundMoney(capital * 0.04 * (holdDays / 365));
  const oppCost8 = roundMoney(capital * 0.08 * (holdDays / 365));
  const activeMinutes = 10 + 15 + 10 * weeklyActions + 10 + 5;
  const action = actionFor(p, capital, chain);
  const riskLine = riskLineFor(p.category);

  const steps: FarmStep[] = [
    {
      text:
        `Use a fresh wallet that holds only this plan\u2019s funds, and keep its recovery phrase offline where no one else can see it. ` +
        `Fund it with $${capital} in USDC on ${chain} before you start. ` +
        `Cost: about ${gas.text} of gas for the first transaction \u2014 check the live fee first, because the range is an assumption, not a quote. ` +
        `Time: 10 minutes.`,
      cost: `about ${gas.text} of gas for the first transaction`,
      time: '10 minutes',
    },
    {
      text:
        `${action}. ${riskLine} ` +
        `Cost: $${capital} of capital and about ${gas.text} of gas. ` +
        `Time: 15 minutes to set up.`,
      cost: `$${capital} of capital and about ${gas.text} of gas`,
      time: '15 minutes to set up',
    },
    {
      text:
        `Once a week for ${weeklyActions} weeks, make one small qualifying action on ${chain}: a small deposit, a swap, a vote or a claim \u2014 whichever the protocol\u2019s own page shows as activity. ` +
        `Cost: about ${gas.text} of gas a week. ` +
        `Time: 10 minutes a week.`,
      cost: `about ${gas.text} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text:
        `Hold the position for at least ${holdDays} days so the activity is counted in more than one snapshot. ` +
        `Re-check the protocol\u2019s own page and this radar each week: if the protocol launches a token, changes its points program or pauses deposits, stop and reassess before adding funds. ` +
        `Cost: the $${capital} stays in the position. ` +
        `Time: ${holdDays} days.`,
      cost: `the $${capital} stays in the position`,
      time: `${holdDays} days`,
    },
    {
      text:
        `Open the protocol\u2019s own points or rewards page and claim only from the link it publishes. Rewards are not guaranteed. ` +
        `Cost: no fee to check, and never pay to claim \u2014 a claim that demands payment is a scam signal. ` +
        `Time: 10 minutes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text:
        `Record every action in a farm log: the date, the protocol, the chain, the capital, the transaction hash and any points balance shown. ` +
        `Check the protocol\u2019s own points or rewards page weekly and log the balance. ` +
        `Cost: nothing but the log. ` +
        `Time: 5 minutes.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];

  return {
    chain,
    gasFamily: gas.family,
    gasText: gas.text,
    gasLow: gas.low,
    gasHigh: gas.high,
    capital,
    holdDays,
    weeklyActions,
    txLow,
    txHigh,
    gasCostLow,
    gasCostHigh,
    oppCost4,
    oppCost8,
    activeMinutes,
    action,
    riskLine,
    steps,
  };
}

/** A farm step as the board carries it: the full step text. */
export function stepText(step: FarmStep): string {
  return step.text;
}
