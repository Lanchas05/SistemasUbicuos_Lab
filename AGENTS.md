# Contexto del Proyecto: VialSafe (MERN Stack)

## Visión General
Aplicación web Full Stack sensible al contexto para la seguridad vial en Madrid (accidentalidad, multas y sensores de tráfico).
- **Stack obligatorio:** MongoDB Atlas (Mongoose), Express.js, React.js, Node.js (Pila MERN).
- **Arquitectura:** Repositorio desacoplado en `/backend` (API REST JSON pura) y `/frontend` (SPA React).

## División de Responsabilidades (actualizada 2026-12-01)
- **Carlos:** Toda la **persistencia e ingesta de datos**. Modelos `User.js`, `TrafficSensor.js`, `Accident.js` y `Fine.js`; conexión a Atlas (`config/db.js`); scripts de normalización `seedSensors.js`, `seedAccidents.js` y `seedFines.js`; autenticación JWT/bcryptjs y geolocalización.
- **Alex:** Mapas, heatmaps y visualización en el frontend React, más los endpoints de consulta que necesiten esas vistas.

### Cambio de alcance (vigente)
- La restricción anterior sobre `Accident.js`, `Fine.js`, `seedAccidents.js` y `seedFines.js` **queda levantada**.
- Carlos es el único responsable de la ingesta y normalización de los tres datasets (sensores, accidentes y multas). Alex puede leer y consumir esas colecciones, pero no modificarlas sin coordinarlo.

## Reglas Técnicas Inquebrantables
1. **Base de datos:** Siempre usar `process.env.DB_URI` via `dotenv`. Nunca hardcodear credenciales.
2. **Índices Geoespaciales:** Todo esquema con coordenadas debe usar el formato GeoJSON (`type: { type: String, enum: ['Point'], required: true }, coordinates: { type: [Number], required: true }`) con índice `2dsphere` (`[longitud, latitud]`).
3. **Seguridad:** Contraseñas siempre hasheadas con `bcryptjs` antes de guardar (`pre('save')` hook).
4. **Origen de datos:** Los datasets en bruto viven en MongoDB Atlas (colecciones `Anthem_CTC_*`). No se leen CSV locales.
5. **Coordenadas:** Los datasets de Madrid vienen en **UTM 30N (EPSG:25830)**; deben convertirse a WGS84 `[longitud, latitud]` con `proj4` antes de guardarlas (`backend/utils/utmToWgs84.js`). Se descartan las coordenadas nulas, no numéricas o fuera de Madrid.
6. **Idempotencia:** Todo seeding usa `bulkWrite` con `updateOne` + `upsert: true` por identificador único, `syncIndexes()` y cierre limpio de la conexión.
7. **Propiedad de archivos:** Ya no hay archivos vetados; cualquier cambio en modelos o seeds debe reflejarse en `config/AGENT_STATE.json`.
