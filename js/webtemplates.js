// =====================================================================
//  Starting points for new pages. Each returns a fresh doc; every box in
//  it can be moved, restyled or deleted in the editor.
// =====================================================================

import { newEl, blankDoc } from './webpage.js';

const INK = '#1A1816', CREAM = '#EFE8D8', PAPER = '#FAF7EF', RED = '#E5512A', DARK = '#1E1C1A',
      LIME = '#CFF23A', TEAL = '#2BC3B0', BROWN = '#9A6B44';

const T = o => newEl('text', o);
const S = o => newEl('shape', o);
const I = o => newEl('image', o);
const B = o => newEl('button', o);

/* A signal-red banner strip with an italic label, like the reference
   "EVENT" bars. Returns 3 boxes. */
export function strip(x, y, w, label, { h = 32, bg = RED, color = '#FFFFFF', size = 19 } = {}) {
  return [
    S({ x, y, w, h, bg, rad: 2 }),
    T({ x: x + 10, y, w: w - 60, h, text: label, font: 'cond', size, weight: 900, italic: true, upper: true,
        ls: .06, color, valign: 'middle', lh: 1 }),
    T({ x: x + w - 48, y, w: 40, h, text: '◀▍', size: 13, weight: 800, color, align: 'right', valign: 'middle', ls: -.1 }),
  ];
}

/* A dark frame with a cream paper panel inside. */
export function framed(x, y, w, h) {
  return [
    S({ x, y, w, h, bg: DARK, rad: 18 }),
    S({ x: x + 7, y: y + 7, w: w - 14, h: h - 14, bg: CREAM, rad: 12, pat: 'paper' }),
  ];
}

