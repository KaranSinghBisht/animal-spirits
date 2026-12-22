import { create } from 'zustand';

export interface TxRow {
  id: number;
  name: string;
  layer: 'solana' | 'rollup';
  signature: string;
  ms: number | null;
  status: 'sent' | 'done' | 'failed';
}

interface TxLog {
  rows: TxRow[];
  add(row: Omit<TxRow, 'id'>): number;
  settle(id: number, status: TxRow['status'], ms: number): void;
}

const KEEP = 60;
let next = 1;

export const useTxLog = create<TxLog>((set) => ({
  rows: [],
  add: (row) => {
    const id = next++;
    set((log) => ({ rows: [{ ...row, id }, ...log.rows].slice(0, KEEP) }));
    return id;
  },
  settle: (id, status, ms) => set((log) => ({ rows: log.rows.map((row) => (row.id === id ? { ...row, status, ms } : row)) })),
}));

export const explorerUrl = (signature: string): string => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
