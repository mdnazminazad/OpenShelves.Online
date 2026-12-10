import type { ComicBook, ComicPage } from './ComicReader';

const palette = ['#d85e48', '#366f79', '#d09b41', '#554a83', '#54744f', '#b65e83'];
const encodeSvg = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function coverArt(title: string, back = false) {
  const background = back ? '#1d292d' : '#ebaa59';
  const detail = back ? '#f4e6ca' : '#283b43';
  const titleBlock = back
    ? '<text x="300" y="560" text-anchor="middle" font-family="Georgia,serif" font-size="29" fill="#f4e6ca">A serialized test edition</text><text x="300" y="610" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" fill="#b6c9c5">40 pages · OpenShelves demo</text>'
    : `<text x="300" y="515" text-anchor="middle" font-family="Georgia,serif" font-size="60" font-weight="bold" fill="#283b43">${title}</text><text x="300" y="566" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" letter-spacing="5" fill="#6b4335">THE PAPER MOON</text>`;
  return encodeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 840"><rect width="600" height="840" fill="${background}"/><path d="M0 650Q150 500 300 650T600 650V840H0Z" fill="${detail}" opacity=".95"/><circle cx="300" cy="300" r="160" fill="#f4e6ca" opacity=".95"/><circle cx="300" cy="300" r="119" fill="${background}"/><path d="M212 340Q300 200 388 340Q360 405 300 428Q240 405 212 340Z" fill="${detail}"/><path d="M242 340Q300 286 358 340" fill="none" stroke="#f4e6ca" stroke-width="13" stroke-linecap="round"/><path d="M80 150L120 185M515 135L480 183M85 455L130 430M515 450L470 425" stroke="${detail}" stroke-width="8" stroke-linecap="round"/>${titleBlock}<text x="300" y="775" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" letter-spacing="4" fill="${back ? '#ebaa59' : '#f4e6ca'}">OPEN SHELVES · COMIC TEST</text></svg>`);
}

function makePage(pageNumber: number): ComicPage {
  const accent = palette[(pageNumber - 1) % palette.length];
  const next = palette[pageNumber % palette.length];
  const scene = pageNumber % 4;
  const panels = [
    { x: 36, y: 45, w: 528, h: 250 },
    { x: 36, y: 318, w: 252, h: 225 },
    { x: 312, y: 318, w: 252, h: 225 },
    { x: 36, y: 566, w: 528, h: 225 },
  ];
  const panelMarkup = panels.map((panel, index) => {
    const fill = (index + scene) % 2 === 0 ? '#f3e8d2' : '#e7d5b7';
    const bubbleText = index === 0 ? (pageNumber % 2 ? 'The moon is made of paper.' : 'Then let us fold a way home.') : '';
    const shape = index % 3 === 0
      ? `<circle cx="${panel.x + panel.w * .68}" cy="${panel.y + panel.h * .52}" r="${Math.min(panel.w, panel.h) * .23}" fill="${accent}"/><path d="M${panel.x + 32} ${panel.y + panel.h - 35} Q${panel.x + panel.w * .45} ${panel.y + panel.h * .15} ${panel.x + panel.w - 20} ${panel.y + panel.h - 40}" fill="none" stroke="${next}" stroke-width="11" stroke-linecap="round"/>`
      : `<path d="M${panel.x + 28} ${panel.y + panel.h - 29} L${panel.x + panel.w * .32} ${panel.y + 28} L${panel.x + panel.w * .58} ${panel.y + panel.h - 40} L${panel.x + panel.w - 24} ${panel.y + 38}" fill="none" stroke="${accent}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${panel.x + panel.w * .72}" cy="${panel.y + panel.h * .4}" r="${Math.min(panel.w, panel.h) * .1}" fill="${next}"/>`;
    const bubble = bubbleText
      ? `<ellipse cx="${panel.x + 145}" cy="${panel.y + 63}" rx="132" ry="38" fill="#fffdf7" stroke="#283b43" stroke-width="3"/><path d="M${panel.x + 213} ${panel.y + 95}l22 18 8-23" fill="#fffdf7" stroke="#283b43" stroke-width="3"/><text x="${panel.x + 145}" y="${panel.y + 70}" text-anchor="middle" font-family="Georgia,serif" font-size="16" fill="#283b43">${bubbleText}</text>`
      : '';
    return `<g><rect x="${panel.x}" y="${panel.y}" width="${panel.w}" height="${panel.h}" rx="6" fill="${fill}" stroke="#283b43" stroke-width="5"/>${shape}${bubble}</g>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 840"><rect width="600" height="840" fill="#f8f1e4"/><rect x="18" y="18" width="564" height="804" rx="12" fill="none" stroke="#d4c3a4" stroke-width="2"/>${panelMarkup}<text x="40" y="812" font-family="Arial,sans-serif" font-size="13" fill="#6e6250">THE PAPER MOON · CHAPTER 1</text><text x="560" y="812" text-anchor="end" font-family="Arial,sans-serif" font-size="16" font-weight="bold" fill="#283b43">${pageNumber}</text></svg>`;
  return { id: `paper-moon-${pageNumber}`, src: encodeSvg(svg), alt: `The Paper Moon, comic page ${pageNumber}, four illustrated panels` };
}

export const demoComic: ComicBook = {
  id: 'paper-moon-40-page-demo',
  title: 'The Paper Moon',
  creator: 'A 40-page OpenShelves reader test comic',
  cover: coverArt('THE PAPER MOON'),
  backCover: coverArt('THE PAPER MOON', true),
  pages: Array.from({ length: 40 }, (_, index) => makePage(index + 1)),
};
