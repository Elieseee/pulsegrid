# Contributing to PulseGrid

## Local Setup

```bash
git clone https://github.com/Elieseee/pulsegrid.git
cd pulsegrid
npm install
npm run dev
```

## Verification Checks

Before opening a pull request, run:

```bash
npm run typecheck
npm test
npm run build
```

## Architecture Guidelines

- Keep all simulation math, graph mutations, and exporters inside `src/engine/` with zero React or DOM imports so everything remains deterministically unit-testable in Node.
- Inject RNG functions into stochastic engine routines (e.g. `stepSimulation(state, dt, rng)`) for reproducible tests.
- Follow [Conventional Commits](https://www.conventionalcommits.org/).
