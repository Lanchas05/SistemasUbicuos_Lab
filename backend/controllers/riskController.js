const TrafficSensor = require('../models/TrafficSensor');
const Accident = require('../models/Accident');
const Fine = require('../models/Fine');

const parseNumber = (value) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const getQueryLocation = (query, defaultRadius) => {
  const lng = parseNumber(query.lng);
  const lat = parseNumber(query.lat);
  const radius = query.radius === undefined ? defaultRadius : parseNumber(query.radius);

  if (
    lng === null ||
    lat === null ||
    lng < -180 ||
    lng > 180 ||
    lat < -90 ||
    lat > 90 ||
    radius === null ||
    radius <= 0
  ) {
    return null;
  }

  return { lng, lat, radius };
};

const findNearby = (Model, lng, lat, radius) => Model.find({
  location: {
    $near: {
      $geometry: {
        type: 'Point',
        coordinates: [lng, lat]
      },
      $maxDistance: radius
    }
  }
}).lean();

const fetchNearbyData = ({ lng, lat, radius }) => Promise.all([
  findNearby(TrafficSensor, lng, lat, radius),
  findNearby(Accident, lng, lat, radius),
  findNearby(Fine, lng, lat, radius)
]);

const roundToOneDecimal = (value) => Math.round(value * 10) / 10;

const getAccidentSeverityUnits = (accident) => {
  const severity = String(accident.severity || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const fatalities = Number(accident.fatalities) || 0;
  const injuries = Number(accident.injuries) || 0;

  if (fatalities > 0 || /FALLEC|MORTAL|FATAL/.test(severity)) {
    return Math.min(15, 10 * Math.max(1, fatalities));
  }
  if (/GRAVE|INGRESO|HOSPITAL/.test(severity)) {
    return 6;
  }
  if (injuries > 0) {
    return 4 + Math.min(injuries, 5);
  }
  if (/LEVE|ASISTENCIA/.test(severity)) {
    return 3;
  }
  return 2;
};

const getRiskLevel = (score) => {
  if (score >= 75) return 'CRITICAL';
  if (score >= 50) return 'HIGH';
  if (score >= 25) return 'MEDIUM';
  return 'LOW';
};

const getNearbyData = async (req, res) => {
  const location = getQueryLocation(req.query, 500);
  if (!location) {
    return res.status(400).json({
      message: 'lng y lat deben ser coordenadas válidas y radius debe ser mayor que cero'
    });
  }

  try {
    const [sensors, accidents, fines] = await fetchNearbyData(location);
    return res.json({
      center: {
        type: 'Point',
        coordinates: [location.lng, location.lat]
      },
      radius: location.radius,
      sensors,
      accidents,
      fines
    });
  } catch (error) {
    console.error('Error al consultar datos cercanos:', error);
    return res.status(500).json({ message: 'No se pudieron consultar los datos cercanos' });
  }
};

const calculateContextualRisk = async (req, res) => {
  const location = getQueryLocation(req.query, 300);
  if (!location) {
    return res.status(400).json({
      message: 'lng y lat deben ser coordenadas válidas y radius debe ser mayor que cero'
    });
  }

  try {
    const [sensors, accidents, fines] = await fetchNearbyData(location);
    const areaKm2 = Math.PI * (location.radius / 1000) ** 2;
    const severityUnits = accidents.reduce(
      (total, accident) => total + getAccidentSeverityUnits(accident),
      0
    );
    const severityUnitsPerKm2 = severityUnits / areaKm2;
    const finesPerKm2 = fines.length / areaKm2;
    const intensityReadings = sensors
      .map((sensor) => sensor.intensity)
      .filter((intensity) => intensity !== null && intensity !== undefined && intensity !== '')
      .map(Number)
      .filter((intensity) => Number.isFinite(intensity) && intensity >= 0);
    const averageVehiclesPerHour = intensityReadings.length
      ? intensityReadings.reduce((total, intensity) => total + intensity, 0) / intensityReadings.length
      : null;

    const factors = {
      accidentSeverity: {
        score: roundToOneDecimal(Math.min(100, severityUnits * 10)),
        weight: 0.4,
        severityUnits,
        severityUnitsPerKm2: roundToOneDecimal(severityUnitsPerKm2)
      },
      fineDensity: {
        score: roundToOneDecimal(Math.min(100, finesPerKm2 / 10)),
        weight: 0.3,
        count: fines.length,
        finesPerKm2: roundToOneDecimal(finesPerKm2)
      },
      trafficIntensity: {
        score: averageVehiclesPerHour === null
          ? 0
          : roundToOneDecimal(Math.min(100, averageVehiclesPerHour / 15)),
        weight: 0.3,
        averageVehiclesPerHour: averageVehiclesPerHour === null
          ? null
          : roundToOneDecimal(averageVehiclesPerHour),
        sensorsWithIntensity: intensityReadings.length,
        sensorCount: sensors.length
      }
    };

    for (const factor of Object.values(factors)) {
      factor.contribution = roundToOneDecimal(factor.score * factor.weight);
    }

    const score = roundToOneDecimal(
      Object.values(factors).reduce((total, factor) => total + factor.contribution, 0)
    );

    return res.json({
      score,
      level: getRiskLevel(score),
      radius: location.radius,
      center: {
        type: 'Point',
        coordinates: [location.lng, location.lat]
      },
      factors,
      nearby: { sensors, accidents, fines }
    });
  } catch (error) {
    console.error('Error al calcular el riesgo contextual:', error);
    return res.status(500).json({ message: 'No se pudo calcular el riesgo contextual' });
  }
};

module.exports = { getNearbyData, calculateContextualRisk };
