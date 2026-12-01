const proj4 = require('proj4');

// ETRS89 / UTM zone 30N, el sistema en el que vienen las coordenadas del
// dataset de Madrid (EPSG:25830). ETRS89 coincide con WGS84 a nivel de cm.
proj4.defs(
  'EPSG:25830',
  '+proj=utm +zone=30 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'
);

// Caja envolvente aproximada de la ciudad de Madrid: descarta conversiones basura.
const MADRID_BOUNDS = {
  minLng: -4.0,
  maxLng: -3.4,
  minLat: 40.2,
  maxLat: 40.7
};

/**
 * Convierte un valor a número, aceptando coma decimal ("447894,521") y espacios.
 */
const toNumber = (value) => {
  if (value === undefined || value === null) {
    return null;
  }

  const text = String(value).trim().replace(/\s+/g, '').replace(',', '.');

  if (text === '') {
    return null;
  }

  const number = Number(text);
  return Number.isFinite(number) ? number : null;
};

/**
 * Convierte coordenadas UTM 30N (metros) a [longitud, latitud] WGS84.
 * Devuelve null si el par no es válido o cae fuera de Madrid.
 */
const utmToWgs84 = (easting, northing) => {
  const x = toNumber(easting);
  const y = toNumber(northing);

  if (x === null || y === null) {
    return null;
  }

  try {
    const [longitude, latitude] = proj4('EPSG:25830', 'EPSG:4326', [x, y]);

    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
      return null;
    }

    const insideMadrid =
      longitude >= MADRID_BOUNDS.minLng &&
      longitude <= MADRID_BOUNDS.maxLng &&
      latitude >= MADRID_BOUNDS.minLat &&
      latitude <= MADRID_BOUNDS.maxLat;

    if (!insideMadrid) {
      return null;
    }

    return [Number(longitude.toFixed(7)), Number(latitude.toFixed(7))];
  } catch (error) {
    return null;
  }
};

module.exports = { utmToWgs84, toNumber, MADRID_BOUNDS };
