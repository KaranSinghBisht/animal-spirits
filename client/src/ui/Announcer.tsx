import { friendsAt } from '../chain/state';
import { type Screen, useScreen } from '../play/store';

/** Tells screen readers what happens at the table. One element that never goes away, because they often miss new ones. */
export function Announcer() {
  const line = useScreen(news);
  return <p className="unseen" role="status">{line}</p>;
}

function news({ stage, yourMove, caption, table }: Screen): string {
  if (stage === 'playing') return yourMove ? `${caption} It’s your turn.` : caption;
  if (stage !== 'waiting' || !table) return '';
  const friends = friendsAt(table).length;
  return friends ? `${friends} friend${friends === 1 ? ' is' : 's are'} at the table.` : 'Nobody else is here yet.';
}
