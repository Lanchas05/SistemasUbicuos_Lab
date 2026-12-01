const mongoose = require('mongoose');

const accidentSchema = new mongoose.Schema({
  accidentId: {
    type: String,
    trim: true,
    index: true
  },
  date: {
    type: Date
  },
  time: {
    type: String,
    trim: true
  },
  district: {
    type: String,
    trim: true
  },
  address: {
    type: String,
    trim: true
  },
  accidentType: {
    type: String,
    trim: true
  },
  severity: {
    type: String,
    trim: true
  },
  weatherCondition: {
    type: String,
    trim: true
  },
  vehicleType: {
    type: String,
    trim: true
  },
  injuries: {
    type: Number,
    min: 0
  },
  fatalities: {
    type: Number,
    min: 0
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      required: true
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (coordinates) =>
          Array.isArray(coordinates) &&
          coordinates.length === 2 &&
          Number.isFinite(coordinates[0]) &&
          Number.isFinite(coordinates[1]) &&
          coordinates[0] >= -180 &&
          coordinates[0] <= 180 &&
          coordinates[1] >= -90 &&
          coordinates[1] <= 90,
        message: 'Las coordenadas deben ser [longitud, latitud] en rangos GeoJSON válidos'
      }
    }
  }
});

accidentSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('Accident', accidentSchema);