const TEMPLATES = {
  blank: {
    name: 'Blank page', desc: 'Cream paper, nothing on it.',
    make: () => blankDoc(),
  },

  bulletin: {
    name: 'Bulletin', desc: 'Framed panels, red banner strips, a pinned photo and a mascot note.',
    make: () => ({ v: 1, h: 1180, bg: '#2A2622', pattern: 'dots', bgImg: '', els: [
      S({ x: 12, y: 14, w: 366, h: 1152, bg: '#E9E2D3', rad: 24, pat: 'paper', bw: 3, bc: '#0D0C0B' }),
      T({ x: 28, y: 32, w: 112, h: 22, text: 'Welcome', font: 'cond', size: 13, weight: 800, upper: true, ls: .2,
          color: CREAM, bg: INK, rad: 999, align: 'center', valign: 'middle', lh: 1 }),
      S({ x: 148, y: 37, w: 214, h: 3, bg: INK }), S({ x: 148, y: 45, w: 214, h: 3, bg: INK }),
      S({ x: 26, y: 64, w: 338, h: 78, bg: DARK, rad: 10 }),
      T({ x: 40, y: 82, w: 42, h: 42, text: '✦', font: 'display', size: 24, color: INK, bg: CREAM, rad: 6,
          bw: 3, bc: '#3A3631', align: 'center', valign: 'middle', lh: 1 }),
      T({ x: 94, y: 78, w: 250, h: 52, text: 'Main Functions', font: 'display', size: 36, color: CREAM, valign: 'middle', lh: 1 }),
      T({ x: 262, y: 20, w: 112, h: 52, text: 'New!!', font: 'display', size: 34, color: '#FFFFFF', bg: RED,
          r: -8, sh: 'hard', align: 'center', valign: 'middle', outline: true, lh: 1 }),

      ...framed(24, 160, 342, 470),
      ...strip(40, 178, 310, 'Event'),
      T({ x: 44, y: 226, w: 170, h: 88, text: 'The new city portal\nis now live!', font: 'cond', size: 21, weight: 800,
          lh: 1.1, color: '#F3EEE3', bg: '#2E2B28', pad: 12, rad: 10, sh: 'hard', valign: 'middle' }),
      S({ x: 48, y: 330, w: 160, h: 3, bg: '#C9BFAE' }),
      T({ x: 44, y: 344, w: 170, h: 170, text: 'Head to the portal and log in to see your records. Feel free to try it out, citizens!',
          size: 15, lh: 1.45, color: '#2B2724' }),
      I({ x: 224, y: 224, w: 124, h: 250, frame: 'screen', bg: '#2B2724' }),
      T({ x: 34, y: 520, w: 180, h: 90, text: '==Tip:== tap any photo to see it bigger.', size: 13, lh: 1.4, color: '#4E483F' }),

      T({ x: 30, y: 646, w: 330, h: 96, text: 'Records are split into {{red|Main Channel}}, {{red|Side Channel}} and {{red|Bonus Channel}}. Everything since sign-up is counted.',
          size: 15, lh: 1.45, color: '#2B2724' }),

      ...framed(24, 754, 342, 372),
      ...strip(40, 772, 310, 'Event'),
      I({ x: 48, y: 830, w: 140, h: 140, frame: 'pin', bg: '#FBFAF6', pad: 7, r: -3, sh: 'soft' }),
      T({ x: 200, y: 822, w: 148, h: 156, text: 'At the top is your [[name card]], with your ==total count== and best run at a glance.',
          size: 13.5, lh: 1.45, color: '#2B2724', bg: '#DDD5C5', rad: 10, pad: 11 }),
      I({ x: 44, y: 1004, w: 66, h: 66, rad: 999, bw: 3, bc: INK, bg: '#F08A24' }),
      S({ x: 120, y: 994, w: 230, h: 104, shape: 'bubble', bg: BROWN, rad: 16 }),
      T({ x: 134, y: 1002, w: 208, h: 34, text: 'Ehn-ne, ne!', font: 'display', size: 24, italic: true, color: '#FFF6EA', lh: 1 }),
      T({ x: 134, y: 1032, w: 206, h: 62, text: '(Please note: numbers update about an hour after you play. Be patient~)',
          size: 12.5, lh: 1.4, color: '#FFF1E2' }),
      T({ x: 30, y: 1134, w: 330, h: 24, text: '— Neo City Bulletin —', font: 'cond', size: 13, weight: 800, upper: true,
          ls: .3, color: '#8A847A', align: 'center', valign: 'middle' }),
    ] }),
  },

  event: {
    name: 'Event details', desc: 'A teal screen header, banner sections, a prize photo and a speech note.',
    make: () => ({ v: 1, h: 930, bg: '#123B38', pattern: 'grid', bgImg: '', els: [
      S({ x: 14, y: 16, w: 362, h: 150, bg: '#D7D2BF', rad: 22, bw: 3, bc: '#0D0C0B', sh: 'soft' }),
      S({ x: 26, y: 28, w: 338, h: 112, bg: '#2A2724', rad: 14 }),
      S({ x: 40, y: 44, w: 310, h: 80, bg: TEAL, rad: 40, bw: 3, bc: '#0D0C0B', pat: 'scan' }),
      T({ x: 40, y: 44, w: 310, h: 80, text: 'Event Details', font: 'display', size: 40, color: '#F4FFD0',
          align: 'center', valign: 'middle', lh: 1 }),
      T({ x: 18, y: 122, w: 160, h: 44, text: 'NEO.CITY', font: 'marker', size: 26, color: LIME, outline: true, r: -6,
          valign: 'middle', lh: 1 }),
      S({ x: 14, y: 180, w: 362, h: 730, bg: '#D7D2BF', rad: 22, bw: 3, bc: '#0D0C0B' }),
      S({ x: 24, y: 190, w: 342, h: 710, bg: '#2A2724', rad: 16 }),
      S({ x: 34, y: 200, w: 322, h: 690, bg: '#E9E4D2', rad: 10, pat: 'paper' }),

      ...strip(44, 216, 302, 'Requirements:', { h: 38, size: 22, color: '#FFE6D9' }),
      T({ x: 44, y: 254, w: 302, h: 60, text: 'Reach rank 20 and finish Chapter 1 to take part.', size: 14, lh: 1.4,
          color: INK, bg: '#F4F0E4', pad: 11 }),
      ...strip(44, 330, 302, 'Event Duration:', { h: 38, size: 22, color: '#FFE6D9' }),
      T({ x: 44, y: 368, w: 302, h: 60, text: '2160/04/10 10:00 – 2160/04/30 03:59 (city time)', size: 14, lh: 1.4,
          color: INK, bg: '#F4F0E4', pad: 11 }),
      ...strip(44, 444, 302, 'Limited-Time Rewards:', { h: 38, size: 22, color: '#FFE6D9' }),
      I({ x: 54, y: 500, w: 150, h: 150, frame: 'polaroid', r: -2 }),
      T({ x: 50, y: 664, w: 170, h: 30, text: 'Event-exclusive prize', font: 'cond', size: 15, weight: 800, italic: true,
          color: '#FFFFFF', bg: RED, r: -2, align: 'center', valign: 'middle', lh: 1 }),
      ...['🎁', '💿', '🎟️', '🪙', '🎧', '⭐'].map((e, i) => T({
        x: 220 + (i % 3) * 42, y: 512 + Math.floor(i / 3) * 46, w: 38, h: 40, text: e, size: 22, align: 'center',
        valign: 'middle', bg: '#2A2724', rad: 7, bw: 0, lh: 1 })),
      T({ x: 216, y: 610, w: 130, h: 60, text: '* Prizes can only be claimed while the event runs.', size: 11, lh: 1.35, color: '#5E574D' }),
      I({ x: 46, y: 724, w: 88, h: 88, rad: 8, bw: 3, bc: '#5E574D', bg: '#F08A24' }),
      T({ x: 144, y: 726, w: 202, h: 96, text: 'Ehn nu ne~\n(Finish the event to unlock a limited outfit from the {{lime|City Support}} page!)',
          size: 13, lh: 1.4, color: '#FFFFFF', bg: '#2E8F88', rad: 8, pad: 10 }),
      T({ x: 34, y: 846, w: 322, h: 26, text: 'NEO CITY EVENTS', font: 'display', size: 15, ls: .2, color: '#8A847A',
          align: 'center', valign: 'middle' }),
    ] }),
  },

  news: {
    name: 'News article', desc: 'A newspaper masthead, headline, photo, body text and a pull quote.',
    make: () => ({ v: 1, h: 1420, bg: PAPER, pattern: 'paper', bgImg: '', els: [
      S({ x: 0, y: 0, w: 390, h: 88, bg: INK }),
      T({ x: 16, y: 12, w: 358, h: 44, text: 'The Neo City Herald', font: 'serif', size: 30, weight: 900, color: PAPER, valign: 'middle', lh: 1 }),
      T({ x: 16, y: 58, w: 358, h: 20, text: 'SUNDAY EDITION · CITY · ₵2', font: 'mono', size: 11, color: '#BDB5A8', ls: .1, valign: 'middle' }),
      S({ x: 0, y: 88, w: 390, h: 30, bg: RED }),
      T({ x: 16, y: 88, w: 300, h: 30, text: 'Breaking ▸ City Hall', font: 'cond', size: 16, weight: 900, italic: true, upper: true,
          ls: .08, color: '#FFFFFF', valign: 'middle', lh: 1 }),
      T({ x: 16, y: 134, w: 358, h: 128, text: 'Headline goes here in big bold type', font: 'display', size: 40, lh: 1.04, upper: true }),
      T({ x: 16, y: 268, w: 358, h: 50, text: 'One or two lines that sum up the story for anyone skimming.', size: 16, weight: 600, color: '#4E483F', lh: 1.35 }),
      T({ x: 16, y: 324, w: 358, h: 20, text: 'By **Reporter Name** · 2 min read', size: 12.5, color: '#6B645A' }),
      I({ x: 16, y: 352, w: 358, h: 220, rad: 4, bw: 3, bc: INK }),
      T({ x: 16, y: 578, w: 358, h: 20, text: '*Photo caption goes here.*', size: 12, color: '#7A7268' }),
      T({ x: 16, y: 612, w: 358, h: 300, text: 'Start the story here. Who, what, where and when go in the first paragraph.\n\nKeep paragraphs short so they read well on a phone. Add **bold** for names, or ==highlight== the line people will quote.\n\nYou can link to other pages, like [the city portal](neo://neocity.gov).',
          size: 15.5, lh: 1.55, color: '#2B2724' }),
      S({ x: 24, y: 926, w: 6, h: 96, bg: RED }),
      T({ x: 42, y: 926, w: 322, h: 96, text: '“A quote that grabs the reader goes right here.”', font: 'serif', size: 23, weight: 700,
          italic: true, lh: 1.2, valign: 'middle' }),
      T({ x: 16, y: 1040, w: 358, h: 200, text: 'Carry on with the rest of the story. Finish with what happens next, or where readers can find out more.',
          size: 15.5, lh: 1.55, color: '#2B2724' }),
      ...strip(16, 1262, 358, 'More from the Herald', { bg: INK, color: LIME }),
      B({ x: 16, y: 1310, w: 172, h: 46, text: 'City news', bg: RED }),
      B({ x: 202, y: 1310, w: 172, h: 46, text: 'Opinion', bg: INK }),
    ] }),
  },

  shop: {
    name: 'Shop / business', desc: 'A loud sticker title, photo, about box, menu with prices and opening hours.',
    make: () => ({ v: 1, h: 1260, bg: '#FFC93C', pattern: 'dots', bgImg: '', els: [
      T({ x: 18, y: 34, w: 354, h: 80, text: 'Shop Name', font: 'display', size: 62, color: '#FFFFFF', outline: true,
          r: -4, align: 'center', valign: 'middle', lh: 1 }),
      T({ x: 70, y: 122, w: 250, h: 30, text: 'Open late · Since 2141', font: 'cond', size: 16, weight: 900, italic: true,
          upper: true, ls: .08, color: LIME, bg: INK, align: 'center', valign: 'middle', r: 2, lh: 1 }),
      I({ x: 40, y: 176, w: 310, h: 230, frame: 'tape', bw: 3, bc: INK, r: 1.5 }),
      T({ x: 24, y: 436, w: 342, h: 150, text: '**About us**\nTell people what you sell, who runs the place and why they should come by.',
          size: 15, lh: 1.5, bg: '#FFFFFF', bw: 3, bc: INK, rad: 16, pad: 16, sh: 'hard' }),
      ...strip(24, 612, 342, 'Menu', { bg: INK, color: LIME }),
      T({ x: 24, y: 644, w: 342, h: 230, text: '**Item one** ............ ₵12\n**Item two** ............ ₵9\n**Item three** ........... ₵15\n**Daily special** ....... ₵11\n\n*Ask about today’s specials.*',
          font: 'mono', size: 14, lh: 1.7, bg: '#FFFFFF', bw: 3, bc: INK, pad: 16, sh: 'hard' }),
      S({ x: 230, y: 860, w: 140, h: 140, shape: 'burst', bg: '#FF3B6B', r: 10 }),
      T({ x: 230, y: 860, w: 140, h: 140, text: 'NEW\nFLAVOR!', font: 'display', size: 22, color: '#FFFFFF', align: 'center',
          valign: 'middle', r: 10, lh: 1 }),
      T({ x: 24, y: 900, w: 196, h: 160, text: '**Hours**\nMon–Fri 10–22\nSat 9–late\nSun closed', size: 15, lh: 1.5,
          color: LIME, bg: INK, rad: 16, pad: 16 }),
      B({ x: 24, y: 1090, w: 164, h: 50, text: '☎ Call us', bg: RED }),
      B({ x: 202, y: 1090, w: 164, h: 50, text: '⌖ Find us', bg: INK }),
      T({ x: 24, y: 1180, w: 342, h: 40, text: 'Shop Name · 12 Market Row, Neo City', size: 12, color: INK, align: 'center', valign: 'middle', weight: 700 }),
    ] }),
  },

  school: {
    name: 'School page', desc: 'A crest, nav buttons, hero picture, notices board and two event cards.',
    make: () => ({ v: 1, h: 1250, bg: '#1F2A6B', pattern: 'grid', bgImg: '', els: [
      S({ x: 147, y: 26, w: 96, h: 96, shape: 'ellipse', bg: CREAM, bw: 4, bc: INK, sh: 'hard' }),
      T({ x: 147, y: 26, w: 96, h: 96, text: 'JU', font: 'display', size: 44, color: '#1F2A6B', align: 'center', valign: 'middle', lh: 1 }),
      T({ x: 16, y: 132, w: 358, h: 52, text: 'Justice University', font: 'display', size: 40, color: CREAM, align: 'center', valign: 'middle', upper: true, lh: 1 }),
      T({ x: 16, y: 184, w: 358, h: 22, text: 'Courage · Service · Truth', font: 'cond', size: 15, weight: 800, italic: true, upper: true,
          ls: .14, color: LIME, align: 'center', valign: 'middle' }),
      B({ x: 16, y: 222, w: 112, h: 38, text: 'Admissions', size: 14, bg: RED }),
      B({ x: 139, y: 222, w: 112, h: 38, text: 'Campus', size: 14, bg: INK }),
      B({ x: 262, y: 222, w: 112, h: 38, text: 'Faculty', size: 14, bg: INK }),
      I({ x: 16, y: 280, w: 358, h: 210, frame: 'screen' }),
      ...framed(16, 512, 358, 330),
      ...strip(30, 528, 330, 'Notices'),
      T({ x: 34, y: 572, w: 322, h: 254, text: '- **Midterms** start next week. Check Flight for times.\n- The training hall is closed for repairs until Friday.\n- Club sign-ups are open at the student union.\n- Lost something? Ask at the front desk.',
          size: 14.5, lh: 1.6, color: '#2B2724' }),
      T({ x: 16, y: 866, w: 358, h: 30, text: 'Coming up', font: 'display', size: 26, color: CREAM, upper: true, valign: 'middle', lh: 1 }),
      I({ x: 16, y: 908, w: 170, h: 120, rad: 12, bw: 3, bc: INK }),
      T({ x: 16, y: 1034, w: 170, h: 60, text: '**Open day**\nTours, demos and free food.', size: 13, lh: 1.4, color: CREAM }),
      I({ x: 204, y: 908, w: 170, h: 120, rad: 12, bw: 3, bc: INK }),
      T({ x: 204, y: 1034, w: 170, h: 60, text: '**Field day**\nTeams of four. Sign up by Friday.', size: 13, lh: 1.4, color: CREAM }),
      S({ x: 0, y: 1170, w: 390, h: 80, bg: INK }),
      T({ x: 16, y: 1180, w: 358, h: 56, text: 'juniversity.edu · Front desk open 8–18', font: 'mono', size: 11.5, color: '#9C948A', align: 'center', valign: 'middle' }),
    ] }),
  },

  ad: {
    name: 'Ad / poster', desc: 'A loud one-screen ad with a starburst, product shot and a button.',
    make: () => ({ v: 1, h: 760, bg: RED, pattern: 'dots', bgImg: '', els: [
      T({ x: 20, y: 30, w: 350, h: 40, text: 'Limited time only', font: 'cond', size: 18, weight: 900, italic: true, upper: true,
          ls: .12, color: LIME, bg: INK, align: 'center', valign: 'middle', r: -2, lh: 1 }),
      T({ x: 14, y: 84, w: 362, h: 150, text: 'Product\nName', font: 'display', size: 66, color: '#FFFFFF', outline: true,
          align: 'center', valign: 'middle', lh: .95, upper: true }),
      I({ x: 70, y: 250, w: 250, h: 250, frame: 'sticker', fit: 'contain', bg: '' }),
      S({ x: 252, y: 222, w: 124, h: 124, shape: 'burst', bg: LIME, r: 12 }),
      T({ x: 252, y: 222, w: 124, h: 124, text: '50%\nOFF', font: 'display', size: 28, color: INK, align: 'center', valign: 'middle', r: 12, lh: .95 }),
      T({ x: 30, y: 520, w: 330, h: 70, text: 'One line about why people need this right now.', size: 17, weight: 700, color: '#FFFFFF',
          align: 'center', valign: 'middle', lh: 1.3 }),
      B({ x: 80, y: 604, w: 230, h: 56, text: 'Get it now', size: 22, bg: LIME, color: INK }),
      T({ x: 30, y: 690, w: 330, h: 40, text: 'While stocks last. Not valid in Iso zones.', size: 10.5, color: '#FFE0D6', align: 'center', valign: 'middle' }),
    ] }),
  },
};

export default TEMPLATES;
