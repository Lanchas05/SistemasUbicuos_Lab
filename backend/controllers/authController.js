const jwt = require('jsonwebtoken');
const User = require('../models/User');

const createToken = (userId) => jwt.sign(
  { userId: userId.toString() },
  process.env.JWT_SECRET,
  { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
);

const register = async (req, res) => {
  const { username, email, password } = req.body || {};

  if (
    typeof username !== 'string' ||
    !username.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    return res.status(400).json({ message: 'username, email y password son obligatorios' });
  }

  try {
    if (!process.env.JWT_SECRET) {
      console.error('JWT_SECRET no está configurada');
      return res.status(500).json({ message: 'La autenticación no está configurada' });
    }

    const user = await User.create({ username, email, password });
    return res.status(201).json({
      token: createToken(user._id),
      user
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'El nombre de usuario o email ya está registrado' });
    }
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: error.message });
    }
    console.error('Error al registrar usuario:', error);
    return res.status(500).json({ message: 'No se pudo registrar el usuario' });
  }
};

const login = async (req, res) => {
  const { email, password } = req.body || {};

  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'email y password son obligatorios' });
  }

  try {
    if (!process.env.JWT_SECRET) {
      console.error('JWT_SECRET no está configurada');
      return res.status(500).json({ message: 'La autenticación no está configurada' });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Email o contraseña incorrectos' });
    }

    return res.json({
      token: createToken(user._id),
      user
    });
  } catch (error) {
    console.error('Error al iniciar sesión:', error);
    return res.status(500).json({ message: 'No se pudo iniciar sesión' });
  }
};

const profile = (req, res) => res.json({ user: req.user });

module.exports = { register, login, profile };
