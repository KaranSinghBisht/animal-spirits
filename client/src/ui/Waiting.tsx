import { useEffect, useState } from 'react';
import { friendsAt, WAITING_SECONDS } from '../chain/state';
import { tableNow } from '../chain/time';
import type { Session } from '../play/session';
import { useScreen } from '../play/store';
import { ANIMAL_NAME } from '../play/words';

const COPIED_MS = 2500;
const INVITE = 'Come and lie to me at the Animal Spirits bar.';

/** The table before the deal: who's coming, the link to send, and the button that starts it. */
export function Waiting({ session }: { session: Session }) {
  const { table, animals, link, problem, sending, company } = useScreen();
  const friends = table ? friendsAt(table).length : 0;
  // The rollup's first answer takes a moment. Until then, whoever didn't come by a link opened the table.
  const host = table ? table.chair === 0 : company !== 'invited';
  return (
    <section className="pick">
      <h2>{host ? 'Send this link to your friends' : 'You’re in. Waiting for the deal'}</h2>
      <Link link={link} />
      <ul className="chairs">
        {animals.map((animal, seat) => (
          <li key={animal} className={table?.people[seat] ? 'here' : ''}>
            <strong>{ANIMAL_NAME[animal]}</strong>
            <span>{seat === 0 ? 'You' : table?.people[seat] ? 'A friend is here' : 'The house plays, until a friend sits down'}</span>
          </li>
        ))}
      </ul>
      {problem && <p className="hint bad" role="alert">{problem}</p>}
      <div className="row">
        {host && <button className="plate" disabled={sending || !table} onClick={() => void session.deal()}>{dealLabel(sending, friends)}</button>}
        <button className="quiet" onClick={() => session.home()}>Leave</button>
      </div>
      {table && <Closing at={table.openedAt + WAITING_SECONDS} host={host} />}
    </section>
  );
}

function dealLabel(sending: boolean, friends: number): string {
  if (sending) return 'Shuffling…';
  if (friends === 0) return 'Deal now, without friends';
  return friends === 3 ? 'Everyone’s here. Deal' : `Deal with ${friends} friend${friends === 1 ? '' : 's'}`;
}

function Link({ link }: { link: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (): void => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false));
  const share = (): void => void navigator.share({ title: 'Animal Spirits', text: INVITE, url: link }).catch(() => undefined); // They closed the share sheet.
  return (
    <div className="invite">
      <input readOnly value={link} aria-label="Link to this table" onFocus={(event) => event.target.select()} />
      <button className="quiet" onClick={copy}>{copied === null ? 'Copy link' : copied ? 'Copied' : 'Select it and copy'}</button>
      {'share' in navigator && <button className="quiet" onClick={share}>Share</button>}
    </div>
  );
}

function Closing({ at, host }: { at: number; host: boolean }) {
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    const look = () => setMinutes(Math.max(1, Math.ceil((at - tableNow()) / 60)));
    look();
    const timer = setInterval(look, 5000);
    return () => clearInterval(timer);
  }, [at]);
  if (minutes === null) return null;
  return <p className="small">{host ? 'Deal' : 'Your friend has to deal'} within {minutes} minute{minutes === 1 ? '' : 's'}, or the table closes.</p>;
}
