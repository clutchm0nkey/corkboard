// The drawn stickers. Each is flat colour with light and dark laid over it, so any colour works.
// `hold` is where a string ties on, as a share of the width and height.
const s = (w, h, name, color, draw, more = {}) => ({ w, h, name, color, svg: c => `<svg viewBox="0 0 ${w} ${h}">${draw(c)}</svg>`, ...more });
const dark = (d, o = .22) => `<path d="${d}" fill="#000" opacity="${o}"/>`;
const light = (d, o = .45) => `<path d="${d}" fill="#fff" opacity="${o}"/>`;

export const DRAWN = {
  pin: s(40, 58, 'Push pin', '#e8483f', c => `<path d="M19 34h2.4l-1 22z" fill="#8d949b"/><path d="M19 34h1.2l.2 22z" fill="#dfe4e8"/>
    <ellipse cx="20" cy="32" rx="14" ry="5.5" fill="${c}"/><ellipse cx="20" cy="32" rx="14" ry="5.5" fill="#000" opacity=".28"/><ellipse cx="20" cy="30" rx="14" ry="5.5" fill="${c}"/>
    <path d="M14 11 12.6 29q7.4 4 14.8 0L26 11z" fill="${c}"/>${dark('M22 11h4l1.4 18q-2 1.2-4.4 1.6z')}${light('M15.6 13h2.2L16.6 29l-2-.5z')}
    <ellipse cx="20" cy="10" rx="11" ry="5" fill="${c}"/><ellipse cx="20" cy="10" rx="11" ry="5" fill="#000" opacity=".16"/><ellipse cx="20" cy="8" rx="11" ry="5" fill="${c}"/><ellipse cx="17" cy="7" rx="5" ry="1.9" fill="#fff" opacity=".5"/>`, { hold: [.5, .6], size: .85 }),
  tack: s(36, 36, 'Thumb tack', '#3a86d8', c => `<circle cx="18" cy="18" r="16" fill="${c}"/><circle cx="18" cy="18" r="16" fill="#000" opacity=".22"/><circle cx="17.4" cy="17" r="15" fill="${c}"/><circle cx="17.4" cy="17" r="8.5" fill="#fff" opacity=".18"/><ellipse cx="12.5" cy="10.5" rx="4.4" ry="2.8" transform="rotate(-38 12.5 10.5)" fill="#fff" opacity=".7"/>`, { hold: [.5, .5], size: .85 }),
  clip: s(28, 74, 'Paper clip', '#aab3bb', c => ['#0000003d', c, '#ffffff80'].map((k, i) => `<path d="M8 24v31a6 6 0 0 0 12 0V13a8 8 0 0 0-16 0v45a10 10 0 0 0 20 0V24" fill="none" stroke="${k}" stroke-width="${[4, 3, .9][i]}" stroke-linecap="round" transform="translate(${[.6, 0, -.5][i]} ${[.8, 0, 0][i]})"/>`).join('')),
  binder: s(56, 60, 'Binder clip', '#30363c', c => `<path d="M17 28C15 12 19 4 28 4s13 8 11 24" fill="none" stroke="#7d858c" stroke-width="3.4"/><path d="M16.4 27C14.6 12 19 3.4 28 3.4" fill="none" stroke="#e8ecef" stroke-width="1.1"/><path d="M12 26h32l8 28a3 3 0 0 1-3 4H7a3 3 0 0 1-3-4z" fill="${c}"/>${light('M12 26h32l1.2 4H10.8z', .3)}${dark('M5 51h46l1 3a3 3 0 0 1-3 4H7a3 3 0 0 1-3-4z', .3)}`),
  tape: { w: 130, h: 34, name: 'Tape', color: '#8fc9bd', svg: c => `<div class="tape" style="--c:${c}"></div>`, stretch: true },
  star: s(48, 46, 'Star', '#f6c12f', c => { const d = 'M24 2l6.6 14 15.4 1.8L34.6 28.400l3 15.200L24 36l-13.6 7.6 3-15.200L2 17.8 17.4 16z'; return `<path d="${d}" fill="${c}" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>${light('M24 2 17.4 16 2 17.800l22 8z', .35)}`; }),
  heart: s(48, 44, 'Heart', '#e2507a', c => `<path d="M24 42C8 30 2 22 2 13.500A11.5 11.5 0 0 1 24 9a11.5 11.5 0 0 1 22 4.500C46 22 40 30 24 42z" fill="${c}"/><ellipse cx="12.5" cy="11.5" rx="5" ry="3.2" transform="rotate(-35 12.5 11.5)" fill="#fff" opacity=".6"/>`),
  flower: s(50, 50, 'Flower', '#f08a5d', c => [0, 60, 120, 180, 240, 300].map(a => `<ellipse cx="25" cy="12" rx="8.5" ry="11" fill="${c}" transform="rotate(${a} 25 25)"/>`).join('') + '<circle cx="25" cy="25" r="7.5" fill="#fff" opacity=".85"/><circle cx="25" cy="25" r="5" fill="#f6c12f"/>'),
  tick: s(50, 44, 'Tick', '#3f9e58', c => `<path d="M5 25c4 3 8 8 11 13C22 24 32 12 46 5" fill="none" stroke="${c}" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>`),
  cross: s(44, 44, 'Cross', '#d6362f', c => `<path d="M6 7c10 9 21 19 32 31M38 5C27 15 16 26 7 39" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`),
  arrow: s(84, 44, 'Arrow', '#d6362f', c => `<path d="M4 35C22 14 46 9 76 17M59 5c7 3 13 7 18 12-6 5-11 10-15 18" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`, { size: 1.3 }),
  ring: s(110, 76, 'Marker circle', '#d6362f', c => `<path d="M70 8C38 1 6 14 5 38c-1 22 30 33 58 30 25-3 44-15 42-34C103 14 74 4 42 11" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`, { size: 1.6, stretch: true }),
  question: s(34, 52, 'Question mark', '#d6362f', c => `<path d="M5 14C6 2 29 1 29 15c0 10-12 9-12 20" fill="none" stroke="${c}" stroke-width="6.5" stroke-linecap="round"/><circle cx="17" cy="46" r="4.2" fill="${c}"/>`),
  flag: s(46, 54, 'Flag', '#8b5cc4', c => `<path d="M7 4v48" stroke="#6b4a2f" stroke-width="4" stroke-linecap="round"/><path d="M9 6c12-6 20 6 34 0-4 7-4 13 0 20-14 6-22-6-34 0z" fill="${c}"/>${light('M9 6c5-2.5 9.5-2 14-.500v20C18.5 24 14 23.5 9 26z', .25)}`),
};
export const EMOJI = [...'😀😂🥰😎🤩🥳😴🤔😭😡👍👎👏🙌💪🙏👀🧠💡🔥✨🎉🎈🎁🎂☕🍕🍓🌈🌙🌊🌸🌻🌵🍀🐱🐶🦊🐝🦋🏠🚗🚀🌍📌📎📷🎵🎨📚🏆⏰💰🔑💌✅❌❓❗💯'];
