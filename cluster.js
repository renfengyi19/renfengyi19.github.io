/**
 * A simplified Raft cluster: real elections and heartbeats, but no log replication.
 * The full implementation is at https://github.com/renfengyi19/raftsim
 */

const SIZE = 5;
const MAJORITY = 3;
const TRAVEL_MS = 550;
const HEARTBEAT_MS = 1100;
const COLORS = {
  night: '#291a3a',
  text: '#f6eefb',
  dim: '#6d5686',
  sun: '#ffcf3f',
  coral: '#ff7d66',
};

const electionTimeout = () => 2200 + Math.random() * 2200;

export class Cluster {
  nodes = Array.from({ length: SIZE }, (_, id) => ({
    id,
    alive: true,
    role: 'follower',
    term: 0,
    votedFor: null,
    votes: new Set(),
    timer: electionTimeout() / 2, // a quick first election
    timeout: 2200,
    flash: 0,
  }));
  messages = [];

  get leader() {
    // A stale leader can exist for a moment, so prefer the newest term.
    return this.nodes
      .filter((node) => node.alive && node.role === 'leader')
      .sort((a, b) => b.term - a.term)[0];
  }

  step(ms) {
    for (const message of this.messages) message.progress += ms / TRAVEL_MS;
    const arrived = this.messages.filter((message) => message.progress >= 1);
    this.messages = this.messages.filter((message) => message.progress < 1);
    for (const message of arrived) this.receive(this.nodes[message.to], message);

    for (const node of this.nodes) {
      node.flash = Math.max(0, node.flash - ms / 400);
      if (!node.alive) continue;
      node.timer -= ms;
      if (node.timer > 0) continue;
      if (node.role === 'leader') this.sendHeartbeats(node);
      else this.startElection(node);
    }
  }

  toggle(node) {
    node.alive = !node.alive;
    // Term and vote are kept, because a real server has them on disk.
    node.role = 'follower';
    this.resetTimer(node);
  }

  startElection(node) {
    node.role = 'candidate';
    node.term++;
    node.votedFor = node.id;
    node.votes = new Set([node.id]);
    this.resetTimer(node);
    this.broadcast(node, 'request');
  }

  sendHeartbeats(node) {
    node.timer = HEARTBEAT_MS;
    this.broadcast(node, 'heartbeat');
  }

  receive(node, { type, from, term, granted }) {
    if (!node.alive) return;
    if (term > node.term) {
      node.term = term;
      node.votedFor = null;
      if (node.role === 'leader') this.resetTimer(node);
      node.role = 'follower';
    }
    if (type === 'request') {
      const grant = term === node.term && (node.votedFor === null || node.votedFor === from);
      if (grant) {
        node.votedFor = from;
        this.resetTimer(node);
      }
      this.send(node, from, 'vote', grant);
    } else if (type === 'vote' && granted && node.role === 'candidate' && term === node.term) {
      node.votes.add(from);
      if (node.votes.size >= MAJORITY) {
        node.role = 'leader';
        node.flash = 1;
        this.sendHeartbeats(node);
      }
    } else if (type === 'heartbeat' && term === node.term) {
      node.role = 'follower';
      node.flash = 0.5;
      this.resetTimer(node);
    }
  }

  resetTimer(node) {
    node.timer = node.timeout = electionTimeout();
  }

  broadcast(node, type) {
    for (const peer of this.nodes) if (peer !== node) this.send(node, peer.id, type);
  }

  send(node, to, type, granted = false) {
    this.messages.push({ from: node.id, to, type, granted, term: node.term, progress: 0 });
  }

  describe() {
    const alive = this.nodes.filter((node) => node.alive).length;
    const { leader } = this;
    if (alive < MAJORITY) return `Only ${alive} of 5 running: no majority, so no new leader.`;
    if (leader) return `Server ${leader.id + 1} leads term ${leader.term}.`;
    return 'No leader. Waiting for an election…';
  }
}

