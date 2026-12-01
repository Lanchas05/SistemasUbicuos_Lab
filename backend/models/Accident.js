const mongoose = require('mongoose');

const accidentSchema = new mongoose.Schema({
  accidentId: {
    type: String,
    required: [true, 'El identificador del accidente es obligatorio'],
    unique: true,
    trim: true
  },
  numExpediente: {
    type: String,
    trim: true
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
  districtCode: {
    type: Number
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
  personType: {
    type: String,
    trim: true
  },
  ageRange: {
    type: String,
    trim: true
  },
  sex: {
    type: String,
    trim: true
  },
  lesionCode: {
    type: String,
    trim: true
  },
  alcoholPositive: {
    type: String,
    trim: true
  },
  drugPositive: {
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
      required: true,
      default: 'Point'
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
