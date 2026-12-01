const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Fine = require('../models/Fine');
const { utmToWgs84 } = require('../utils/utmToWgs84');

// Colecciones reales del dataset: Anthem_CTC_Multas_XXX (puede haber varias).
const SOURCE_COLLECTION_PATTERN = /^Anthem_CTC_Multas/i;
const BATCH_SIZE = 1000;

/**
 * Devuelve el primer valor no nulo de una lista de posibles nombres de campo.
 */
const firstValue = (document, fieldNames) => {
  for (const fieldName of fieldNames) {
    if (document[fieldName] !== undefined && document[fieldName] !== null) {
      return document[fieldName];
    }
  }

  return undefined;
};

/**
 * Busca una clave ignorando espacios sobrantes del dataset:
 * "COORDENADA-Y                    " -> "COORDENADA-Y".
 */
const findKey = (document, expectedKey) => {
  const normalized = expectedKey.toUpperCase();

  return Object.keys(document).find(
    (key) => key.trim().toUpperCase() === normalized
  );
};

/**
 * Texto limpio: recorta espacios y descarta los "null" textuales del dataset.
 */
const toText = (value) => {
  if (value === undefined || value === null) {
    return undefined;
  }

  const text = String(value).trim();

  if (text === '' || text.toLowerCase() === 'null') {
    return undefined;
  }

  return text;
};

/**
 * El _id del dataset viene como string entre comillas (\"6afc...\").
 */
const cleanId = (value) => String(value).trim().replace(/^"+|"+$/g, '');

const toNonNegativeNumber = (value) => {
  if (value === undefined || value === null || String(value).trim() === '') {
    return undefined;
  }

  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};

/**
 * Construye una fecha a partir de MES (1-12) y ANIO del dataset.
 */
const toDateFromParts = (month, year) => {
  const monthNumber = toNonNegativeNumber(month);
  const yearNumber = toNonNegativeNumber(year);

  if (monthNumber === undefined || yearNumber === undefined) {
    return undefined;
  }

  const date = new Date(Date.UTC(yearNumber, monthNumber - 1, 1));
  return Number.isNaN(date.getTime()) ? undefined : date;
};

/**
 * El dataset guarda la hora como decimal de hora (7.4 -> 07:24:00).
 */
const toTimeFromDecimal = (value) => {
  const hours = toNonNegativeNumber(value);

  if (hours === undefined || hours >= 24) {
    return undefined;
  }

  const wholeHours = Math.floor(hours);
  const minutes = Math.round((hours - wholeHours) * 60);

  const pad = (number) => String(number).padStart(2, '0');

  if (minutes === 60) {
    return `${pad(wholeHours + 1)}:00:00`;
  }

  return `${pad(wholeHours)}:${pad(minutes)}:00`;
};

/**
 * Transforma un documento crudo de multas en un Fine normalizado.
 */
const toFine = (raw, sourceCollection) => {
  const xKey = findKey(raw, 'COORDENADA-X');
  const yKey = findKey(raw, 'COORDENADA-Y');
  const coordinates = xKey && yKey ? utmToWgs84(raw[xKey], raw[yKey]) : null;

  if (!coordinates || raw._id === undefined || raw._id === null) {
    return null;
  }

  const fineId = cleanId(raw._id);

  if (fineId === '') {
    return null;
  }

  const fine = {
    fineId: `${sourceCollection}:${fineId}`,
    location: {
      type: 'Point',
      coordinates
    }
  };

  const date = toDateFromParts(raw.MES, raw.ANIO);
  const time = toTimeFromDecimal(raw.HORA);
  const address = toText(raw.LUGAR);
  const qualification = toText(raw.CALIFICACION);
  const description = toText(firstValue(raw, ['HECHO-BOL', 'HECHO_BOL', 'HECHO']));
  const amount = toNonNegativeNumber(firstValue(raw, ['IMP_BOL', 'IMPORTE']));
  const points = toNonNegativeNumber(firstValue(raw, ['PUNTOS']));
  const discount = toText(firstValue(raw, ['DESCUENTO', 'discount']));
  const complainant = toText(firstValue(raw, ['DENUNCIANTE', 'complainant']));

  if (date !== undefined) fine.date = date;
  if (time !== undefined) fine.time = time;
  if (address !== undefined) fine.address = address;
  if (qualification !== undefined) fine.qualification = qualification;
  if (description !== undefined) fine.description = description;
  if (amount !== undefined) fine.amount = amount;
  if (points !== undefined) fine.points = points;
  if (discount !== undefined) fine.discount = discount;
  if (complainant !== undefined) fine.complainant = complainant;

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
      throw new Error('No se encontraron colecciones fuente Anthem_CTC_Multas*');
    }

    await Fine.syncIndexes();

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

          if (read % 20000 === 0) {
            console.log(`   ... procesados ${read} (insertados: ${inserted}, actualizados: ${updated})`);
          }
        }
      }
    }

    await flushBatch();

    const total = await Fine.countDocuments();

    console.log('\n===== RESUMEN DEL SEEDING DE MULTAS =====');
    console.log(`Colecciones fuente: ${collectionNames.join(', ')}`);
    console.log(`Leídos:             ${read}`);
    console.log(`Descartados:        ${skipped}`);
    console.log(`Insertados:         ${inserted}`);
    console.log(`Actualizados:       ${updated}`);
    console.log(`Total en fines:     ${total}`);
  } finally {
    await mongoose.connection.close();
    console.log('🔒 Conexión cerrada correctamente');
  }
};

seedFines().catch((error) => {
  console.error('❌ Error en el seeding de multas:', error.message);
  process.exitCode = 1;
});
