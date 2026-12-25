/**
 * Orbital atmospheric environment foundation.
 *
 * Units:
 *   altitude: metres above the body's reference radius (geometric altitude)
 *   pressure: Pa
 *   temperature: K
 *   density: kg/m^3
 *   windVelocity: local east/north/up components in m/s
 *
 * This is a deterministic engineering model, not a live weather forecast or
 * high-fidelity CFD solver. Earth uses a layered standard-atmosphere profile
 * through 86 km. Mars and Venus use configurable first-order profiles.
 */

import { WindField } from "./WindField.js";

const R_UNIVERSAL = 8.314462618; // J/(mol K)
const EARTH_G = 9.80665;

const EARTH_LAYERS = [
  { baseAltitude: 0, baseTemperature: 288.15, lapseRate: -0.0065 },
  { baseAltitude: 11000, lapseRate: 0 },
  { baseAltitude: 20000, lapseRate: 0.001 },
  { baseAltitude: 32000, lapseRate: 0.0028 },
  { baseAltitude: 47000, lapseRate: 0 },
  { baseAltitude: 51000, lapseRate: -0.0028 },
  { baseAltitude: 71000, lapseRate: -0.002 },
  { baseAltitude: 84852, lapseRate: 0 }
];

function buildLayerBases(layers, molarMass, gravity, surfacePressure, gasConstant = R_UNIVERSAL) {
  const result = layers.map(layer => ({ ...layer }));
  result[0].basePressure = surfacePressure;
  for (let i = 1; i < result.length; i++) {
    const previous = result[i - 1];
    const h = result[i].baseAltitude - previous.baseAltitude;
    const lapse = previous.lapseRate;
    const t0 = previous.baseTemperature;
    const p0 = previous.basePressure;
    result[i].baseTemperature = t0 + lapse * h;
    result[i].basePressure = Math.abs(lapse) < 1e-12
      ? p0 * Math.exp((-gravity * molarMass * h) / (gasConstant * t0))
      : p0 * Math.pow(result[i].baseTemperature / t0,
          (-gravity * molarMass) / (gasConstant * lapse));
  }
  return result;
}

const earthLayers = buildLayerBases(EARTH_LAYERS, 0.0289644, EARTH_G, 101325);
const marsLayers = buildLayerBases(
  [{ baseAltitude: 0, baseTemperature: 210, lapseRate: -0.001 }],
  0.04334, 3.72076, 610
);
const venusLayers = buildLayerBases(
  [
    { baseAltitude: 0, baseTemperature: 737, lapseRate: -0.0075 },
    { baseAltitude: 50000, baseTemperature: 362, lapseRate: -0.002 }
  ],
  0.04345, 8.87, 9.2e6
);

const BUILT_IN_PROFILES = {
  earth: {
    id: "earth",
    name: "Earth",
    referenceRadius: 6371000,
    surfacePressure: 101325,
    surfaceTemperature: 288.15,
    molarMass: 0.0289644,
    gamma: 1.4,
    gravity: EARTH_G,
    gasConstant: R_UNIVERSAL,
    maxReliableAltitude: 84852,
    layers: earthLayers,
    composition: { N2: 0.78084, O2: 0.20946, Ar: 0.00934, CO2: 0.00042 },
    wind: { surfaceWindEast: 3, surfaceWindNorth: 1, upperWindEast: 18, upperWindNorth: 0, transitionAltitude: 12000 }
  },
  mars: {
    id: "mars",
    name: "Mars",
    referenceRadius: 3389500,
    surfacePressure: 610,
    surfaceTemperature: 210,
    molarMass: 0.04334,
    gamma: 1.29,
    gravity: 3.72076,
    gasConstant: R_UNIVERSAL,
    maxReliableAltitude: 50000,
    // First-order CO2-dominated profile. Replace with seasonal/location data later.
    layers: marsLayers,
    composition: { CO2: 0.9532, N2: 0.027, Ar: 0.016, O2: 0.0013, CO: 0.0008 },
    wind: { surfaceWindEast: 5, surfaceWindNorth: 2, upperWindEast: 20, upperWindNorth: 5, transitionAltitude: 15000 }
  },
  venus: {
    id: "venus",
    name: "Venus",
    referenceRadius: 6051800,
    surfacePressure: 9.2e6,
    surfaceTemperature: 737,
    molarMass: 0.04345,
    gamma: 1.29,
    gravity: 8.87,
    gasConstant: R_UNIVERSAL,
    maxReliableAltitude: 100000,
    // Simplified lower-atmosphere lapse profile; upper atmosphere is approximate.
    layers: venusLayers,
    composition: { CO2: 0.965, N2: 0.035 },
    wind: { surfaceWindEast: 0.5, surfaceWindNorth: 0, upperWindEast: 60, upperWindNorth: 0, transitionAltitude: 50000 }
  }
};

function validateProfile(profile) {
  if (!profile || !Number.isFinite(profile.surfacePressure) ||
      !Number.isFinite(profile.molarMass) || !Number.isFinite(profile.gravity) ||
      !Array.isArray(profile.layers) || profile.layers.length === 0) {
    throw new TypeError("Invalid atmospheric profile");
  }
}