export function startCluster({ paused }) {
  const canvas = document.getElementById('cluster');
  const status = document.getElementById('cluster-status');
  const crashButton = document.getElementById('crash-leader');
  const pauseButton = document.getElementById('pause');
  const context = canvas.getContext('2d');
  const cluster = new Cluster();
  let visible = true;
  let frame = 0;
  let last = 0;

  const layout = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    const radius = Math.min(width, height) * 0.38;
    return {
      width,
      height,
      size: Math.min(width, height) * 0.085,
      points: cluster.nodes.map((_, i) => {
        const angle = (i / SIZE) * 2 * Math.PI - Math.PI / 2;
        return {
          x: width / 2 + radius * Math.cos(angle),
          y: height / 2 + radius * Math.sin(angle) + radius * 0.08,
        };
      }),
    };
  };

  const render = () => {
    draw(context, cluster, layout());
    const text = paused && !cluster.leader ? 'Paused. Press Play to continue.' : cluster.describe();
    // Only on change, so that screen readers are not told the same thing repeatedly.
    if (status.textContent !== text) status.textContent = text;
    crashButton.disabled = !cluster.leader;
  };

  const loop = (now) => {
    // After a pause, continue from where it stopped instead of jumping ahead.
    cluster.step(Math.min(now - last, 50));
    last = now;
    render();
    frame = requestAnimationFrame(loop);
  };

  const update = () => {
    cancelAnimationFrame(frame);
    pauseButton.textContent = paused ? 'Play' : 'Pause';
    render();
    if (paused || !visible) return;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  };

  const toggle = (node) => {
    cluster.toggle(node);
    render();
  };

  crashButton.addEventListener('click', () => cluster.leader && toggle(cluster.leader));
  document.getElementById('restart-all').addEventListener('click', () => {
    for (const node of cluster.nodes) if (!node.alive) toggle(node);
  });
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    update();
  });

  const nodeAt = (event) => {
    const { points, size } = layout();
    const index = points.findIndex(
      ({ x, y }) => Math.hypot(event.offsetX - x, event.offsetY - y) < size * 1.5,
    );
    return cluster.nodes[index];
  };
  canvas.addEventListener('click', (event) => {
    const node = nodeAt(event);
    if (node) toggle(node);
  });
  canvas.addEventListener('pointermove', (event) => {
    canvas.style.cursor = nodeAt(event) ? 'pointer' : '';
  });

  new ResizeObserver(() => {
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    render();
  }).observe(canvas);
  // Do no work while the cluster is scrolled out of view.
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(canvas);
}

function draw(context, cluster, { width, height, points, size }) {
  context.clearRect(0, 0, width, height);
  context.lineCap = 'round';

  context.strokeStyle = COLORS.dim;
  context.lineWidth = 1;
  context.globalAlpha = 0.5;
  for (let a = 0; a < SIZE; a++) {
    for (let b = a + 1; b < SIZE; b++) line(context, points[a], points[b]);
  }
  context.globalAlpha = 1;

  // Each message is a bright head with a tail that fades out behind it.
  for (const { from, to, type, granted, progress } of cluster.messages) {
    const at = (t) => ({
      x: points[from].x + (points[to].x - points[from].x) * t,
      y: points[from].y + (points[to].y - points[from].y) * t,
    });
    let color = type === 'heartbeat' ? COLORS.sun : COLORS.coral;
    if (type === 'vote' && !granted) color = COLORS.dim;
    const head = at(progress);
    const tail = at(Math.max(0, progress - 0.22));
    const fade = context.createLinearGradient(tail.x, tail.y, head.x, head.y);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(1, color);
    context.strokeStyle = fade;
    context.lineWidth = type === 'heartbeat' ? 2.5 : 4;
    line(context, tail, head);
    context.fillStyle = color;
    context.shadowColor = color;
    context.shadowBlur = 12;
    context.beginPath();
    context.arc(head.x, head.y, type === 'heartbeat' ? 3 : 4.5, 0, 2 * Math.PI);
    context.fill();
    context.shadowBlur = 0;
  }

  cluster.nodes.forEach((node, i) => {
    const { x, y } = points[i];
    const leads = node.alive && node.role === 'leader';
    const radius = size * (leads ? 1.25 : 1) * (1 + node.flash * 0.12);

    if (node.alive && !leads) {
      // The ring is the time left before this server calls an election.
      context.strokeStyle = node.role === 'candidate' ? COLORS.coral : COLORS.text;
      context.lineWidth = 3;
      const left = Math.max(0, node.timer / node.timeout);
      context.beginPath();
      context.arc(x, y, radius + 7, -Math.PI / 2, -Math.PI / 2 + left * 2 * Math.PI);
      context.stroke();
    }

    if (leads && node.flash > 0) {
      // A ring spreads out from a server when it wins an election.
      context.strokeStyle = COLORS.sun;
      context.lineWidth = 2;
      context.globalAlpha = node.flash;
      context.beginPath();
      context.arc(x, y, radius + (1 - node.flash) * size * 2.2, 0, 2 * Math.PI);
      context.stroke();
      context.globalAlpha = 1;
    }

    context.fillStyle = !node.alive
      ? COLORS.night
      : leads
        ? COLORS.sun
        : node.role === 'candidate'
          ? COLORS.coral
          : COLORS.text;
    if (node.alive) {
      context.shadowColor = context.fillStyle;
      context.shadowBlur = leads ? 34 : node.role === 'candidate' ? 22 : 10;
    }
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fill();
    context.shadowBlur = 0;
    if (!node.alive) {
      context.strokeStyle = COLORS.dim;
      context.lineWidth = 2;
      context.setLineDash([5, 6]);
      context.stroke();
      context.setLineDash([]);
    }

    context.fillStyle = node.alive ? COLORS.night : COLORS.dim;
    context.font = `700 ${Math.round(size * 0.95)}px 'Bricolage Grotesque', sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(node.id + 1), x, y + 1);
  });
}

function line(context, from, to) {
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.stroke();
}
