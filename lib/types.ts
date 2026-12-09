export type Fact = {
  id: string;
  label: string;
  display: string;
  raw: number | null;
  endpoint: string;
  url: string;
  fetchedAt: string;
};

export type Severity = "info" | "low" | "medium" | "high";

export type Finding = {
  id: string;
  title: string;
  severity: Severity;
  detail: string;
  factIds: string[];
};

export type SourceRef = { label: string; endpoint: string; url: string };

export type OnchainPool = {
  name: string;
  dex: string;
  reserveUsd: number | null;
  createdAt: string | null;
};

export type Holder = { address: string; percent: number | null; valueUsd: number | null };

export type SecurityFlag = { label: string; ok: boolean; detail: string };

export type FlowSummary = {
  trades: number;
  wallets: number;
  buys: number;
  sells: number;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  anomalous: number;
  newestAt: string | null;
  endpoint: string;
  url: string;
};

export type TokenBundle = {
  query: string;
  coinId: string | null;
  name: string;
  symbol: string;
  image: string | null;
  mint: string | null;
  coinPage: string | null;
  rank: number | null;
  categories: string[];
  facts: Fact[];
  findings: Finding[];
  sources: SourceRef[];
  pools: OnchainPool[];
  holders: Holder[];
  security: SecurityFlag[];
  flow: FlowSummary | null;
  warnings: string[];
  fetchedAt: string;
};

export type Memo = {
  verdict: { grade: string; headline: string; score: number };
  sections: { heading: string; body: string }[];
  facts: Fact[];
};