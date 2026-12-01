const mongoose = require('mongoose');

const fineSchema = new mongoose.Schema({
  fineId: {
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
  violationCode: {
    type: String,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  amount: {
    type: Number,
    min: 0
  },
  vehicleType: {
    type: String,
    trim: true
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

fineSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('Fine', fineSchema);
