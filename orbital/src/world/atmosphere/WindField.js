/**
 * Lightweight deterministic wind field.
 *
 * Components are returned in a local East-North-Up frame, in m/s.
 * This is a controllable baseline field for real-time simulation, not
 * meteorological weather data. It can later be replaced by sampled weather
 * grids without changing AtmosphereModel's public API.
 */

export class WindField {
  constructor({
    surfaceWindEast = 3,
    surfaceWindNorth = 1,
    upperWindEast = 18,
    upperWindNorth = 0,
    transitionAltitude = 12000,
    gustAmplitude = 0,
    gustPeriod = 90,
    verticalWind = 0
  } = {}) {
    this.configure({
      surfaceWindEast,
      surfaceWindNorth,
      upperWindEast,
      upperWindNorth,
      transitionAltitude,
      gustAmplitude,
      gustPeriod,
      verticalWind
    });
  }

  configure(options = {}) {
    const next = { ...this.settings, ...options };
    const numeric = [
      "surfaceWindEast", "surfaceWindNorth", "upperWindEast",
      "upperWindNorth", "transitionAltitude", "gustAmplitude",
      "gustPeriod", "verticalWind"
    ];
    for (const key of numeric) {
      if (!Number.isFinite(next[key])) throw new TypeError(`Wind setting ${key} must be finite`);
    }
    if (next.transitionAltitude <= 0 || next.gustPeriod <= 0 || next.gustAmplitude < 0) {
      throw new RangeError("Wind transition altitude and gust period must be positive; gust amplitude cannot be negative");
    }
    this.settings = next;
  }

  getVelocity({
    altitude = 0,
    latitude = 0,
    longitude = 0,
    time = 0,
    east = null,
    north = null,
    up = null
  } = {}) {
    const s = this.settings;
    const h = Math.max(0, altitude);
    const blend = Math.max(0, Math.min(1, h / s.transitionAltitude));
    const smooth = blend * blend * (3 - 2 * blend);

    // Smooth altitude transition plus deterministic, spatially varying gusts.
    const phase = time * (2 * Math.PI / s.gustPeriod) +
      longitude * 2.1 + latitude * 1.3 + h * 0.00017;
    const gust = s.gustAmplitude * Math.sin(phase);
    const wave = 0.18 * Math.sin(longitude * 3 + latitude * 2 + h * 0.00008);

    const eastVelocity = (east ?? (
      s.surfaceWindEast * (1 - smooth) +
      s.upperWindEast * smooth + gust + wave
    ));
    const northVelocity = (north ?? (
      s.surfaceWindNorth * (1 - smooth) +
      s.upperWindNorth * smooth +
      gust * 0.35 + wave * 0.6
    ));
    const upVelocity = up ?? (s.verticalWind + 0.08 * Math.sin(phase * 0.7));

    return {
      east: eastVelocity,
      north: northVelocity,
      up: upVelocity,
      magnitude: Math.hypot(eastVelocity, northVelocity, upVelocity)
    };
  }
}
