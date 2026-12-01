const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Accident = require('../models/Accident');

const SOURCE_COLLECTION = 'Accidentalidad';
const BATCH_SIZE = 1000;

const firstValue = (document, fieldNames) => {
  for (const fieldName of fieldNames) {
    if (document[fieldName] !== undefined && document[fieldName] !== null) {
      return document[fieldName];
    }
  }

  return undefined;
};

const toText = (value) => {
  if (value === undefined || value === null) {
    return undefined;
  }

  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
};

const toFiniteNumber = (value) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const toNonNegativeNumber = (value) => {
  const number = toFiniteNumber(value);
  return number !== null && number >= 0 ? number : undefined;
};

const toDate = (value) => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value;
  }

  const dateText = String(value).trim();
  const spanishDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateText);

  if (spanishDate) {
    const day = Number(spanishDate[1]);
    const month = Number(spanishDate[2]);
    const year = Number(spanishDate[3]);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) {
      return date;
    }

    return undefined;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const toAccident = (raw) => {
  const longitude = toFiniteNumber(firstValue(raw, ['longitud', 'longitude']));
  const latitude = toFiniteNumber(firstValue(raw, ['latitud', 'latitude']));
  const hasValidLocation =
    longitude !== null &&
    latitude !== null &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90;

  if (!hasValidLocation || raw._id === undefined || raw._id === null) {
    return null;
  }

  const accident = {
    accidentId: String(raw._id),
    location: {
      type: 'Point',
      coordinates: [longitude, latitude]
    }
  };

  const date = toDate(firstValue(raw, ['fecha', 'date']));
  const time = toText(firstValue(raw, ['hora', 'time']));
  const district = toText(firstValue(raw, ['distrito', 'district']));
  const address = toText(firstValue(raw, ['localizacion', 'localización', 'direccion', 'address']));
  const accidentType = toText(firstValue(raw, ['tipo_accidente', 'accidentType']));
  const severity = toText(firstValue(raw, ['gravedad', 'severidad', 'severity']));
  const weatherCondition = toText(
    firstValue(raw, ['estado_meteorologico', 'estado_meteorológico', 'weatherCondition'])
  );
  const vehicleType = toText(firstValue(raw, ['tipo_vehiculo', 'tipo_vehículo', 'vehicleType']));
  const injuries = toNonNegativeNumber(
    firstValue(raw, ['heridos', 'numero_heridos', 'n_heridos', 'injuries'])
  );
  const fatalities = toNonNegativeNumber(
    firstValue(raw, ['fallecidos', 'muertos', 'numero_fallecidos', 'fatalities'])
  );

  if (date !== undefined) accident.date = date;
  if (time !== undefined) accident.time = time;
  if (district !== undefined) accident.district = district;
  if (address !== undefined) accident.address = address;
  if (accidentType !== undefined) accident.accidentType = accidentType;
  if (severity !== undefined) accident.severity = severity;
  if (weatherCondition !== undefined) accident.weatherCondition = weatherCondition;
  if (vehicleType !== undefined) accident.vehicleType = vehicleType;
  if (injuries !== undefined) accident.injuries = injuries;
  if (fatalities !== undefined) accident.fatalities = fatalities;

  return accident;
};

const seedAccidents = async () => {
  await connectDB();

  try {
    const source = mongoose.connection.db.collection(SOURCE_COLLECTION);
    const cursor = source.find({});

    let batch = [];
    let read = 0;
    let skipped = 0;
    let inserted = 0;
    let updated = 0;

    const flushBatch = async () => {
      if (batch.length === 0) {
        return;
      }

      const operations = batch.map((accident) => ({
        updateOne: {
          filter: { accidentId: accident.accidentId },
          update: { $set: accident },
          upsert: true
        }
      }));

      const result = await Accident.bulkWrite(operations, { ordered: false });
      inserted += result.upsertedCount;
      updated += result.modifiedCount;
      batch = [];
    };

    for await (const raw of cursor) {
      read += 1;
      const accident = toAccident(raw);

      if (!accident) {
        skipped += 1;
        continue;
      }

      batch.push(accident);

      if (batch.length >= BATCH_SIZE) {
        await flushBatch();

        if (read % 10000 === 0) {
          console.log(`Procesados ${read} (insertados: ${inserted}, actualizados: ${updated})`);
        }
      }
    }

    await flushBatch();
    await Accident.syncIndexes();

    console.log('\n===== RESUMEN DEL SEEDING DE ACCIDENTES =====');
    console.log(`Leídos:       ${read}`);
    console.log(`Descartados:  ${skipped}`);
    console.log(`Insertados:   ${inserted}`);
    console.log(`Actualizados: ${updated}`);
    console.log('Índices de Accident sincronizados');
  } finally {
    await mongoose.connection.close();
  }
};

seedAccidents().catch((error) => {
  console.error('Error en el seeding de accidentes:', error.message);
  process.exitCode = 1;
});
