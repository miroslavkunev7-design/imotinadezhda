/* Карта на обява в списъците на CRM.
   Разметката, класовете и поведението са пренесени ред по ред от PropertyCard.tsx (Karta-imot.html):
   снимки с преливане, слайдшоу на 4,5 s, плъзгане и стрелки, „цялата снимка“, лента в ъгъла и „Любими“.
   Стиловете са в nd-listing-card.css (дословно от картата).
   NDListingCard.html(запис) → низ; NDListingCard.mount(контейнер, {resolve, ensure, open, favorite}) → оживява картите. */
(function () {
  "use strict";
  if (window.NDListingCard) return;
  var ICONS = {"feature-area": "data:image/png;base64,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", "stat-rooms-icon": "data:image/png;base64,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", "stat-floor-icon": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACMAAAAjCAYAAAAe2bNZAAAHpElEQVR42u2YaVSU5xXH/+/MO5vMDLPPOIPgWjlugKgVNxRBYzQq2Fg1ahIXjHtppI3VoxitCyDIJsMmwypQFBRBhXNUBOKCaRZjWlO3Rq2mKNs4zsAstx969KinPUiiyRfvp/fD/z7n9yz/9z73Ad7Em/iZgr76lnNswfut5bPnEJ2sGf2LgVyM3js5ceBwipcYKI4vpzilF50O31BFDV/Lfsq4THfE99Jz55ca0wubrn4HLcOHlMMHj8PicacTj8CBy02E4DkzbIOXLFAwo4ZYXwuMo65e85fd8Xev1Z9nJQwPPC4XZosFOr0B7lIlbl+7CZ7DhR4CAdqs7XCpJJi5Pnxv3z9GbHhlMNTQqDqXmXH7UsUxodjOgIhBq9OJNj4f08KXRgXs2bINAG4mHphXmZJ60HbrDmRcHrggPIYL8j6emPu7VVns8kXLfhJM7drIwnOlh+eL2lohZ1k4XECTwwHv4CDMjIgYwEwec+3FnOubt9cdzcodxzU/hsTFwkF2PGYJv5o4Dm+tDf81MyXkYrdgvtn859yzhcWL7Pd+gJjHQ7vdhjY4YfAZirA1q2YoF86r7GqGDRu3bGrILd2B+01w53DAcAGLkMGgkEmYsmZ1byZw3D+7hNk9IeREx+eXp/Z0MpBxOHByGOhG+MB/1ttl0ojVYd2yfm2j/lqG6e6VqmrQIzM6eIS75IRouI9tZXKimPEd7Hwxh/Pkw/Xl15y7N28YGMd/NQ6Ggw4WGDFxzPXuggAAEzjyX/29ve9wXHYIGYKAw0LEF+DBv5tY2B38LgdoKTs6xBgQRFv4SoqDjBKFCopyk1Kcnz/9w5g56aVXpfqMr3F4AMUKlVQi1FAhR0YpEh1VzfgNPcgvCenWrO7n5wcVjwqkBL6c0iQqihVIaKtARgdGTyJzfum8/wvx5RXu+Q9WuWLEajogU1ORXEuFIiUVeA0hZ3HFkh/tJoo31pekpI5tbm9Ga3MLNO5ytFgew8znw8vf/9EHGyMDOFMCv3mib9z66caqjKydcosVcj4fNmcHHOSCSqrAyGkz0NsYz3QbhurqPb7NKb59puwo5i9d8kgeMmHcqcOHYi9XVAfTw2YIeHzYyQkrEUZOGA/P/gNbak5Wylu/vw65UACWy8MDhwtDp099OP3DD4NgtXmaIiMrlFoDxoaFZivXr1zyUtvzXULcqsJhIyhNoCIjqyLLJzue/tLpaPVb1e/MpT3uOkoWqylXbqBkSCgW7pTqbqD9cjXtU2voyJS3iYoO/eFJXufevbVZBg8yqQyU0NOLchYsjusSxFl3xnOLRy9KEsiohK+mQo6MDnkOIjpQmPas7mF2wcIDowMpVe5BB5X9KE/Zn2IlekoPmERNecVTntXejYpqyNJqqUiupiKlnuIUetrsO/L8S61MW3pmTEb/QRQPMeWzSsoX9aRUXT8qmTqLWovLAp/VPtgR15A5eBQl9/ejG5t2XngOuODQJNPYQEpUaMnkJiOTm4ziJCoqnRZK9tN1hm65qSZ8XaXJMIQOq70pV6yndGlPStboqXxiMFFu4d5ntc1nG7hPt9KUn1QeMJ5SZWrKk2koX6wiI09KJT4B5DxyYuqPdpNlc2xTaXKqytxhAcsCLGOHgyHYhWIYhvth9u/X+XJCJn8FAHTxc/HhbZ+a7zU2Qmq1QcThoa3TBo5IBJXOA1q/YRi1dq07M9qvvXtuOtvQqzYt+/tzZZXw8fPH2PnvJh47fiT85rl6ochqhUYkg7XDCquQh2lhoeAJRI7a4ydY54MmuHH5MFsdeMTy4Dl+FMLef+9jKBXVaR+tuGzpdOK9iHWZuoh1y1/OTXk5/aK9h1GsREdxPCVZNkc3PS0XpWXLa+YuoH0qD0rgyymjh4qSIaJUVkL5MgPlyDwoWepBJ4PfJcop3/4kryNm32cJcg2lK3pSjFJPVSs/KugSpKO+3v1jz74teyRaylN4UTZfTSV9hxIdqXyuLrnO1PXOfyfUuluqpRShklJYd9rFSilj5GRqMR16TmuOSarZr/SiLJGGssVaiu4hpw1qPbVXnejTJVBtRGRaQr9BlCTVkEmio1SRjJL0vahu+Yrb9Nl51XNX0HhjzC6vgbRT14tubdp26blDXVIUlDcxmLaLZGSU6Gm/SEPRbipKGjiMbsUn/enlz0zjRcm5g4Xll4rLgnitrejB56HT4UCnUIAxM2fCd/UaATPcp/N/lpBT5/ucMqbcuFBzEkKnA4zDAavdBadMimkrliX4zwmNZPz87N1vRapPBtTMCqMUtZZyFWoqEMtoHyuk2N4D6Ma+pPUv6v++dY8pWteP4sUaSpVpKVaqoCiZgspnzyE6fXrgK7mQOysqp5Ylppy4f+kLCBx2gMdFu90GZR8vzFu6rILhC1tLC4oW3bn0BbQiEcxmCx7CCTffQZizfs2QvosWX3nlrUpbYmbekazMhT9c/RtEXAbkdMBFDBxcHngsHywAS0cHOFIJpi9b0uC9K2rca+2bAOBqVGza8ZyccKa5DUJygsMFHtpssCtUGDN7ZnrQwt9+wgSMaPn5Wtvav2rPLl5j367qQzvkejoWuoDozIVev2i/feNgqf5KZvaANy8Przv+A/TJZvW1YeH/AAAAAElFTkSuQmCC", "stat-bathrooms-icon": "data:image/png;base64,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", "summary-location": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABkAAAAeCAYAAADZ7LXbAAAE20lEQVR42uWWe2iWVRjAf+ec932/b25O3dzcNEMLxTSvyzJv5KUk70pMK1ExLzG1JCsxMBRRQrTSMC0yL5lK0KRcFJJCmWSi04KWzrSZWerUfdu+z+97b+f0hxRi36ZpQdD573mec86P89zOA/+15R0qV7dyTjRmNOWn1K9lu7ceO3xwYsXRw4ggwLZtCtveyR2dOqZ6ThhdJIYOrLhlSNXqd6btXbdtg/fzOewwSRNLEEXg+R4JX3NFaoKcKEWjh1UP2LA+/29DyksWnj24dWfrApmB5QdI26C1h0BjkHgGXB0QWobq5BUy27ZlxqoVw8TYwbtvCrL/+UUrf3j3w/n5SUMWFlIaEjLAl+DrkECHWFIRsSxCzyMwhiSS+pZNKdm8rp0Y1Of09XfKa4WgtGzcke2l83MwRIXByID60CcWhtQIcHOy8Ztnk5SKungSx3KwQoi4AfLCZXYsWV6V7iXWtcLRXZ+V5no+mSFYClwjidmGux7qT9+pk8ZQWLiXlJsdHD668+ONm+8/X1lJC+UQUYYWQnLmm3Iuv7FpRc7cqS+mdZf57pjYOKZY516MkWUUoZRcEpIOjw7hvh3r/+JW89WR3NJZcy/6P52hCRKtFDVhSJvB/XikbKtI667Yj6fuSV2uoamyEKFHwnOJtG5F0fznImmD2b/npfGzn/4ooQQ6InCkIVtKzlYexxz9XqWFVJ042d4WEt9LYUyILw0tO3dF9O7oNZiaJZPGqoI8XDRShtiWATeFrq3PSwtx41daSQOYqyoNaKWCGxVaVlYWCoElFY6l8HyP2tpaJy0kw3YyhAFpQAuJBKpPHbca7Qg7Px/hn7tEVAu06yONRCNRTTMupYVk5zWvMkKixdWNwsDFykqSa7aUNgT5dOWrZao+QaawsZVDfSqFiEZpNmhgIi2kXa9u+1w0AYKU0UgDecrigxUrx9W9+f7y6wF7Ro43sW8ryEViBwajwTVQ0L5d4xVfNmi4Of/FAXIzs0EbhBTEpeGcbdO2Rzfu7t7lE68+VnT20KGC+hOnyQ0UTbFRwlArDVUiYOLSl9fmzZs5p0HIxTVr39q+aNnM5imIaIFwBC4az1IkXI+I7ZBhW1hJl0ypsLVGSkmAoFoZdKf2TDv4pWi0rbR8Zvas7C4diKNRtoMJQPoa60qKQssh1w3JdUOaoyB5NbN9KYlLwWUl6P9E8ZR0sZPXK4bPLRmYysxAK4nSkiZEiIgoQcpgtCDl+njeVUAy6eNhU6MVeV170HHenC03Bcl7fMK+vo+Nrv7FjeNqjQnAEhLH+iObNaAJJahIE2rDkJrMKMUvPNuroSyU6ZQPvL06P6d3NxIOhFJjTIiQIYgAhEYLTSjAFYI6SzGkZMr0yKghR/72z2j2H8hfW/zU+Wa1cZTn4gjQJgShwUg8ZVGDov3QQYzc9V6j37hskN6vz4XJS15aUB2RuLbCMxqXkMC2CKNR6hyHRJs8RixeGLlR65GNGbOnP7mid/H4/TGlCRwLY9mEQlIvBDWWxaxli/uKos7ebUEABqxb1T+/Z3fiShFRUTAOcWHx8ORJ21tMGPP1bY9Ef8bnwKFmr0+ZEcv8rRY/FGT06Bybtn9Xi398sDu5cVuXpS3vNavaPeh7ew4U/GsT5N4Fr4yqeG3TAP6363cYagVY76cDXQAAAABJRU5ErkJggg=="};
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  var uid = 0;

  function glyph(name) {
    var G = {
      phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"></path>',
      mail: '<rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 7-10 6L2 7"></path>',
      user: '<circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path>',
      users: '<circle cx="9" cy="8" r="4"></circle><path d="M2 21a7 7 0 0 1 14 0M16 3.1a4 4 0 0 1 0 7.8M22 21a7 7 0 0 0-5-6.7"></path>',
      tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"></path><circle cx="7.5" cy="7.5" r="1.2"></circle>',
      key: '<circle cx="7.5" cy="15.5" r="5.5"></circle><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"></path>',
      calendar: '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path>',
      clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
      building: '<rect x="4" y="2" width="16" height="20" rx="2"></rect><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"></path>',
      briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"></rect><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"></path>',
      coins: '<circle cx="8" cy="8" r="6"></circle><path d="M18.1 10.4A6 6 0 1 1 10.3 18M7 6h1v4M16.7 13.9l.7.7-2.8 2.8"></path>',
      file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"></path><path d="M14 2v6h6"></path>',
      star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"></path>',
      home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"></path>',
      pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0"></path><circle cx="12" cy="10" r="3"></circle>',
      check: '<path d="M20 6 9 17l-5-5"></path>',
      euro: '<path d="M4 10h12M4 14h9M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"></path>'
    };
    var inner = G[name] ? G[name] : name === "south" ? '<circle cx="12" cy="12" r="4.25"></circle><path d="M12 1.4v2.3M12 20.3v2.3M1.4 12h2.3m16.6 0h2.3M4.5 4.5l1.6 1.6m11.8 11.8 1.6 1.6m0-15-1.6 1.6M6.1 17.9l-1.6 1.6"></path>' :
      name === "pause" ? '<path fill="currentColor" stroke="none" d="M5 3.5h5v17H5zm9 0h5v17h-5z"></path>' :
      name === "play" ? '<path fill="currentColor" d="M6 4v16l13-8z"></path>' :
      name === "left" ? '<path d="m15.5 5-7 7 7 7"></path>' : '<path d="m8.5 5 7 7-7 7"></path>';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  }

  /* CornerRibbon от картата */
  function ribbon(label) {
    var id = "nd-fold-L" + (++uid).toString(36);
    var paint = function (n) { return "url(#" + id + n + ")"; };
    var big = label.length > 11, x = big ? 120 : 80, y = big ? 78 : 64;
    var angle = -Math.atan2(y, x) * 180 / Math.PI, length = Math.hypot(x, y);
    var coords = "translate(" + x / 2 + " " + y / 2 + ") rotate(" + angle + ")";
    var shape = big
      ? "M-6 69.8 Q-6 66.4 -2.6 64.19 L101.9 -3.735 Q105.38 -6 109.2 -6 H144 Q148.8 -6 150.7 -4.455 L-4.5 96.425 Q-6 95 -6 91.8Z"
      : "M-6 55.8 Q-6 52.15 -3 49.75 L63.75 -3.65 Q66.7 -6 70.7 -6 H101.7 Q105.2 -6 106.65 -4.67 L-4.5 84.25 Q-6 83 -6 79.4Z";
    var font = big ? Math.min(14.9, 253 / label.length) : Math.min(16.05, 148 / label.length);
    return '<svg class="ndp-ribbon" viewBox="0 0 165 110" aria-hidden="true" focusable="false"><defs>' +
      '<clipPath id="' + id + 'cut"><path d="' + shape + '"></path></clipPath>' +
      '<linearGradient id="' + id + 'fold" x1="0%" x2="95%" y1="0%" y2="100%"><stop stop-color="#f4e3d3"></stop><stop offset=".34" stop-color="#aa8d7b"></stop><stop offset=".65" stop-color="#715348"></stop><stop offset="1" stop-color="#392022"></stop></linearGradient>' +
      '<linearGradient id="' + id + 'silk" x1="0%" x2="100%" y1="0%" y2="13%"><stop stop-color="#a87a3e"></stop><stop offset=".07" stop-color="#e2b86e"></stop><stop offset=".18" stop-color="#fff0c8"></stop><stop offset=".36" stop-color="#f6c373"></stop><stop offset=".54" stop-color="#ffe6ad"></stop><stop offset=".72" stop-color="#e9b865"></stop><stop offset=".84" stop-color="#fff1cf"></stop><stop offset="1" stop-color="#9c7038"></stop></linearGradient><linearGradient id="' + id + 'glint" gradientUnits="userSpaceOnUse" x1="-40" y1="0" x2="40" y2="0"><stop stop-color="#fff" stop-opacity="0"></stop><stop offset=".42" stop-color="#8c2e10" stop-opacity=".14"></stop><stop offset=".5" stop-color="#fff" stop-opacity=".95"></stop><stop offset=".58" stop-color="#8c2e10" stop-opacity=".14"></stop><stop offset="1" stop-color="#fff" stop-opacity="0"></stop><animateTransform attributeName="gradientTransform" type="translate" values="-220 0;220 0" dur="2.45s" repeatCount="indefinite"></animateTransform></linearGradient>' +
      '<linearGradient id="' + id + 'relief" x2="0%" y2="100%"><stop stop-color="#977560" stop-opacity=".56"></stop><stop offset=".09" stop-color="#fff" stop-opacity=".6"></stop><stop offset=".39" stop-color="white" stop-opacity=".05"></stop><stop offset=".83" stop-color="#986f4f" stop-opacity=".065"></stop><stop offset=".95" stop-color="#fff8eb" stop-opacity=".95"></stop><stop offset="1" stop-color="#8b705a" stop-opacity=".86"></stop></linearGradient>' +
      '<linearGradient id="' + id + 'side" gradientUnits="userSpaceOnUse" x1="-6" y1="0" x2="8" y2="0"><stop stop-color="#8a6332"></stop><stop offset=".19" stop-color="#e6c487"></stop><stop offset=".39" stop-color="#fff3d6"></stop><stop offset=".58" stop-color="#fff3d6" stop-opacity=".38"></stop><stop offset="1" stop-color="#fff" stop-opacity="0"></stop></linearGradient>' +
      '<linearGradient id="' + id + 'top" gradientUnits="userSpaceOnUse" x1="0" y1="-6" x2="0" y2="9"><stop stop-color="#9c7440"></stop><stop offset=".16" stop-color="#f1d79f"></stop><stop offset=".29" stop-color="#fff3d6"></stop><stop offset=".51" stop-color="#fff3d6" stop-opacity=".53"></stop><stop offset="1" stop-color="#fff" stop-opacity="0"></stop></linearGradient>' +
      '<linearGradient id="' + id + 'thread"><stop stop-color="#947249"></stop><stop offset=".24" stop-color="#ecd4a0"></stop><stop offset=".43" stop-color="#c49760"></stop><stop offset=".72" stop-color="#ffe4ae"></stop><stop offset="1" stop-color="#a1784e"></stop></linearGradient>' +
      "</defs>" +
      '<g fill="' + paint("fold") + '"><path d="M-6 -5 H0 V6 Q-6 5.2 -6 -2 Z" transform="translate(0 ' + (big ? 96.2 : 84) + ')"></path><path d="M-6 -6 H-2 Q5 -6 6 0 H-6Z" transform="translate(' + (big ? 148 : 104) + ' 0)"></path></g>' +
      '<path d="' + shape + '" fill="#f3cf86"></path>' +
      '<g clip-path="' + paint("cut") + '"><g transform="' + coords + '">' +
      '<rect x="' + (-length * .69) + '" y="-13.3" width="' + (length * 1.38) + '" height="26.6" fill="' + paint("silk") + '"></rect>' +
      '<rect x="-110" y="-13" width="220" height="26" fill="' + paint("relief") + '"></rect>' +
      '<rect class="ndp-glint" x="-110" y="-13.3" width="220" height="26.6" fill="' + paint("glint") + '"></rect>' +
      '<path d="M-110 -10.95H110 M-110 10.95H110" stroke="' + paint("thread") + '" stroke-width=".52" fill="none"></path></g>' +
      '<rect x="-6" y="0" width="14" height="110" fill="' + paint("side") + '"></rect>' +
      '<rect x="0" y="-6" width="165" height="15" fill="' + paint("top") + '"></rect></g>' +
      '<path d="' + shape + '" fill="none" stroke="#fff9ee" stroke-opacity=".76" stroke-width=".44"></path>' +
      '<text class="ndp-type" text-anchor="middle" x="0" y="' + (font * .337) + '" font-size="' + font + '" transform="' + coords + '">' + esc(label) + "</text></svg>";
  }

  function frameHtml(p, current, cls, direction) {
    return '<div data-photo="' + esc(p.id) + '" class="ndp-frame ' + (current ? "is-front" : "is-back") + (cls || "") + '" style="--focus:' + (p.focus == null ? 50 : p.focus) + "%;--entry:" + (direction * 24) + 'px" aria-hidden="' + !current + '">' +
      '<img class="ndp-image" draggable="false" alt="' + esc(p.title || "") + '" decoding="async" loading="lazy"' + (p.url ? ' src="' + esc(p.url) + '"' : "") + "></div>";
  }

  /* Записът: {id, title, location, label, price, num, facts:[{icon,text}], photos:[{id,path|url,title,focus}], favorite, variant} */
  function html(r) {
    var photos = r.photos || [], gallery = photos.length > 1;
    var label = r.label || "";
    var facts = (r.facts || []).filter(function (f) { return f && f.text; }).slice(0, 4);
    return '<article class="ndp-card ' + esc(r.variant || "shumen") + '" data-id="' + esc(r.id) + '" data-n="' + photos.length + '" tabindex="0" aria-label="' + esc((r.location ? r.location + " — " : "") + r.title + (label ? ". " + label : "")) + '">' +
      '<div class="ndp-card-main"><div class="ndp-card-art">' + (photos.length ? frameHtml(photos[0], true, "", 0) : "") + "</div>" +
      '<span class="ndp-card-shade" aria-hidden="true"></span>' +
      '<div class="ndp-card-copy"><h2>' + esc(r.title) + "</h2>" +
      (r.location ? '<p class="ndp-place"><img src="' + ICONS["summary-location"] + '" alt=""/>' + esc(r.location) + "</p>" : "") +
      (r.price ? '<strong class="ndp-card-price">' + esc(r.price) + "</strong>" : "") +
      (facts.length ? '<div class="ndp-card-facts">' + facts.map(function (f) {
        return "<span>" + (ICONS[f.icon] ? '<img src="' + ICONS[f.icon] + '" alt=""/>' : glyph(f.icon || "south")) + esc(f.text) + "</span>";
      }).join("") + "</div>" : "") + "</div>" +
      (gallery ? '<div class="ndp-track" role="group" aria-label="Галерия"><button type="button" class="ndp-zone prev" aria-label="Предишна снимка">' + glyph("left") + '</button><button type="button" class="ndp-zone next" aria-label="Следваща снимка">' + glyph("right") + "</button></div>" : "") +
      (photos.length ? '<button type="button" class="ndp-card-open" aria-label="Покажи цялата снимка в картата" title="Покажи цялата снимка в картата" aria-pressed="false">' + glyph("right") + "</button>" : "") +
      "</div>" + (label ? ribbon(label) : "") +
      (r.num != null && r.num !== "" ? '<span class="ndp-status-pill ndp-num">#' + esc(r.num) + "</span>" : "") +
      (gallery ? '<button type="button" class="ndp-auto" title="Пауза" aria-label="Пауза на слайдшоуто. Снимка 1 от ' + photos.length + '"><span>' + glyph("pause") + "<b>1</b><i>/</i>" + photos.length + "</span></button>" : "") +
      (r.favorite === null ? "" : '<button type="button" class="ndp-favorite' + (r.favorite ? " on" : "") + '" aria-pressed="' + !!r.favorite + '" aria-label="' + (r.favorite ? "Премахни от любими: " : "Добави в любими: ") + esc(r.title) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5C9.4 18.4 3 14.2 3 8.6 3 3.2 8.8 2.1 12 6.5 15.2 2.1 21 3.2 21 8.6c0 5.6-6.4 9.8-9 11.9Z"></path></svg></button>') +
      "</article>";
  }

  function defs() {
    if (document.getElementById("nd-photo-hd")) return;
    var d = document.createElement("div");
    d.innerHTML = '<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs><filter id="nd-photo-hd" color-interpolation-filters="sRGB" x="0%" y="0%" width="100%" height="100%"><feConvolveMatrix order="3" kernelMatrix="0 -4 0 -4 116 -4 0 -4 0" divisor="100" edgeMode="duplicate" preserveAlpha="true"/></filter></defs></svg>';
    document.body.appendChild(d.firstChild);
  }

  /* useGallery + PropertyCard, без React */
  function Card(el, rec, cfg) {
    var photos = rec.photos || [], count = photos.length, gallery = count > 1;
    var st = { n: 0, last: -1, direction: 0, serial: 0 }, playing = gallery, held = false, visible = false, active = false, fit = false;
    var desired = 0, serial = 0, gesture = null, autoT = 0, lastT = 0;
    var art = el.querySelector(".ndp-card-art"), auto = el.querySelector(".ndp-auto"), self = this;
    function url(p) { return p.url || (cfg.resolve && p.path ? cfg.resolve(p.path) : "") || ""; }
    function ready(paths) { return cfg.ensure ? Promise.resolve(cfg.ensure(paths)).catch(function () {}) : Promise.resolve(); }
    function paint() {
      var keep = {}, nodes = [];
      if (st.last >= 0) nodes.push([st.last, false]);
      nodes.push([st.n, true]);
      [].slice.call(art.children).forEach(function (f) { keep[f.getAttribute("data-photo")] = f; });
      var want = nodes.map(function (x) { return photos[x[0]].id; });
      Object.keys(keep).forEach(function (k) { if (want.indexOf(k) < 0) keep[k].remove(); });
      nodes.forEach(function (x) {
        var p = photos[x[0]], cur = x[1], f = keep[p.id];
        var cls = cur && st.last >= 0 ? (st.direction ? " is-hand" : " is-auto") : "";
        if (!f) { var t = document.createElement("div"); t.innerHTML = frameHtml({ id: p.id, title: p.title, focus: p.focus, url: url(p) }, cur, cls, st.direction); f = t.firstChild; }
        else { f.className = "ndp-frame " + (cur ? "is-front" : "is-back") + (st.last >= 0 && f.classList.contains("is-front") && cur ? (f.className.match(/ is-(hand|auto)/) || [""])[0] : cls); f.setAttribute("aria-hidden", String(!cur)); f.style.setProperty("--entry", st.direction * 24 + "px"); }
        var fi = f.querySelector(".ndp-fit-image");
        if (cur && fit && !fi) { fi = document.createElement("img"); fi.className = "ndp-fit-image"; fi.draggable = false; fi.alt = ""; fi.src = url(p); f.appendChild(fi); }
        if ((!cur || !fit) && fi) fi.remove();
        if (f.parentNode !== art) art.appendChild(f); /* преместен възел пуска преливането отначало = мигане */
      });
      if (auto) {
        var w = photos[st.n];
        auto.title = playing ? "Пауза" : "Продължи";
        auto.setAttribute("aria-label", (playing ? "Пауза на слайдшоуто" : "Пусни слайдшоуто") + ". Снимка " + (st.n + 1) + " от " + count + ". " + (w.title || ""));
        auto.innerHTML = "<span>" + glyph(playing ? "pause" : "play") + "<b>" + (st.n + 1) + "</b><i>/</i>" + count + "</span>";
      }
      el.classList.toggle("fit", fit); el.classList.toggle("moving", held);
    }
    function move(dir, isAuto) {
      if (!gallery) return;
      var target = (desired + dir + count) % count;
      desired = target;
      var token = ++serial;
      ready([photos[target].path].filter(Boolean)).then(function () {
        if (token !== serial) return;
        var pic = new Image(); pic.src = url(photos[target]);
        var commit = function () {
          if (token !== serial) return;
          st = { n: target, last: st.n === target ? -1 : st.n, direction: isAuto ? 0 : dir, serial: token };
          paint(); afterFrame();
        };
        if (pic.complete && pic.naturalWidth) commit(); else pic.decode().then(commit, function () { if (pic.naturalWidth) commit(); });
      });
    }
    function afterFrame() {
      clearTimeout(lastT);
      if (st.last >= 0) { var s = st.serial; lastT = setTimeout(function () { if (st.serial === s) { st.last = -1; paint(); } }, st.direction ? 850 : 2000); }
      preload(); schedule();
    }
    function schedule() {
      clearTimeout(autoT);
      if (!playing || held || !visible || !active || !gallery) return;
      autoT = setTimeout(function () { move(1, true); }, 4500);
    }
    function preload() {
      if (!gallery || !visible) return;
      var near = [1, -1].map(function (o) { return photos[(st.n + count + o) % count]; });
      ready(near.map(function (p) { return p.path; }).filter(Boolean)).then(function () { near.forEach(function (p) { var i = new Image(); i.src = url(p); i.decode().catch(function () {}); }); });
    }
    this.visible = function (v) {
      var was = visible; visible = v && !document.hidden;
      if (visible && !was) {
        var front = art.querySelector(".ndp-frame.is-front .ndp-image"), p = photos[st.n];
        if (front && p && !front.getAttribute("src")) ready([p.path].filter(Boolean)).then(function () { var u = url(p); if (u) front.src = u; else el.classList.add("ndp-nophoto"); });
        preload();
      }
      schedule();
    };
    /* само текущата карта сменя снимките и блести (виж pick) */
    this.active = function (v) { if (active === v) return; active = v; el.classList.toggle("ndp-active", v); schedule(); };
    /* Разгъване: под картата се показват раздели (параметри, цени, документи, описание) и бутон за пълната карта. */
    var more = null;
    function act(e) {
      if (!cfg.panel) { if (cfg.open) cfg.open(rec.id, el, e); return; }
      toggle();
    }
    function toggle(force) {
      var on = force != null ? force : !more;
      var wrapEl = el.closest(".ndw");
      if (!on) { if (more) { if (more.remove) more.remove(); more = null; } el.classList.remove("ndp-expanded"); el.setAttribute("aria-expanded", "false"); unfloat(wrapEl); if (fit) { fit = false; paint(); } return; }
      var host = el.parentElement; if (!host) return;
      [].forEach.call(document.querySelectorAll("article.ndp-card.ndp-expanded"), function (o) { if (o !== el && o._ndCard) o._ndCard.collapse(); });
      if (!cfg.panel) { el.classList.add("ndp-expanded"); el.setAttribute("aria-expanded", "true"); more = true; if (!fit) { fit = true; paint(); } float(wrapEl, el); return; }
      var data = cfg.panel(rec.id) || {}, tabs = (data.tabs || []).filter(function (t) { return t && (t.rows && t.rows.length || t.text || t.docs); });
      more = document.createElement("div"); more.className = "ndp-more"; more.setAttribute("role", "region"); more.setAttribute("aria-label", "Информация: " + rec.title);
      var body = function (t) {
        if (t.text) return '<p class="ndp-more-text">' + esc(t.text) + "</p>";
        if (t.docs) return t.docs.length ? '<div class="ndp-more-docs">' + t.docs.map(function (d, i) { return '<button type="button" class="ndp-doc" data-doc="' + i + '">' + glyph("file") + "<span>" + esc(d.name) + "</span>" + (d.meta ? "<small>" + esc(d.meta) + "</small>" : "") + "</button>"; }).join("") + "</div>" : '<p class="ndp-more-empty">Няма качени документи</p>';
        return '<dl class="ndp-more-rows">' + t.rows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd></div>"; }).join("") + "</dl>";
      };
      /* отляво: прелято бордо с фоновата снимка (раздели + бутон); отдясно: бял фон с данните */
      more.innerHTML = '<div class="ndp-more-side">' +
        (tabs.length ? '<div class="ndp-more-tabs" role="tablist">' + tabs.map(function (t, i) { return '<button type="button" role="tab" data-tab="' + i + '" aria-selected="' + (i === 0) + '"' + (i === 0 ? ' class="on"' : "") + ">" + esc(t.label) + "</button>"; }).join("") + "</div>" : "") +
        (cfg.open ? '<button type="button" class="ndp-more-open">' + esc(data.openLabel || "Отвори пълната карта") + glyph("right") + "</button>" : "") + "</div>" +
        '<div class="ndp-more-body">' + (tabs[0] ? body(tabs[0]) : '<p class="ndp-more-empty">Няма допълнителна информация</p>') + "</div>";
      more.addEventListener("click", function (e) {
        e.stopPropagation();
        var tb = e.target.closest("[data-tab]"), dc = e.target.closest("[data-doc]");
        if (tb) { var i = +tb.getAttribute("data-tab"); [].forEach.call(more.querySelectorAll("[data-tab]"), function (b) { var o = b === tb; b.classList.toggle("on", o); b.setAttribute("aria-selected", String(o)); }); more.querySelector(".ndp-more-body").innerHTML = body(tabs[i]); cur = tabs[i]; return; }
        if (dc && cfg.doc && cur && cur.docs) { cfg.doc(rec.id, cur.docs[+dc.getAttribute("data-doc")], e); return; }
        if (e.target.closest(".ndp-more-open")) cfg.open(rec.id, el, e);
      });
      var cur = tabs[0];
      /* Цялата карта се разгръща: широка (настрани), цялата снимка (надолу), информацията – в червеното поле */
      var copyEl = el.querySelector(".ndp-card-copy");
      (copyEl || el).appendChild(more);
      el.classList.add("ndp-expanded"); el.setAttribute("aria-expanded", "true");
      if (!fit) { fit = true; paint(); }
      float(wrapEl, el);
    }
    this.collapse = function () { toggle(false); };
    this.key = function (e) { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); move(e.key === "ArrowRight" ? 1 : -1); } };
    this.stop = function () { clearTimeout(autoT); clearTimeout(lastT); };
    var track = el.querySelector(".ndp-track");
    if (track) {
      track.addEventListener("pointerdown", function (e) {
        if (!e.isPrimary || e.button !== 0 || !gallery) return;
        var box = track.getBoundingClientRect();
        gesture = { x: e.clientX, y: e.clientY, id: e.pointerId, rtl: e.clientX - box.left < box.width / 2 };
        if (track.setPointerCapture) track.setPointerCapture(e.pointerId);
        held = true; el.classList.add("moving"); clearTimeout(autoT);
      });
      track.addEventListener("pointermove", function (e) {
        var g = gesture; if (!g || g.id !== e.pointerId) return;
        var dx = e.clientX - g.x, dy = e.clientY - g.y;
        if (Math.abs(dx) > Math.abs(dy) * 1.2 && Math.abs(dx) > 5) el.style.setProperty("--shift", Math.max(-18, Math.min(18, dx * .14)) + "px");
      });
      var finish = function (e, cancel) {
        var g = gesture; if (!g || g.id !== e.pointerId) return;
        gesture = null; el.style.removeProperty("--shift"); held = false; el.classList.remove("moving");
        schedule();
        if (cancel) return;
        var dx = e.clientX - g.x, dy = e.clientY - g.y;
        if (Math.abs(dx) > 25 && Math.abs(dx) > 1.18 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
        else if (Math.abs(dx) < 9 && Math.abs(dy) < 9) {
          /* В CRM: докосване върху текста (заглавие, цена, данни) отваря имота; върху снимката сменя снимката, както във файла. */
          var copy = el.querySelector(".ndp-card-copy"), top = copy ? copy.getBoundingClientRect().top : Infinity;
          if ((cfg.open || cfg.panel) && e.clientY >= top) act(e); else move(g.rtl ? -1 : 1);
        }
      };
      track.addEventListener("pointerup", function (e) { finish(e); });
      track.addEventListener("pointercancel", function (e) { finish(e, true); });
      track.addEventListener("lostpointercapture", function (e) { finish(e, true); });
      [].forEach.call(track.querySelectorAll(".ndp-zone"), function (b) {
        b.addEventListener("click", function (e) { e.stopPropagation(); if (e.detail === 0) move(b.classList.contains("prev") ? -1 : 1); });
      });
    }
    var open = el.querySelector(".ndp-card-open");
    if (open) {
      open.title = cfg.open && !cfg.panel ? "Отвори картата" : "Разгъни картата";
      open.setAttribute("aria-label", open.title);
      if (cfg.open && !cfg.panel) open.removeAttribute("aria-pressed");
      open.addEventListener("click", function (e) {
        e.stopPropagation();
        if (cfg.open && !cfg.panel) { act(e); return; }
        toggle();
        open.title = more ? "Свий картата" : "Разгъни картата";
        open.setAttribute("aria-label", open.title);
        open.setAttribute("aria-pressed", String(!!more));
      });
    }
    if (auto) auto.addEventListener("click", function (e) { e.stopPropagation(); playing = !playing; paint(); schedule(); });
    var fav = el.querySelector(".ndp-favorite");
    if (fav) fav.addEventListener("click", function (e) {
      e.stopPropagation();
      var on = !fav.classList.contains("on");
      fav.classList.toggle("on", on); fav.setAttribute("aria-pressed", String(on));
      fav.setAttribute("aria-label", (on ? "Премахни от любими: " : "Добави в любими: ") + rec.title);
      if (cfg.favorite) cfg.favorite(rec.id, on, el);
    });
    el.addEventListener("click", function (e) {
      if (e.target.closest(".ndp-track,.ndp-card-open,.ndp-auto,.ndp-favorite")) return;
      act(e);
    });
    el.addEventListener("keydown", function (e) {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(e); }
      else self.key(e);
    });
  }

  /* Разгъната карта: излиза над решетката – на цялата ѝ ширина, разтяга се нагоре и надолу около мястото си.
     Мястото ѝ в решетката се пази, другите карти не се местят. На тесен екран (една колона) расте надолу. */
  function float(wrap, card) {
    if (!wrap) return;
    var box = wrap.querySelector(".ndp") || card, grid = wrap.parentElement;
    var w0 = wrap.getBoundingClientRect(), g = grid ? grid.getBoundingClientRect() : w0;
    wrap.classList.add("ndw-open");
    if (!grid || g.width < w0.width * 1.45) return;
    var k = parseFloat(box.style.zoom) || 1; /* .ndp отменя мащаба: стойностите са в екранни пиксели */
    wrap.style.minHeight = (w0.height * k) + "px";
    wrap.classList.add("ndw-float");
    box.style.left = "0px"; box.style.top = "0px"; box.style.width = w0.width + "px";
    var x = g.left - w0.left, H = box.getBoundingClientRect().height;
    var top = (w0.height - H) / 2, minTop = g.top - w0.top;
    if (top < minTop) top = minTop;
    void box.offsetWidth;
    box.classList.add("ndp-float-go");
    box.style.left = x + "px"; box.style.top = top + "px"; box.style.width = g.width + "px";
    setTimeout(function () {
      var r = box.getBoundingClientRect(), vh = innerHeight;
      if (r.top < 8 || r.bottom > vh - 8) box.scrollIntoView({ behavior: "smooth", block: r.height > vh ? "start" : "center" });
    }, 380);
    if (!float.esc) {
      float.esc = 1;
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") [].forEach.call(document.querySelectorAll("article.ndp-card.ndp-expanded"), function (o) { if (o._ndCard) o._ndCard.collapse(); }); });
      document.addEventListener("click", function (e) {
        if (e.target.closest && e.target.closest(".ndw-float")) return;
        [].forEach.call(document.querySelectorAll(".ndw-float article.ndp-card.ndp-expanded"), function (o) { if (o._ndCard) o._ndCard.collapse(); });
      }, true);
    }
  }
  function unfloat(wrap) {
    if (!wrap) return;
    var box = wrap.querySelector(".ndp");
    wrap.classList.remove("ndw-open", "ndw-float"); wrap.style.minHeight = "";
    if (box) { box.classList.remove("ndp-float-go"); box.style.left = box.style.top = box.style.width = ""; }
  }

  /* CRM платното е с мащаб (zoom). Обвивката .ndp го отменя, за да е картата в истински пиксели – както във файла. */
  // Read each shared ancestor once, before writing any zoom values.
  function unzoomAll(cards) {
    var cache = new Map();
    function scale(el) {
      if (!el || el === document.documentElement) return 1;
      if (!cache.has(el)) cache.set(el, (parseFloat(getComputedStyle(el).zoom) || 1) * scale(el.parentElement));
      return cache.get(el);
    }
    var changes = [];
    cards.forEach(function (el) {
      var wrap = el.parentElement;
      if (!wrap || !wrap.classList.contains("ndp")) return;
      var z = scale(wrap.parentElement);
      changes.push([wrap, Math.abs(z - 1) > .001 ? String(1 / z) : ""]);
    });
    changes.forEach(function (item) { if (item[0].style.zoom !== item[1]) item[0].style.zoom = item[1]; });
  }
  var zt = 0;
  window.addEventListener("resize", function () {
    clearTimeout(zt);
    zt = setTimeout(function () { unzoomAll(live.map(function (c) { return c.el; }).filter(function (e) { return e.isConnected; })); }, 120);
  });
  /* Фонът от файла на картата (вечерната снимка) под картите – на всяка страница с карти. */
  var bgDone = 0;
  function pageBg() {
    if (bgDone) return; bgDone = 1;
    var st = document.getElementById("stage"), cv = document.getElementById("canvas");
    if (!st || !cv) return;
    /* като във файла: снимката стои неподвижно зад страницата (fixed), не се разтяга по височината ѝ */
    var bg = document.createElement("div");
    bg.className = "ndp-page-bg"; bg.setAttribute("aria-hidden", "true");
    bg.style.cssText = "position:fixed;inset:0;z-index:-1;pointer-events:none;background:linear-gradient(165deg,#240a1d79,#1c101d55 43%,#160e1bc4),#211719 url(assets/nd-card-bg.webp) center / cover no-repeat";
    document.body.insertBefore(bg, document.body.firstChild);
    [document.body, st, cv].forEach(function (el) { el.style.setProperty("background", "transparent", "important"); });
    document.documentElement.classList.add("nd-cardbg");
  }
  var live = [], hover = null, pickT = 0;
  /* Текущата карта: разгънатата, после тази под мишката, иначе най-близката до средата на екрана. */
  function pick(touched) {
    var best = null, min = Infinity, mid = window.innerHeight / 2;
    live.forEach(function (c) {
      if (!c.el.isConnected || !c.seen) return;
      var b = c.el.getBoundingClientRect(), d;
      if (!b.height || b.bottom <= 0 || b.top >= window.innerHeight) return;
      d = Math.abs((b.top + b.bottom) / 2 - mid) + Math.max(0, b.left) / 1000;
      if (c.el === touched || c.el === hover) d = -1;
      if (c.el.classList.contains("ndp-expanded")) d = -2;
      if (d < min) { min = d; best = c; }
    });
    live.forEach(function (c) { c.card.active(c === best); });
  }
  function pickSoon() { if (!pickT) pickT = requestAnimationFrame(function () { pickT = 0; pick(); }); }
  document.addEventListener("scroll", pickSoon, { passive: true, capture: true });
  window.addEventListener("resize", pickSoon);
  function watch(el) {
    el.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") { hover = el; pick(); } });
    el.addEventListener("pointerleave", function () { if (hover === el) { hover = null; pickSoon(); } });
    el.addEventListener("pointerdown", function () { pick(el); });
  }
  function cleanup(container) {
    if (container._ndBatch) { container._ndBatch.disconnect(); container._ndBatch = null; }
    if (container._ndObserver) { container._ndObserver.disconnect(); container._ndObserver = null; }
    live = live.filter(function (c) {
      if (c.el.isConnected && !container.contains(c.el)) return true;
      c.observer?.unobserve(c.el);
      c.card.stop();
      if (hover === c.el) hover = null;
      delete c.el._ndCard;
      return false;
    });
  }
  function mount(container, records, cfg, nodes) {
    pageBg();
    defs(); cfg = cfg || {};
    if (!nodes) live = live.filter(function (c) {
      if (c.el.isConnected) return true;
      c.observer?.unobserve(c.el);
      c.card.stop();
      return false;
    });
    var byId = Object.create(null); (records || []).forEach(function (r) { byId[String(r.id)] = r; });
    if (!container._ndErr) {
      container._ndErr = 1;
      /* снимка, която не се зарежда: не показваме счупена икона и име, остава сатенът на картата */
      container.addEventListener("error", function (e) {
        var t = e.target;
        if (t && t.classList && (t.classList.contains("ndp-image") || t.classList.contains("ndp-fit-image"))) { t.removeAttribute("src"); var c = t.closest(".ndp-card"); if (c && !c.querySelector(".ndp-image[src]")) c.classList.add("ndp-nophoto"); }
      }, true);
    }
    var io = container._ndObserver || (typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(function (es) {
      es.forEach(function (en) { var c = en.target._ndCard; if (c) { c.entry.seen = en.isIntersecting; c.visible(en.isIntersecting); } });
      pickSoon();
    }, { rootMargin: "200px 0px" }) : null);
    container._ndObserver = io;
    var elements = nodes || Array.from(container.querySelectorAll("article.ndp-card"));
    if (!nodes && cfg.unzoom !== false) unzoomAll(elements);
    elements.forEach(function (el) {
      if (el._ndCard) return;
      var rec = byId[el.getAttribute("data-id")]; if (!rec) return;
      var card = new Card(el, rec, cfg); el._ndCard = card; card.entry = { el: el, card: card, seen: !io, observer: io }; live.push(card.entry); watch(el);
      if (io) io.observe(el); else card.visible(true);
    });
    pickSoon();
  }
  document.addEventListener("visibilitychange", function () { live.forEach(function (c) { c.card.visible(c.seen && c.el.isConnected); }); });

  function wrap(r, cls) { return '<div class="ndw' + (cls ? " " + cls : "") + '"><div class="ndp">' + html(r) + "</div></div>"; }
  // One independent cursor per group. Search and sorting always operate on the full list.
  function batches(container, record, cfg) {
    cleanup(container);
    var groups = [], first = [];
    var io = container._ndBatch = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) next(e.target, false); });
      }, {rootMargin:"600px 0px"});
    function part(group, rows) {
      var items = group.list.slice(group.start, group.start + 6).map(record);
      group.start += items.length;
      rows.push.apply(rows, items);
      return items.map(function (r) { return wrap(r); }).join("");
    }
    function next(button, keyboard) {
      if (!container.contains(button) || !button.isConnected) return;
      if (io) io.unobserve(button);
      var group = groups[Number(button.dataset.ndMore)], rows = [];
      var template = document.createElement("template");
      template.innerHTML = part(group, rows);
      var cards = Array.from(template.content.querySelectorAll("article.ndp-card"));
      // Siblings in the same grid already have the correct scale for this viewport.
      var zoom = button.previousElementSibling?.querySelector(".ndp")?.style.zoom || "";
      cards.forEach(function (el) { el.parentElement.style.zoom = zoom; });
      button.before(template.content);
      mount(container, rows, cfg, cards);
      if (keyboard && cards[0]) cards[0].focus();
      if (group.start >= group.list.length) button.remove();
      else if (io) io.observe(button);
    }
    return {
      html: function (list) {
        var group = {list:list,start:0}, content = part(group, first);
        if (group.start === list.length) return content;
        var index = groups.push(group) - 1;
        return content + '<button type="button" class="nd-list-more" data-nd-more="' + index + '">Покажи още</button>';
      },
      mount: function () {
        mount(container, first, cfg);
        container.querySelectorAll("[data-nd-more]").forEach(function (button) {
          button.addEventListener("click", function () { next(button, true); });
          if (io) io.observe(button);
        });
      }
    };
  }
  window.NDListingCard = { html: html, wrap: wrap, mount: mount, batches: batches, cleanup: cleanup, icons: ICONS };
})();