function profileAtAltitude(profile, altitude) {
  const h = Math.max(0, altitude);
  const layers = profile.layers;
  let layer = layers[0];
  for (let i = 1; i < layers.length; i++) {
    if (h < layers[i].baseAltitude) break;
    layer = layers[i];
  }

  const dh = h - layer.baseAltitude;
  const lapse = layer.lapseRate ?? 0;
  const tBase = layer.baseTemperature;
  const pBase = layer.basePressure ?? profile.surfacePressure;
  const temperature = Math.max(120, tBase + lapse * dh);
  const gasConstantSpecific = (profile.gasConstant ?? R_UNIVERSAL) / profile.molarMass;

  let pressure;
  if (Math.abs(lapse) < 1e-12) {
    pressure = pBase * Math.exp(-profile.gravity * dh /
      (gasConstantSpecific * tBase));
  } else {
    pressure = pBase * Math.pow(temperature / tBase,
      -profile.gravity / (gasConstantSpecific * lapse));
  }

  // Avoid numerical underflow while preserving a clear vacuum transition.
  pressure = Math.max(0, pressure);
  return { pressure, temperature, gasConstantSpecific };
}

function normalizedComposition(composition = {}) {
  const entries = Object.entries(composition).filter(([, value]) =>
    Number.isFinite(value) && value > 0);
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (!total) return {};
  return Object.fromEntries(entries.map(([key, value]) => [key, value / total]));
}

export class AtmosphereModel {
  constructor({ body = "earth", profile = null, windField = null } = {}) {
    this.profiles = new Map(Object.entries(BUILT_IN_PROFILES));
    this._usesDefaultWind = !windField;
    this.windField = windField ?? new WindField();
    this.setBody(body, profile);
  }

  registerProfile(id, profile) {
    if (!id || typeof id !== "string") throw new TypeError("Profile id must be a string");
    validateProfile(profile);
    const normalized = {
      ...profile,
      id: id.toLowerCase(),
      gasConstant: profile.gasConstant ?? R_UNIVERSAL,
      gamma: profile.gamma ?? 1.4,
      layers: buildLayerBases(
        profile.layers,
        profile.molarMass,
        profile.gravity,
        profile.surfacePressure,
        profile.gasConstant ?? R_UNIVERSAL
      )
    };
    this.profiles.set(id.toLowerCase(), normalized);
  }

  setBody(body, customProfile = null) {
    if (customProfile) this.registerProfile(body, customProfile);
    const key = String(body).toLowerCase();
    const profile = this.profiles.get(key);
    if (!profile) throw new RangeError(`Unknown atmospheric body "${body}"`);
    this.body = key;
    this.profile = profile;
    if (this._usesDefaultWind && profile.wind) this.windField.configure(profile.wind);
  }

  /**
   * Query atmospheric conditions at a location.
   * Pass altitude in metres; latitude/longitude are radians.
   */
  getState({
    altitude = 0,
    latitude = 0,
    longitude = 0,
    time = 0,
    wind = null
  } = {}) {
    if (![altitude, latitude, longitude, time].every(Number.isFinite)) {
      throw new TypeError("Atmosphere query coordinates and time must be finite");
    }

    const h = Math.max(0, altitude);
    const layerState = profileAtAltitude(this.profile, h);
    const { pressure, temperature, gasConstantSpecific } = layerState;
    const density = pressure / (gasConstantSpecific * temperature);
    const gamma = this.profile.gamma ?? 1.4;
    const speedOfSound = Math.sqrt(Math.max(0, gamma * gasConstantSpecific * temperature));
    const windVelocity = wind
      ? this.windField.getVelocity({ altitude: h, latitude, longitude, time, ...wind })
      : this.windField.getVelocity({ altitude: h, latitude, longitude, time });

    const vacuum = pressure < 1e-6 || density < 1e-12;
    return {
      body: this.profile.id,
      altitude: h,
      pressure: vacuum ? 0 : pressure,
      temperature,
      density: vacuum ? 0 : density,
      gasConstantSpecific,
      gamma,
      speedOfSound: vacuum ? 0 : speedOfSound,
      windVelocity,
      composition: normalizedComposition(this.profile.composition),
      isVacuum: vacuum,
      isWithinProfileRange: h <= (this.profile.maxReliableAltitude ?? Infinity),
      model: this.profile.id === "earth"
        ? "US Standard Atmosphere 1976 layered approximation through 84.852 km"
        : "Simplified configurable planetary profile"
    };
  }

  getAltitudeFromPosition(position, bodyCenter = { x: 0, y: 0, z: 0 }) {
    if (!position || ![position.x, position.y, position.z,
      bodyCenter.x, bodyCenter.y, bodyCenter.z].every(Number.isFinite)) {
      throw new TypeError("Position and body center must have finite x/y/z values");
    }
    const dx = position.x - bodyCenter.x;
    const dy = position.y - bodyCenter.y;
    const dz = position.z - bodyCenter.z;
    const radius = Math.hypot(dx, dy, dz);
    return radius - this.profile.referenceRadius;
  }

  getProfileInfo() {
    return {
      id: this.profile.id,
      name: this.profile.name,
      referenceRadius: this.profile.referenceRadius,
      surfacePressure: this.profile.surfacePressure,
      surfaceTemperature: this.profile.surfaceTemperature,
      maxReliableAltitude: this.profile.maxReliableAltitude
    };
  }
}

export const ATMOSPHERIC_PROFILES = Object.freeze(
  Object.fromEntries(Object.entries(BUILT_IN_PROFILES).map(([key, profile]) => [
    key,
    Object.freeze({
      id: profile.id,
      name: profile.name,
      referenceRadius: profile.referenceRadius,
      surfacePressure: profile.surfacePressure,
      surfaceTemperature: profile.surfaceTemperature,
      maxReliableAltitude: profile.maxReliableAltitude
    })
  ]))
);
