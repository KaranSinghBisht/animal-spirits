import { useState } from 'react';
import { explorerUrl, type TxRow, useTxLog } from '../chain/txlog';
import { useScreen } from '../play/store';
import type { Bar } from '../scene/types';

const LABEL: Record<string, string> = {
  sit: 'Buy in, open the table, hand it to the rollup', start: 'Lock the secrets, ask for randomness, start the clock',
  play: 'Play cards face down', call: 'Call a liar', tick: 'Nudge the table', close_table: 'Send the result to Solana', settle: 'Vault pays out',
};

export function Tape({ bar }: { bar: Bar | null }) {
  const [open, setOpen] = useState(false);
  const { sound, lite, set } = useScreen();
  const rows = useTxLog((log) => log.rows);
  const toggleSound = () => { set({ sound: !sound }); bar?.setSound(!sound); };
  const toggleLite = () => { set({ lite: !lite }); bar?.setLite(!lite); };
  return (
    <>
      <nav className="tools">
        <button onClick={toggleSound} aria-pressed={sound}>{sound ? 'Sound on' : 'Sound off'}</button>
        <button onClick={toggleLite} aria-pressed={lite} title="Freezes the crowd for slower computers">{lite ? 'Quiet bar' : 'Full bar'}</button>
        <button onClick={() => setOpen(!open)} aria-expanded={open}>Rollup {rows.length > 0 && <b>{rows.length}</b>}</button>
      </nav>
      {open && (
        <aside className="tape">
          <h3>Every move is a transaction</h3>
          <p>Moves run on MagicBlock’s private rollup, with no fee and no popup. Money moves on Solana.</p>
          {rows.length === 0 && <p>Nothing yet. Take a seat.</p>}
          <ol>{rows.map((row) => <Row key={row.id} row={row} />)}</ol>
        </aside>
      )}
    </>
  );
}

function Row({ row }: { row: TxRow }) {
  const short = `${row.signature.slice(0, 6)}…${row.signature.slice(-6)}`;
  return (
    <li className={row.status}>
      <strong>{LABEL[row.name] ?? row.name}</strong>
      <span>
        {row.layer === 'solana' ? <a href={explorerUrl(row.signature)} target="_blank" rel="noreferrer">{short}</a> : short}
        <b>{row.status === 'sent' ? 'sending' : row.status === 'failed' ? 'failed' : `${row.ms} ms`}</b>
      </span>
    </li>
  );
}
