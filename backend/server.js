const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const riskRoutes = require('./routes/riskRoutes');

const app = express();

app.use(cors());
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/risk', riskRoutes);

app.use((req, res) => {
  res.status(404).json({ message: 'Ruta no encontrada' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const status = error.status === 400 ? 400 : 500;
  if (status === 500) {
    console.error('Error en la solicitud:', error);
  }
  return res.status(status).json({
    message: status === 400 ? 'Solicitud JSON inválida' : 'Error interno del servidor'
  });
});

const startServer = async () => {
  await connectDB();
  const port = process.env.PORT || 4000;
  app.listen(port, () => {
    console.log(`VialSafe API escuchando en el puerto ${port}`);
  });
};

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
