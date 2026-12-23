import type { Proposal } from "../../src/types.ts";
import yieldblox from "../../cases/yieldblox/proposal.json" with { type: "json" };
import mercadoBitcoin from "../../cases/mercado-bitcoin/proposal.json" with { type: "json" };
import ultraAquarius from "../../cases/ultra-aquarius/proposal.json" with { type: "json" };

export interface IncidentCase {
  id: string;
  /** Short name for the incident switcher. */
  name: string;
  title: string;
  date: string;
  proposal: Proposal;
  /** The limits proposal validators voted, and the ConfigSettingEntry it publishes; null when none was filed. */
  slp: { name: string; url: string; entryBase64: string } | null;
  /** Shown in place of the SLP comparison when no freeze was filed for the incident. */
  note?: string;
  verifyCommand: string;
  /** Transaction that anchored this proposal in the testnet contract (anchor/deployment.json). */
  anchorTx?: string;
}

const SLP_BASE = "https://github.com/stellar/stellar-protocol/blob/master/limits";

export const CASES: IncidentCase[] = [
  {
    id: "yieldblox",
    name: "YieldBlox",
    title: "YieldBlox exploit",
    date: "22 Feb 2026",
    proposal: yieldblox as unknown as Proposal,
    slp: {
      name: "SLP-0006",
      url: `${SLP_BASE}/slp-0006.md`,
      entryBase64:
        "AAAAEgAAAAMAAAAoAAAAAAAAAABd+tF6m5T7FBZQJot9W4YB+0PbqPHRAJ4BaUv4J8hcLQAAACgAAAAAAAAAACY4L/7+WaTCYSG4GHbKdBpgGtkdG8NieqIa8lNxnqgGAAAAKAAAAAAAAAAAkufKDUjphlqp3T68WsdnG/a+zS7jNxw/88HvtP4a7OEAAAAA",
    },
    verifyCommand: "npm run icewrit -- verify cases/yieldblox/proposal.json --snapshot cases/yieldblox/snapshot",
    anchorTx: "4452b62c2650df0fe35b97149dd808b841d496265d452704ba8570c20320ad69",
  },
  {
    id: "mercado-bitcoin",
    name: "Mercado Bitcoin",
    title: "Mercado Bitcoin hot wallet",
    date: "2 Nov 2026",
    proposal: mercadoBitcoin as unknown as Proposal,
    slp: {
      name: "SLP-0008",
      url: `${SLP_BASE}/slp-0008.md`,
      entryBase64: "AAAAEgAAAAEAAAAoAAAAAAAAAADviKPIc2AO4maK4edspk6Da70znB9LlfIl5RUHKyqZmQAAAAA=",
    },
    verifyCommand: "npm run icewrit -- verify cases/mercado-bitcoin/proposal.json --snapshot cases/mercado-bitcoin/snapshot",
    anchorTx: "daf90fb26e229df99708fdf0e42c32b97491d095ea5a329303f0f7737510b109",
  },
  {
    id: "ultra-aquarius",
    name: "Aquarius",
    title: "Ultra Token / Aquarius pools, run blind",
    date: "6 Dec 2026",
    proposal: ultraAquarius as unknown as Proposal,
    slp: null,
    note: "Run blind with the default parameters. Validators filed no freeze and Icewrit proposes none",
    verifyCommand: "npm run icewrit -- verify cases/ultra-aquarius/proposal.json --snapshot cases/ultra-aquarius/snapshot",
  },
];
