import { startCluster } from './cluster.js';
import { startLog, startQueue } from './toys.js';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

startCluster({ paused: reducedMotion });
startLog();
startQueue({ paused: reducedMotion });

if (!reducedMotion && matchMedia('(hover: hover)').matches) {
  swellHeading(document.getElementById('name'));
  for (const shot of document.querySelectorAll('.shot')) tilt(shot);
  for (const card of document.querySelectorAll('.card')) spotlight(card);
}

/** Letters get bolder as the pointer comes near, using the font's variable weight. */
function swellHeading(heading) {
  const text = heading.textContent;
  const visual = document.createElement('span');
  visual.ariaHidden = 'true';
  const letters = [...text].map((letter) => {
    const span = document.createElement('span');
    span.textContent = letter;
    return span;
  });
  visual.append(...letters);
  // Screen readers get the whole word instead of separate letters.
  heading.ariaLabel = text;
  heading.replaceChildren(visual);

  document.querySelector('.hero').addEventListener('pointermove', (event) => {
    const boxes = letters.map((letter) => letter.getBoundingClientRect());
    letters.forEach((letter, i) => {
      const { left, top, width, height } = boxes[i];
      const distance = Math.hypot(
        event.clientX - left - width / 2,
        event.clientY - top - height / 2,
      );
      letter.style.fontWeight = 500 + 300 * Math.max(0, 1 - distance / 220);
    });
  });
}

function tilt(element) {
  element.addEventListener('pointermove', (event) => {
    const box = element.getBoundingClientRect();
    element.style.setProperty('--x', ((event.clientX - box.left) / box.width) * 2 - 1);
    element.style.setProperty('--y', ((event.clientY - box.top) / box.height) * 2 - 1);
  });
  element.addEventListener('pointerleave', () => {
    element.style.removeProperty('--x');
    element.style.removeProperty('--y');
  });
}

/** Tells a card where the pointer is, so that its glow can follow. */
function spotlight(card) {
  card.addEventListener('pointermove', (event) => {
    const box = card.getBoundingClientRect();
    card.style.setProperty('--px', `${event.clientX - box.left}px`);
    card.style.setProperty('--py', `${event.clientY - box.top}px`);
  });
}
