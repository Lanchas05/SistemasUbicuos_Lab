const jwt = require('jsonwebtoken');
const User = require('../models/User');

const protect = async (req, res, next) => {
  const authorization = req.get('Authorization');
  const match = authorization && authorization.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    return res.status(401).json({ message: 'Se requiere un token Bearer válido' });
  }

  if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET no está configurada');
    return res.status(500).json({ message: 'La autenticación no está configurada' });
  }

  try {
    const payload = jwt.verify(match[1], process.env.JWT_SECRET);
    if (typeof payload === 'string' || !payload.userId) {
      return res.status(401).json({ message: 'Token inválido' });
    }

    const user = await User.findById(payload.userId);
    if (!user) {
      return res.status(401).json({ message: 'Token inválido: usuario no encontrado' });
    }

    req.user = user;
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({ message: 'Token inválido o expirado' });
    }
    return next(error);
  }
};

const authorizeRoles = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Autenticación requerida' });
  }

  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'No tienes permisos para acceder a este recurso' });
  }

  return next();
};

module.exports = { protect, authorizeRoles };
