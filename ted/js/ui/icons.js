// Our own line icons (24 x 24, drawn with the text colour). icon('mail') gives an <svg>, always decorative: the button next to it carries the name.
const NS = 'http://www.w3.org/2000/svg';

/** @type {Record<string,string>} */
export const ICONS = {
  home: '<path d="M4 11 12 4l8 7M6 9.500V20h12V9.500M10 20v-6h4v6"/>',
  chev: '<path d="m7 10 5 5 5-5"/>',
  down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  vol: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>',
  up: '<path d="M7 11v8.500H4V11Zm0 0 4-7.500a2 2 0 0 1 2.500 2.300L13 10h5a2 2 0 0 1 2 2.400l-1.200 5.500a2 2 0 0 1-2 1.600H7"/>',
  dn: '<path d="M17 13V4.500h3V13Zm0 0-4 7.500a2 2 0 0 1-2.500-2.300L11 14H6a2 2 0 0 1-2-2.400l1.200-5.500a2 2 0 0 1 2-1.600H17"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.500v2.500M12 18v2.500M3.500 12H6M18 12h2.500M6 6l1.800 1.800M16.200 16.200 18 18M18 6l-1.800 1.800M7.800 16.200 6 18"/>',
  find: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  neu: '<path d="M20 12.500V18a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 18V7a2.500 2.500 0 0 1 2.500-2.500H12"/><path d="M10 14.500l.5-3L18.500 3.500l2.500 2.500-8 8Z"/>',
  pin: '<path d="M9 4h6l-1 6 3.500 3.500h-11L10 10ZM12 13.500V20"/>',
  box: '<path d="M4 5h16v4H4ZM5.500 9v10h13V9M10 13h4"/>',
  ghost: '<path d="M5 20v-9a7 7 0 0 1 14 0v9l-2.300-1.800L14.300 20 12 18.200 9.700 20l-2.400-1.800ZM9.500 11h0M14.500 11h0" />',
  cam: '<path d="M4 8h3.500L9 5.500h6L16.500 8H20v11H4Z"/><circle cx="12" cy="13" r="3.500"/>',
  share: '<path d="M12 15V4M8 7.500 12 3.500l4 4M5 12v7.500h14V12"/>',
  wave: '<path d="M5 10v4M9 6.500v11M13 9v6M17 5v14M21 10v4" stroke-width="2.200"/>',
  grid: '<rect x="4" y="4" width="6.500" height="6.500" rx="2"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="2"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="2"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="2"/>',
  tuck: '<path d="M4 5v14M20 12H8M12.500 7.500 8 12l4.500 4.500"/>',
  four: '<circle cx="7" cy="7" r="2.800"/><circle cx="17" cy="7" r="2.800"/><circle cx="7" cy="17" r="2.800"/><circle cx="17" cy="17" r="2.800"/>',
  menu: '<path d="M5 9h14M5 15h9"/>',
  phone: '<path d="M6.500 4h3l1.500 4-2 1.500a11 11 0 0 0 5.500 5.500l1.500-2 4 1.500v3A2 2 0 0 1 18 19.500 14 14 0 0 1 4.500 6a2 2 0 0 1 2-2Z"/>',
  pc: '<rect x="3.500" y="5" width="17" height="11.500" rx="2.500"/><path d="M9 20h6M12 16.500V20"/>',
  lap: '<rect x="5" y="5.500" width="14" height="10" rx="2"/><path d="M2.500 19h19"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  go: '<path d="m9 6 6 6-6 6"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16Z"/>',
  more: '<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>',
  act: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  cal: '<rect x="4" y="5.500" width="16" height="14" rx="3"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
  ok: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6Z"/>',
  spark: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 12a3.500 3.500 0 0 1 3.500-3.500M15.500 12a3.500 3.500 0 0 1-3.500 3.500"/>',
  shield: '<path d="M12 3.500 19 6v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6Z"/><path d="m9 12 2.200 2.200L15 10.500"/>',
  mail: '<rect x="3.500" y="5.500" width="17" height="13" rx="3"/><path d="m4.500 8 7.500 5.500L19.500 8"/>',
  user: '<circle cx="12" cy="8.500" r="4"/><path d="M4.500 20a7.500 7.500 0 0 1 15 0"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 16.500h4"/>',
  fold: '<path d="M3.500 7a2 2 0 0 1 2-2H10l2 2.500h6.500a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
  chat: '<path d="M12 4a8 8 0 0 1 0 16H4.500L6 17a8 8 0 0 1 6-13Z"/>',
  brain: '<path d="M12 5a3 3 0 0 0-5.500 1.500A3.500 3.500 0 0 0 5 13a3.500 3.500 0 0 0 7 4.500V5Zm0 0a3 3 0 0 1 5.500 1.500A3.500 3.500 0 0 1 19 13a3.500 3.500 0 0 1-7 4.500"/>',
  plug: '<path d="M9 3.500V8M15 3.500V8M6.500 8h11v3.500a5.500 5.500 0 0 1-11 0ZM12 17v4"/>',
  tune: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  web: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/>',
  term: '<rect x="3.500" y="5" width="17" height="14" rx="3"/><path d="m7.500 9.500 3 2.500-3 2.500M12.500 15h4"/>',
  bin: '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>',
  pause: '<path d="M9 6v12M15 6v12" stroke-width="2.600"/>',
  play: '<path d="M8 5.500v13l10.500-6.500Z"/>',
  face: '<path d="M20 11a8.500 8.500 0 1 1-7-7"/><path d="M8.500 14.500a4.500 4.500 0 0 0 7 0M9 10h0M14.500 10h0" stroke-width="2.200"/><path d="M19 3v5M16.500 5.500h5"/>',
  egg: '<path d="M5 13.500a7 7 0 0 0 14 0l-2.300-2-2.400 2.500L12 11.500 9.700 14l-2.400-2.500ZM12 3v3.500M6.500 4.500l1.500 3M17.500 4.500l-1.500 3"/>',
  pic: '<rect x="3.500" y="4.500" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.600"/><path d="m4 17 5-4 3.500 2.700L16 12l4.500 4"/>',
  re: '<path d="M19.500 12a7.500 7.500 0 1 1-2.200-5.300L20 9.500M20 4.500v5h-5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.500"/><path d="M5 15a2 2 0 0 1-1-1.700V6a2 2 0 0 1 2-2h7.300A2 2 0 0 1 15 5"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15ZM10 20.500h4"/>',
  book: '<path d="M12 6.500C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500ZM12 6.500V19.500"/>',
  people: '<circle cx="9" cy="9" r="3.500"/><path d="M3 19a6 6 0 0 1 12 0M15.500 5.800a3.500 3.500 0 0 1 0 6.400M17.500 14.200A6 6 0 0 1 21 19"/>',
  lock: '<rect x="5" y="10.500" width="14" height="9.500" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2"/>',
  key: '<circle cx="8" cy="15.500" r="4"/><path d="m11 12.500 8-8M16 7.500l2.500 2.500M13.500 10l2 2"/>',
  warn: '<path d="M12 4 21 19.500H3ZM12 10v4.500M12 17.200h0"/>',
  info: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 8h0"/>',
  eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300L11.500 6.800M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500"/>',
  out: '<path d="M10 5H6.500A2.500 2.500 0 0 0 4 7.500v10A2.500 2.500 0 0 0 6.500 20h10a2.500 2.500 0 0 0 2.500-2.500V14M14 4h6v6M20 4l-9 9"/>',
  list: '<path d="M9 6.500h11M9 12h11M9 17.500h11M4.500 6.500h0M4.500 12h0M4.500 17.500h0"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8.500 12.300 2.500 2.500 4.500-5"/>',
  hand: '<path d="M8 12.500V6a1.500 1.500 0 0 1 3 0v5V4.500a1.500 1.500 0 0 1 3 0V11V6a1.500 1.500 0 0 1 3 0v8a6.500 6.500 0 0 1-12 3.500L3.500 14a1.500 1.500 0 0 1 2.500-1.500Z"/>',
  drop: '<path d="M12 3.500s6.500 6.800 6.500 11a6.500 6.500 0 0 1-13 0c0-4.200 6.500-11 6.500-11ZM9 15a3 3 0 0 0 3 3"/>',
  fork: '<circle cx="6.500" cy="5.500" r="2"/><circle cx="17.500" cy="5.500" r="2"/><circle cx="12" cy="18.500" r="2"/><path d="M6.500 7.500V9a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3V7.500M12 12v4.500"/>',
};

/** @param {string} name a key of ICONS; an unknown name gives the drop @returns {SVGElement} */
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  // the markup is a constant of this file, never text from outside
  svg.innerHTML = Object.hasOwn(ICONS, name) ? ICONS[name] : ICONS.drop;
  return svg;
}
