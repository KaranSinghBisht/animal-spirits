import type { Animal } from '../scene/types';
import { ANIMAL_NAME, HAT_NAME } from './words';

const [WIDE, HIGH] = [1200, 675];
const LEFT = 64;
const BACKDROP = '/poster-wide.webp';
const [BRASS, CREAM] = ['#e8b65e', '#f6e8cb'];

export interface Win { me: Animal; beaten: Animal[]; friends: number; rounds: number }

const list = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '');

/** What to say next to the picture. */
export const winText = ({ me, friends, rounds }: Win): string =>
  `I was the ${ANIMAL_NAME[me]}, and the last animal sitting after ${rounds} rounds of lying${friends ? ` to ${friends === 1 ? 'a friend' : `${friends} friends`}` : ''}. Animal Spirits, played on @magicblock’s private rollup:`;

/** Draws the picture of a win: the bar, who you were and whose hats you kept. */
export async function drawWin(win: Win): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDE, height: HIGH });
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('No canvas');
  const [backdrop] = await Promise.all([picture(BACKDROP), document.fonts.load('80px Limelight'), document.fonts.load('30px "Alegreya Sans"')]);
  const scale = WIDE / backdrop.width;
  pen.drawImage(backdrop, 0, (HIGH - backdrop.height * scale) / 2, WIDE, backdrop.height * scale);
  const shade = pen.createLinearGradient(0, 0, WIDE * 0.8, 0);
  shade.addColorStop(0, 'rgba(14, 7, 4, 0.94)');
  shade.addColorStop(0.6, 'rgba(14, 7, 4, 0.7)');
  shade.addColorStop(1, 'rgba(14, 7, 4, 0)');
  pen.fillStyle = shade;
  pen.fillRect(0, 0, WIDE, HIGH);
  const write = (text: string, y: number, font: string, colour: string): void => {
    pen.font = font;
    pen.fillStyle = colour;
    pen.fillText(text, LEFT, y);
  };
  write('ANIMAL SPIRITS', 96, '30px Limelight', CREAM);
  write(`The ${ANIMAL_NAME[win.me]}`, 236, '92px Limelight', BRASS);
  write('is the last animal sitting', 296, '46px Limelight', BRASS);
  write(`Outlasted ${list(win.beaten.map((animal) => `the ${ANIMAL_NAME[animal]}`))}.`, 372, '32px "Alegreya Sans"', CREAM);
  win.beaten.forEach((animal, index) => write(`Kept the ${HAT_NAME[animal]}`, 432 + index * 42, '28px "Alegreya Sans"', CREAM));
  write(location.host, HIGH - 48, '30px "Alegreya Sans"', BRASS);
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('No picture'))), 'image/png'));
}

function picture(url: string): Promise<HTMLImageElement> {
  return new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => fail(new Error('The backdrop did not load'));
    image.src = url;
  });
}
