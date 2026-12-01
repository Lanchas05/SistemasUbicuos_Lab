const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Fine = require('../models/Fine');

const SOURCE_COLLECTION_PATTERN = /^Multas(?:_|$)/i;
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

const toFine = (raw, sourceCollection) => {
  const longitude = toFiniteNumber(
    firstValue(raw, ['longitud', 'longitude', 'LONGITUD', 'LONGITUDE'])
  );
  const latitude = toFiniteNumber(
    firstValue(raw, ['latitud', 'latitude', 'LATITUD', 'LATITUDE'])
  );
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

  const fine = {
    fineId: `${sourceCollection}:${String(raw._id)}`,
    location: {
      type: 'Point',
      coordinates: [longitude, latitude]
    }
  };

  const date = toDate(firstValue(raw, ['fecha', 'date']));
  const time = toText(firstValue(raw, ['hora', 'time']));
  const district = toText(firstValue(raw, ['distrito', 'district']));
  const address = toText(
    firstValue(raw, ['localizacion', 'localización', 'direccion', 'dirección', 'address'])
  );
  const violationCode = toText(
    firstValue(raw, ['cod_infraccion', 'codigo_infraccion', 'código_infracción', 'violationCode'])
  );
  const description = toText(
    firstValue(raw, ['descripcion', 'descripción', 'motivo', 'description'])
  );
  const amount = toFiniteNumber(firstValue(raw, ['importe', 'cuantia', 'cuantía', 'amount']));
  const vehicleType = toText(
    firstValue(raw, ['tipo_vehiculo', 'tipo_vehículo', 'vehicleType'])
  );

  if (date !== undefined) fine.date = date;
  if (time !== undefined) fine.time = time;
  if (district !== undefined) fine.district = district;
  if (address !== undefined) fine.address = address;
  if (violationCode !== undefined) fine.violationCode = violationCode;
  if (description !== undefined) fine.description = description;
  if (amount !== null && amount >= 0) fine.amount = amount;
  if (vehicleType !== undefined) fine.vehicleType = vehicleType;

  return fine;
};

const seedFines = async () => {
  await connectDB();

  try {
    const db = mongoose.connection.db;
    const sourceCollections = await db
      .listCollections({ name: SOURCE_COLLECTION_PATTERN }, { nameOnly: true })
      .toArray();
    const collectionNames = sourceCollections
      .map(({ name }) => name)
      .sort((left, right) => left.localeCompare(right));

    if (collectionNames.length === 0) {
      throw new Error('No se encontraron colecciones fuente con el prefijo Multas');
    }

    let batch = [];
    let read = 0;
    let skipped = 0;
    let inserted = 0;
    let updated = 0;

    const flushBatch = async () => {
      if (batch.length === 0) {
        return;
      }

      const operations = batch.map((fine) => ({
        updateOne: {
          filter: { fineId: fine.fineId },
          update: { $set: fine },
          upsert: true
        }
      }));

      const result = await Fine.bulkWrite(operations, { ordered: false });
      inserted += result.upsertedCount;
      updated += result.modifiedCount;
      batch = [];
    };

    for (const collectionName of collectionNames) {
      const cursor = db.collection(collectionName).find({});

      for await (const raw of cursor) {
        read += 1;
        const fine = toFine(raw, collectionName);

        if (!fine) {
          skipped += 1;
          continue;
        }

        batch.push(fine);

        if (batch.length >= BATCH_SIZE) {
          await flushBatch();

          if (read % 10000 === 0) {
            console.log(`Procesados ${read} (insertados: ${inserted}, actualizados: ${updated})`);
          }
        }
      }
    }

    await flushBatch();
    await Fine.syncIndexes();

    console.log('\n===== RESUMEN DEL SEEDING DE MULTAS =====');
    console.log(`Colecciones fuente: ${collectionNames.join(', ')}`);
    console.log(`Leídos:             ${read}`);
    console.log(`Descartados:        ${skipped}`);
    console.log(`Insertados:         ${inserted}`);
    console.log(`Actualizados:       ${updated}`);
    console.log('Índices de Fine sincronizados');
  } finally {
    await mongoose.connection.close();
  }
};

seedFines().catch((error) => {
  console.error('Error en el seeding de multas:', error.message);
  process.exitCode = 1;
});
