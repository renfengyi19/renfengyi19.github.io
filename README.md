# renfengyi19.github.io

The home page for my projects: https://renfengyi19.github.io

Plain HTML, CSS and JavaScript, with no frameworks and no build step. GitHub Pages serves the
`main` branch.

- [`cluster.js`](cluster.js): the Raft cluster at the top, drawn on a canvas. Elections and
  heartbeats are real; log replication is left out.
- [`toys.js`](toys.js): the logkv and leasequeue demos
- [`main.js`](main.js): pointer effects: the heading, the screenshots and the cards all react to it

Motion is off by default for visitors who ask their system for less of it.

To work on it, run `python3 -m http.server` here and open http://localhost:8000. To check it, run `npm install`,
then `npm test` and `npm run test:e2e`. The heading font is
[Bricolage Grotesque](https://github.com/ateliertriay/bricolage), under the
[SIL Open Font License](fonts/LICENSE.txt).
