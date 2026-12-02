const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'phase3-test-secret';

const User = require('../models/User');
const TrafficSensor = require('../models/TrafficSensor');
const Accident = require('../models/Accident');
const Fine = require('../models/Fine');
const { app } = require('../server');

const userId = '507f1f77bcf86cd799439011';
const testUser = {
  _id: userId,
  username: 'phase3-user',
  email: 'phase3@example.test',
  role: 'user',
  toJSON() {
    return {
      _id: this._id,
      username: this.username,
      email: this.email,
      role: this.role
    };
  }
};

const nearbySensors = [
  { sensorId: 'sensor-1', intensity: 1500 },
  { sensorId: 'sensor-2', intensity: 750 },
  { sensorId: 'sensor-3', intensity: null }
];
const nearbyAccidents = [
  { accidentId: 'accident-fatal', fatalities: 1, severity: 'Fallecido' },
  { accidentId: 'accident-minor', severity: 'Leve' }
];
const nearbyFines = Array.from({ length: 4 }, (_, index) => ({ fineId: `fine-${index}` }));
const queryLog = [];

const originalMethods = {
  userCreate: User.create,
  userFindOne: User.findOne,
  userFindById: User.findById,
  sensorFind: TrafficSensor.find,
  accidentFind: Accident.find,
  fineFind: Fine.find
};

let server;
let baseUrl;

before(async () => {
  User.create = async (data) => {
    User.createdData = data;
    return testUser;
  };
  User.findOne = async () => ({
    ...testUser,
    comparePassword: async (password) => password === 'correct-password'
  });
  User.findById = async () => testUser;

  const mockFind = (modelName, documents) => (query) => {
    queryLog.push({ modelName, query });
    return { lean: async () => documents };
  };
  TrafficSensor.find = mockFind('sensors', nearbySensors);
  Accident.find = mockFind('accidents', nearbyAccidents);
  Fine.find = mockFind('fines', nearbyFines);

  server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.create = originalMethods.userCreate;
  User.findOne = originalMethods.userFindOne;
  User.findById = originalMethods.userFindById;
  TrafficSensor.find = originalMethods.sensorFind;
  Accident.find = originalMethods.accidentFind;
  Fine.find = originalMethods.fineFind;
  await new Promise((resolve) => server.close(resolve));
});

test('Auth y riesgo: protege rutas, consulta GeoJSON y calcula puntuación contextual', async () => {
  const registerResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'phase3-user',
      email: 'PHASE3@example.test',
      password: 'correct-password',
      role: 'admin'
    })
  });
  const registered = await registerResponse.json();
  assert.equal(registerResponse.status, 201);
  assert.equal(User.createdData.role, undefined, 'El registro no debe aceptar roles del cliente');
  assert.equal(registered.user.role, 'user');
  assert.equal('password' in registered.user, false);
  assert.equal(jwt.verify(registered.token, process.env.JWT_SECRET).userId, userId);

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'PHASE3@example.test', password: 'correct-password' })
  });
  const loggedIn = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.equal(typeof loggedIn.token, 'string');
  assert.equal(loggedIn.user.email, testUser.email);

  const authorization = { Authorization: `Bearer ${loggedIn.token}` };
  const profileResponse = await fetch(`${baseUrl}/api/auth/profile`, { headers: authorization });
  assert.equal(profileResponse.status, 200);
  assert.equal((await profileResponse.json()).user.username, testUser.username);

  const unauthorizedRiskResponse = await fetch(`${baseUrl}/api/risk/nearby`);
  assert.equal(unauthorizedRiskResponse.status, 401);

  queryLog.length = 0;
  const nearbyResponse = await fetch(`${baseUrl}/api/risk/nearby?lng=-3.7&lat=40.4`, {
    headers: authorization
  });
  const nearby = await nearbyResponse.json();
  assert.equal(nearbyResponse.status, 200);
  assert.equal(nearby.radius, 500);
  assert.deepEqual(nearby.center.coordinates, [-3.7, 40.4]);
  assert.equal(nearby.sensors.length, nearbySensors.length);
  assert.equal(nearby.accidents.length, nearbyAccidents.length);
  assert.equal(nearby.fines.length, nearbyFines.length);
  assert.equal(queryLog.length, 3);
  for (const { query } of queryLog) {
    assert.deepEqual(query.location.$near.$geometry.coordinates, [-3.7, 40.4]);
    assert.equal(query.location.$near.$maxDistance, 500);
  }

  const riskResponse = await fetch(
    `${baseUrl}/api/risk/evaluate?lng=-3.7&lat=40.4&radius=300`,
    { headers: authorization }
  );
  const risk = await riskResponse.json();
  assert.equal(riskResponse.status, 200);
  assert.equal(risk.radius, 300);
  assert.equal(risk.score, 62.9);
  assert.equal(risk.level, 'HIGH');
  assert.deepEqual(Object.keys(risk.factors), [
    'accidentSeverity',
    'fineDensity',
    'trafficIntensity'
  ]);
  assert.equal(risk.factors.trafficIntensity.averageVehiclesPerHour, 1125);
  assert.equal(risk.nearby.fines.length, nearbyFines.length);

  const invalidResponse = await fetch(
    `${baseUrl}/api/risk/evaluate?lng=181&lat=40.4`,
    { headers: authorization }
  );
  assert.equal(invalidResponse.status, 400);
});
