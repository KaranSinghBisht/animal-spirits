import { useScreen } from '../play/store';
import { ANIMAL_NAME } from '../play/words';

/** The answer shown here is what the rollup really sent back for the account that holds every hidden card. */
export function Peek() {
  const { peeking, peekResult, animals } = useScreen();
  const animal = peeking === null ? undefined : animals[peeking];
  if (!animal) return null;
  return (
    <aside className="peek" role="status">
      <p>Asking the private rollup for the {ANIMAL_NAME[animal]}’s cards…</p>
      {peekResult && <code className="stamp">{peekResult}</code>}
      {peekResult === 'null' && <p>That’s all anyone gets until the game ends.</p>}
    </aside>
  );
}
