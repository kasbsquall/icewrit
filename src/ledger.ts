/** Turns Horizon records into normalised transfers. */
import { toStroops } from "./amount.ts";
import { DIRECTORY, HORIZON, type JsonSource } from "./net.ts";
import type { AssetId, Transfer } from "./types.ts";

/** A Horizon JSON record. This file is the only place that reads its fields; everything leaving it is typed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const PAGE = 200;
/** An address with more movements than this inside the window is treated as shared infrastructure. */
export const BUSY_ACCOUNT_LIMIT = 2000;

export interface TxInfo {
  hash: string;
  ledger: number;
  time: string;
  source: string;
}

export interface AccountFacts {
  firstActivity: string | null;
  creationSeen: boolean;
  directory: { name: string; tags: string[] } | null;
  balances: Record<AssetId, string>;
}

function assetOf(row: Row, prefix = ""): AssetId {
  const type = row[`${prefix}asset_type`];
  if (type === "native") return "native";
  return `${row[`${prefix}asset_code`]}:${row[`${prefix}asset_issuer`]}`;
}

function records(page: unknown): Row[] {
  return ((page as Row)?._embedded?.records ?? []) as Row[];
}

export class Ledger {
  constructor(private readonly source: JsonSource) {}

  async tx(hash: string): Promise<TxInfo> {
    const row = (await this.source.get(`${HORIZON}/transactions/${hash}`)) as Row | null;
    if (!row) throw new Error(`Transaction not found on mainnet: ${hash}`);
    return { hash: row.hash, ledger: row.ledger, time: row.created_at, source: row.source_account };
  }

  async txTransfers(hash: string): Promise<Transfer[]> {
    const page = await this.source.get(`${HORIZON}/transactions/${hash}/payments?limit=${PAGE}`);
    return (await Promise.all(records(page).map((row) => this.normalise(row)))).flat();
  }

  /**
   * Outgoing transfers of an address between a ledger and a time.
   * `busy` is true when the address moves too much to be a single actor's wallet.
   */
  async outflows(address: string, fromLedger: number, until: string): Promise<{ transfers: Transfer[]; busy: boolean }> {
    const cursor = (BigInt(fromLedger) << 32n) - 1n;
    let url = `${HORIZON}/accounts/${address}/payments?order=asc&limit=${PAGE}&cursor=${cursor}`;
    const transfers: Transfer[] = [];
    let seen = 0;
    for (;;) {
      const page = await this.source.get(url);
      const rows = records(page);
      if (rows.length === 0) return { transfers, busy: false };
      for (const row of rows) {
        if (row.created_at > until) return { transfers, busy: false };
        if (++seen > BUSY_ACCOUNT_LIMIT) return { transfers, busy: true };
        for (const transfer of await this.normalise(row)) {
          if (transfer.from === address) transfers.push(transfer);
        }
      }
      url = `${HORIZON}/accounts/${address}/payments?order=asc&limit=${PAGE}&cursor=${rows.at(-1)!.paging_token}`;
    }
  }

  async facts(address: string): Promise<AccountFacts> {
    const [account, first, directory] = await Promise.all([
      address.startsWith("G") ? this.source.get(`${HORIZON}/accounts/${address}`) : null,
      address.startsWith("G") ? this.source.get(`${HORIZON}/accounts/${address}/operations?order=asc&limit=1`) : null,
      this.source.get(`${DIRECTORY}/${address}`),
    ]);
    const balances: Record<AssetId, string> = {};
    for (const balance of ((account as Row)?.balances ?? []) as Row[]) {
      if (balance.asset_type === "liquidity_pool_shares") continue;
      balances[assetOf(balance)] = balance.balance;
    }
    const dir = directory as Row | null;
    const firstRow = records(first)[0];
    return {
      firstActivity: firstRow?.created_at ?? null,
      // Public Horizon keeps a rolling window of history. Only its own creation proves an account is new.
      creationSeen:
        (firstRow?.type === "create_account" && firstRow.account === address) ||
        // A sponsored account opens with the sponsor's bracket, in the same transaction as its creation.
        (firstRow?.type === "begin_sponsoring_future_reserves" && firstRow.sponsored_id === address),
      directory: dir?.name ? { name: dir.name, tags: dir.tags ?? [] } : null,
      balances,
    };
  }

  private async normalise(row: Row): Promise<Transfer[]> {
    const base = { id: BigInt(row.id), time: row.created_at as string, tx: row.transaction_hash as string };
    switch (row.type) {
      case "payment":
        return [{ ...base, kind: "payment", from: row.from, to: row.to, asset: assetOf(row), amount: toStroops(row.amount) }];
      case "create_account":
        return [{ ...base, kind: "create_account", from: row.funder, to: row.account, asset: "native", amount: toStroops(row.starting_balance) }];
      case "account_merge":
        return [{ ...base, kind: "account_merge", from: row.account, to: row.into, asset: "native", amount: await this.mergedAmount(row.id) }];
      case "path_payment_strict_send":
      case "path_payment_strict_receive":
        return [
          {
            ...base,
            kind: "path_payment",
            from: row.from,
            to: row.to,
            asset: assetOf(row, "source_"),
            amount: toStroops(row.source_amount),
            destAsset: assetOf(row),
            destAmount: toStroops(row.amount),
          },
        ];
      case "invoke_host_function":
        return ((row.asset_balance_changes ?? []) as Row[])
          .filter((change) => change.type === "transfer" && change.from && change.to)
          .map((change) => ({
            ...base,
            kind: "contract_transfer" as const,
            from: change.from,
            to: change.to,
            asset: assetOf(change),
            amount: toStroops(change.amount),
          }));
      default:
        return [];
    }
  }

  private async mergedAmount(operationId: string): Promise<bigint> {
    const page = await this.source.get(`${HORIZON}/operations/${operationId}/effects?limit=10`);
    const credited = records(page).find((effect) => effect.type === "account_credited");
    return credited ? toStroops(credited.amount) : 0n;
  }
}
