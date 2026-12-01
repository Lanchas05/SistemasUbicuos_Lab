const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Accident = require('../models/Accident');
const { utmToWgs84 } = require('../utils/utmToWgs84');

const SOURCE_COLLECTION = 'Anthem_CTC_Accidentalidad';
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
 * El _id del dataset viene como string entre comillas (\"6afb...\").
 */
const cleanId = (value) => String(value).trim().replace(/^"+|"+$/g, '');

const toNonNegativeNumber = (value) => {
  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : undefined;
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

/**
 * Transforma un documento crudo de accidentalidad en un Accident normalizado.
 */
const toAccident = (raw) => {
  const coordinates = utmToWgs84(raw.coordenada_x_utm, raw.coordenada_y_utm);

  if (!coordinates || raw._id === undefined || raw._id === null) {
    return null;
  }

  const accidentId = cleanId(raw._id);

  if (accidentId === '') {
    return null;
  }

  const accident = {
    accidentId,
    location: {
      type: 'Point',
      coordinates
    }
  };

  const date = toDate(firstValue(raw, ['fecha', 'date']));
  const time = toText(firstValue(raw, ['hora', 'time']));
  const district = toText(firstValue(raw, ['distrito', 'district']));
  const districtCode = toNonNegativeNumber(firstValue(raw, ['cod_distrito', 'districtCode']));
  const numExpediente = toText(firstValue(raw, ['num_expediente', 'numExpediente']));
  const address = toText(firstValue(raw, ['localizacion', 'localización', 'direccion', 'address']));
  const accidentType = toText(firstValue(raw, ['tipo_accidente', 'accidentType']));
  const severity = toText(firstValue(raw, ['lesividad', 'gravedad', 'severidad', 'severity']));
  const weatherCondition = toText(
    firstValue(raw, [
      'estado_meteorológico',
      'estado_meteorologico',
      'estado_meteorolingico',
      'weatherCondition'
    ])
  );
  const vehicleType = toText(firstValue(raw, ['tipo_vehiculo', 'tipo_vehículo', 'vehicleType']));
  const personType = toText(firstValue(raw, ['tipo_persona', 'personType']));
  const ageRange = toText(firstValue(raw, ['rango_edad', 'ageRange']));
  const sex = toText(firstValue(raw, ['sexo', 'sex']));
  const lesionCode = toText(firstValue(raw, ['cod_lesividad', 'lesionCode']));
  const alcoholPositive = toText(firstValue(raw, ['positiva_alcohol', 'alcoholPositive']));
  const drugPositive = toText(firstValue(raw, ['positiva_droga', 'drugPositive']));
  const injuries = toNonNegativeNumber(
    firstValue(raw, ['heridos', 'numero_heridos', 'n_heridos', 'injuries'])
  );
  const fatalities = toNonNegativeNumber(
    firstValue(raw, ['fallecidos', 'muertos', 'numero_fallecidos', 'fatalities'])
  );

  if (numExpediente !== undefined) accident.numExpediente = numExpediente;
  if (date !== undefined) accident.date = date;
  if (time !== undefined) accident.time = time;
  if (district !== undefined) accident.district = district;
  if (districtCode !== undefined) accident.districtCode = districtCode;
  if (address !== undefined) accident.address = address;
  if (accidentType !== undefined) accident.accidentType = accidentType;
  if (severity !== undefined) accident.severity = severity;
  if (weatherCondition !== undefined) accident.weatherCondition = weatherCondition;
  if (vehicleType !== undefined) accident.vehicleType = vehicleType;
  if (personType !== undefined) accident.personType = personType;
  if (ageRange !== undefined) accident.ageRange = ageRange;
  if (sex !== undefined) accident.sex = sex;
  if (lesionCode !== undefined) accident.lesionCode = lesionCode;
  if (alcoholPositive !== undefined) accident.alcoholPositive = alcoholPositive;
  if (drugPositive !== undefined) accident.drugPositive = drugPositive;
  if (injuries !== undefined) accident.injuries = injuries;
  if (fatalities !== undefined) accident.fatalities = fatalities;

  return accident;
};

const seedAccidents = async () => {
  await connectDB();

  try {
    const source = mongoose.connection.db.collection(SOURCE_COLLECTION);

    if ((await source.estimatedDocumentCount()) === 0) {
      throw new Error(`La colección fuente ${SOURCE_COLLECTION} está vacía o no existe`);
    }

    await Accident.syncIndexes();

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

    const cursor = source.find({
      coordenada_x_utm: { $exists: true, $ne: null },
      coordenada_y_utm: { $exists: true, $ne: null }
    });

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
          console.log(`   ... procesados ${read} (insertados: ${inserted}, actualizados: ${updated})`);
        }
      }
    }

    await flushBatch();

    const total = await Accident.countDocuments();

    console.log('\n===== RESUMEN DEL SEEDING DE ACCIDENTES =====');
    console.log(`Fuente:            ${SOURCE_COLLECTION}`);
    console.log(`Leídos:            ${read}`);
    console.log(`Descartados:       ${skipped}`);
    console.log(`Insertados:        ${inserted}`);
    console.log(`Actualizados:      ${updated}`);
    console.log(`Total en accidents: ${total}`);
  } finally {
    await mongoose.connection.close();
    console.log('🔒 Conexión cerrada correctamente');
  }
};

seedAccidents().catch((error) => {
  console.error('❌ Error en el seeding de accidentes:', error.message);
  process.exitCode = 1;
});
