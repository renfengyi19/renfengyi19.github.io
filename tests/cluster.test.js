import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { Cluster } from '../cluster.js';

// Seeded, so that a failing test fails the same way every time.
const realRandom = Math.random;
let seed;
beforeEach(() => {
  seed = 1;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
});
afterEach(() => {
  Math.random = realRandom;
});

const run = (cluster, ms, check = () => {}) => {
  for (let time = 0; time < ms; time += 50) {
    cluster.step(50);
    check();
  }
};

test('a leader is elected, and keeps its place while nothing fails', () => {
  const cluster = new Cluster();
  assert.equal(cluster.describe(), 'No leader. Waiting for an election…');
  run(cluster, 10_000);
  const { leader } = cluster;
  assert.ok(leader);
  const { term } = leader;
  run(cluster, 60_000);
  assert.equal(cluster.leader, leader);
  assert.equal(leader.term, term);
  assert.equal(cluster.describe(), `Server ${leader.id + 1} leads term ${term}.`);
});

test('when the leader crashes, another takes over in a later term', () => {
  const cluster = new Cluster();
  run(cluster, 10_000);
  const old = cluster.leader;
  const { term } = old;
  cluster.toggle(old);
  assert.equal(cluster.leader, undefined);
  run(cluster, 20_000);
  assert.ok(cluster.leader);
  assert.notEqual(cluster.leader, old);
  assert.ok(cluster.leader.term > term);

  // The old leader comes back as a follower and does not disturb the new one.
  const current = cluster.leader;
  cluster.toggle(old);
  run(cluster, 20_000);
  assert.equal(cluster.leader, current);
  assert.equal(old.role, 'follower');
  assert.equal(old.term, current.term);
});

test('two of five servers cannot elect a leader, and three can', () => {
  const cluster = new Cluster();
  for (const node of cluster.nodes.slice(0, 3)) cluster.toggle(node);
  run(cluster, 60_000, () => assert.equal(cluster.leader, undefined));
  assert.equal(cluster.describe(), 'Only 2 of 5 running: no majority, so no new leader.');
  cluster.toggle(cluster.nodes[0]);
  run(cluster, 60_000);
  assert.ok(cluster.leader);
});

test('a restarted server remembers its vote, so it cannot vote twice in a term', () => {
  const cluster = new Cluster();
  const [voter, first, second] = cluster.nodes;
  const ask = (node) => {
    cluster.messages = [];
    cluster.receive(voter, { type: 'request', from: node.id, term: 1 });
    return cluster.messages[0].granted;
  };
  assert.equal(ask(first), true);
  cluster.toggle(voter);
  cluster.toggle(voter);
  assert.equal(ask(second), false);
  assert.equal(ask(first), true); // the same request again
});

test('there is never more than one leader in a term, whatever crashes', () => {
  for (let round = 1; round <= 50; round++) {
    seed = round;
    const cluster = new Cluster();
    const leaders = new Map();
    run(cluster, 60_000, () => {
      for (const node of cluster.nodes) {
        if (node.role !== 'leader') continue;
        assert.equal(leaders.get(node.term) ?? node.id, node.id, `seed ${round}`);
        leaders.set(node.term, node.id);
      }
      if (Math.random() < 0.02) cluster.toggle(cluster.nodes[Math.floor(Math.random() * 5)]);
    });
    assert.ok(leaders.size > 0);
  }
});
