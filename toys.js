/** Small interactive explanations of logkv and leasequeue. */

const RECORD_SIZES = [7, 10, 6, 9, 5, 11];

/** logkv: cut the log anywhere, and every complete record before the cut survives. */
export function startLog() {
  const log = document.getElementById('log');
  const cut = document.getElementById('cut');
  const status = document.getElementById('log-status');

  let end = 0;
  const bytes = RECORD_SIZES.flatMap((size) => {
    const start = end;
    end += size;
    return Array.from({ length: size }, (_, i) => {
      const element = document.createElement('span');
      if (i === 0) element.className = 'start';
      log.append(element);
      return { element, position: start + i, recordEnd: start + size };
    });
  });

  const update = () => {
    const length = cut.valueAsNumber;
    let torn = 0;
    for (const { element, position, recordEnd } of bytes) {
      const written = position < length;
      const incomplete = written && recordEnd > length;
      if (incomplete) torn++;
      element.classList.toggle('lost', !written);
      element.classList.toggle('torn', incomplete);
    }
    let kept = 0;
    let total = 0;
    for (const size of RECORD_SIZES) if ((total += size) <= length) kept++;
    status.textContent =
      `${kept} of ${RECORD_SIZES.length} records survive. ` +
      (torn ? `The half-written one (${torn} bytes) is detected and removed.` : 'Nothing is torn.');
  };
  cut.addEventListener('input', update);
  update();
}

const WORK_MS = 3500;
const LEASE_MS = 2500;
const REBOOT_MS = 2500;
const TICK_MS = 100;

/** leasequeue: a dead worker's job goes back in the queue when its lease expires. */
export function startQueue({ paused }) {
  const list = document.getElementById('workers');
  const status = document.getElementById('queue-status');
  const killButton = document.getElementById('kill-worker');
  const waiting = [];
  let nextJob = 1;

  const workers = Array.from({ length: 3 }, (_, i) => {
    const row = document.createElement('li');
    const name = document.createElement('span');
    const task = document.createElement('span');
    name.textContent = `Worker ${i + 1}`;
    row.append(name, task);
    list.append(row);
    return { name: name.textContent, row, task, job: null, elapsed: 0, dead: false };
  });

  const claim = (worker) => {
    worker.job = waiting.shift() ?? { id: nextJob++, attempt: 1 };
    worker.elapsed = 0;
    if (worker.job.attempt > 1) {
      status.textContent = `${worker.name} picked up job ${worker.job.id} and started it again.`;
    }
  };

  const tick = () => {
    if (paused) return;
    for (const worker of workers) {
      worker.elapsed += TICK_MS;
      if (worker.dead) {
        if (worker.job && worker.elapsed >= LEASE_MS) {
          waiting.push({ ...worker.job, attempt: worker.job.attempt + 1 });
          status.textContent = `The lease on job ${worker.job.id} ran out, so it is back in the queue.`;
          worker.job = null;
        } else if (worker.elapsed >= LEASE_MS + REBOOT_MS) {
          worker.dead = false;
          claim(worker); // render() expects every running worker to have a job
        }
      } else if (!worker.job || worker.elapsed >= WORK_MS) {
        claim(worker);
      }
    }
    render();
  };

  const render = () => {
    for (const { row, task, job, elapsed, dead } of workers) {
      row.classList.toggle('dead', dead);
      const progress = dead ? 1 - elapsed / LEASE_MS : elapsed / WORK_MS;
      row.style.setProperty('--progress', job ? Math.min(1, Math.max(0, progress)) : 0);
      task.textContent = dead
        ? job
          ? `Dead, lease on job ${job.id} running out`
          : 'Dead'
        : `Job ${job.id}${job.attempt > 1 ? `, attempt ${job.attempt}` : ''}`;
    }
    killButton.disabled = workers.every((worker) => worker.dead);
  };

  killButton.addEventListener('click', () => {
    const victim = workers.filter((w) => !w.dead).sort((a, b) => b.elapsed - a.elapsed)[0];
    if (!victim) return;
    paused = false;
    victim.dead = true;
    victim.elapsed = 0;
    status.textContent = `${victim.name} died while running job ${victim.job.id}.`;
    render();
  });

  workers.forEach((worker, i) => {
    claim(worker);
    worker.elapsed = (i * WORK_MS) / 3;
  });
  render();

  let timer;
  new IntersectionObserver(([entry]) => {
    clearInterval(timer);
    if (entry.isIntersecting) timer = setInterval(tick, TICK_MS);
  }).observe(list);
}
