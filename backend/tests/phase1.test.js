const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const TrafficSensor = require('../models/TrafficSensor');
const Accident = require('../models/Accident');
const Fine = require('../models/Fine');
const { utmToWgs84 } = require('../utils/utmToWgs84');

const EXPECTED = {
  trafficsensors: 4373,
  accidents: 32423,
  fines: 176759
};

const SOURCES = {
  trafficsensors: 'Anthem_CTC_PuntoMedidaTrafico',
  accidents: 'Anthem_CTC_Accidentalidad',
  fines: 'Anthem_CTC_Multas_XXX'
};

const MADRID = {
  minLng: -4.0,
  maxLng: -3.4,
  minLat: 40.2,
  maxLat: 40.7
};

const outOfMadrid = [
  { 'location.coordinates.0': { $lt: MADRID.minLng } },
  { 'location.coordinates.0': { $gt: MADRID.maxLng } },
  { 'location.coordinates.1': { $lt: MADRID.minLat } },
  { 'location.coordinates.1': { $gt: MADRID.maxLat } }
];

before(async () => {
  await connectDB();
  await Promise.all([User.init(), TrafficSensor.init(), Accident.init(), Fine.init()]);
});

after(async () => {
  await mongoose.connection.close();
});

test('Conexión a MongoDB Atlas (Vialsafe)', () => {
  assert.equal(mongoose.connection.readyState, 1);
  assert.equal(mongoose.connection.name, 'Vialsafe');
});

test('UTM 30N -> WGS84 convierte a coordenadas de Madrid', () => {
  const coords = utmToWgs84('447894,521', '4476691,236');
  assert.ok(coords, 'La conversión debe devolver coordenadas');
  const [lng, lat] = coords;
  assert.ok(Math.abs(lng - -3.6143752) < 1e-4, `longitud inesperada: ${lng}`);
  assert.ok(Math.abs(lat - 40.4392365) < 1e-4, `latitud inesperada: ${lat}`);
});

test('Modelo TrafficSensor: sensorId único y location 2dsphere', () => {
  assert.equal(TrafficSensor.schema.path('sensorId').options.unique, true);
  const indexes = TrafficSensor.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.location === '2dsphere'));
});

test('Modelo Accident: accidentId único y location 2dsphere', () => {
  assert.equal(Accident.schema.path('accidentId').options.unique, true);
  const indexes = Accident.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.location === '2dsphere'));
});

test('Modelo Fine: fineId único, location 2dsphere y campos de sanción', () => {
  assert.equal(Fine.schema.path('fineId').options.unique, true);
  const indexes = Fine.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.location === '2dsphere'));
  for (const field of ['qualification', 'points', 'amount', 'discount', 'complainant']) {
    assert.ok(Fine.schema.path(field), `Falta el campo ${field}`);
  }
});

test('User: hash bcrypt y comparePassword', async () => {
  const suffix = Date.now();
  const user = await User.create({
    username: `_phase1_${suffix}`,
    email: `PHASE1_${suffix}@TEST.COM`,
    password: 'Clave1234'
  });

  try {
    assert.ok(user.password.startsWith('$2'));
    assert.equal(user.password.length, 60);
    assert.equal(user.email, `phase1_${suffix}@test.com`);
    assert.equal(user.role, 'user');
    assert.equal(user.preferences.alertRadiusMeters, 500);
    assert.equal(user.preferences.transportMode, 'car');
    assert.equal(await user.comparePassword('Clave1234'), true);
    assert.equal(await user.comparePassword('incorrecta'), false);
  } finally {
    await User.deleteOne({ _id: user._id });
  }
});

for (const [collection, model, expected] of [
  ['trafficsensors', TrafficSensor, EXPECTED.trafficsensors],
  ['accidents', Accident, EXPECTED.accidents],
  ['fines', Fine, EXPECTED.fines]
]) {
  test(`${collection}: ${expected} documentos cargados`, async () => {
    assert.equal(await model.countDocuments(), expected);
  });

  test(`${collection}: índice location_2dsphere activo en Atlas`, async () => {
    const indexes = await model.collection.indexes();
    assert.ok(indexes.some((index) => index.name === 'location_2dsphere'));
  });

  test(`${collection}: todos los documentos tienen GeoJSON válido en Madrid`, async () => {
    const invalid = await model.countDocuments({
      $or: [
        { 'location.type': { $ne: 'Point' } },
        { 'location.coordinates': { $not: { $size: 2 } } },
        { 'location.coordinates.0': { $not: { $type: 'double' } } },
        { 'location.coordinates.1': { $not: { $type: 'double' } } },
        ...outOfMadrid
      ]
    });
    assert.equal(invalid, 0, `${invalid} documentos inválidos`);
  });

  test(`${collection}: sin duplicados en la clave de upsert`, async () => {
    const key = collection === 'trafficsensors' ? 'sensorId' : collection === 'accidents' ? 'accidentId' : 'fineId';
    const duplicates = await model.aggregate([
      { $group: { _id: `$${key}`, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $count: 'n' }
    ]);
    assert.equal(duplicates.length, 0, `Hay duplicados en ${key}`);
  });

  test(`${collection}: consulta geoespacial $near funcional`, async () => {
    const sample = await model.findOne({}).lean();
    assert.ok(sample, 'Debe existir al menos un documento');
    const near = await model
      .find({
        location: {
          $near: {
            $geometry: { type: 'Point', coordinates: sample.location.coordinates },
            $maxDistance: 100
          }
        }
      })
      .limit(1)
      .lean();
    assert.ok(near.length > 0, '$near no devolvió resultados');
  });
}

test('accidents: campos reales mapeados (numExpediente, distrito, tipo y gravedad)', async () => {
  assert.equal(await Accident.countDocuments({ numExpediente: { $exists: false } }), 0);
  assert.equal(await Accident.countDocuments({ accidentType: { $exists: false } }), 0);

  // El dataset original no trae distrito en 2 registros de la M-23: se admite >= 99,9 %.
  const total = await Accident.countDocuments();
  const withDistrict = await Accident.countDocuments({ district: { $exists: true } });
  assert.ok(withDistrict / total >= 0.999, `cobertura de distrito insuficiente: ${withDistrict}/${total}`);
});

test('fines: campos reales mapeados (calificación, puntos, importe y descripción)', async () => {
  const missing = await Fine.countDocuments({
    $or: [
      { qualification: { $exists: false } },
      { points: { $exists: false } },
      { amount: { $exists: false } },
      { description: { $exists: false } },
      { discount: { $exists: false } },
      { complainant: { $exists: false } }
    ]
  });
  assert.equal(missing, 0);
});

test('Colecciones normalizadas no superan sus fuentes en bruto', async () => {
  const db = mongoose.connection.db;
  for (const [normalized, sourceName] of Object.entries(SOURCES)) {
    const sourceCount = await db.collection(sourceName).estimatedDocumentCount();
    const normalizedCount = await db.collection(normalized).countDocuments();
    assert.ok(
      normalizedCount <= sourceCount,
      `${normalized} (${normalizedCount}) debería ser <= ${sourceName} (${sourceCount})`
    );
  }
});
