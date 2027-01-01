import { useEffect, useState } from 'react';
import { drawWin, type Win, winText } from '../play/card';

const FILE = 'animal-spirits.png';

/** A picture of your win, to save or post. Nothing is sent anywhere until you do that yourself. */
export function WinCard({ win }: { win: Win }) {
  const [card, setCard] = useState<{ url: string; file: File } | null>(null);
  const key = JSON.stringify(win);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    drawWin(JSON.parse(key) as Win).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      setCard({ url, file: new File([blob], FILE, { type: blob.type }) });
    }, () => undefined); // The win counts without a picture.
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);
  if (!card) return null;
  const { url, file } = card;
  const text = winText(win);
  const post = `https://x.com/intent/post?${new URLSearchParams({ text, url: location.origin })}`;
  const shares = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  return (
    <figure className="wincard">
      <img src={url} alt={text} width={1200} height={675} />
      <figcaption className="row">
        {shares && <button className="quiet" onClick={() => void navigator.share({ files: [file], text: `${text} ${location.origin}` }).catch(() => undefined)}>Share the picture</button>}
        <a className="quiet" href={url} download={FILE}>Save the picture</a>
        <a className="quiet" href={post} target="_blank" rel="noreferrer">Post on X</a>
      </figcaption>
    </figure>
  );
}
