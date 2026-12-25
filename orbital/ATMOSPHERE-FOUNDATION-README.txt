# Orbital atmospheric foundation — first integration step

This patch adds a shared, multi-body atmospheric environment model and a
replaceable deterministic wind field. It intentionally does **not** rewrite
rocket physics or plume shaders yet. The goal is to establish one source of
truth and validate it before wiring existing systems into it.

## Install

1. Make a backup/commit of your current Codespace.
2. Extract this ZIP into the root of your Orbital repository, preserving folders.
   It should merge into `src/world/atmosphere/`.
3. In the Codespaces terminal, run:

```bash
npm run build
```

## Quick smoke test

Run this from the repository root:

```bash
node --input-type=module <<'NODE'
import { AtmosphereModel } from './src/world/atmosphere/AtmosphereModel.js';

for (const body of ['earth', 'mars', 'venus']) {
  const atmosphere = new AtmosphereModel({ body });
  console.log(`\\n${body.toUpperCase()}`);
  for (const altitude of [0, 10000, 30000, 80000]) {
    const s = atmosphere.getState({ altitude, latitude: 0.6, longitude: 0.2, time: 10 });
    console.log(`${altitude / 1000} km`, {
      pressurePa: Number(s.pressure.toFixed(3)),
      temperatureK: Number(s.temperature.toFixed(2)),
      densityKgM3: Number(s.density.toFixed(6)),
      windMps: Number(s.windVelocity.magnitude.toFixed(2)),
      vacuum: s.isVacuum,
      withinProfileRange: s.isWithinProfileRange
    });
  }
}
NODE
```

## API

```js
import { AtmosphereModel } from './world/atmosphere/AtmosphereModel.js';

const atmosphere = new AtmosphereModel({ body: 'earth' });
const environment = atmosphere.getState({
  altitude: 12000,        // metres above reference surface
  latitude: 59.3 * Math.PI / 180,
  longitude: 18.0 * Math.PI / 180,
  time: simulationTime    // seconds
});

environment.pressure;       // Pa
environment.temperature;    // K
environment.density;        // kg/m^3
environment.speedOfSound;   // m/s
environment.windVelocity;   // { east, north, up, magnitude }
environment.composition;    // mole fractions (normalized)
environment.isVacuum;
environment.isWithinProfileRange;
```

Switch body:

```js
atmosphere.setBody('mars');
```

Get altitude from a world-space position:

```js
const altitude = atmosphere.getAltitudeFromPosition(
  worldPosition,
  bodyCenter
);
```

## Model limitations — important

- Earth: layered US Standard Atmosphere 1976 temperature/pressure structure
  through 84.852 km. Above that, the last layer is extrapolated and flagged
  outside the validated profile range. It is not a full thermosphere model.
- Mars and Venus: first-order, configurable engineering profiles, not
  location-, season-, or weather-resolved climatologies.
- Wind: deterministic analytic field with altitude shear and optional gusts.
  It is not real-time weather and is not a global circulation model.
- Composition values are normalized mole fractions. This patch does not yet
  model humidity, clouds, chemistry, turbulence, or CFD.

The next step after the build and smoke test pass is to replace duplicated
ambient-pressure calculations in the rocket and M1 systems with this shared
model, then feed local wind into plume transport.
