const fs = require('fs');
const path = require('path');
const { TableClient } = require('@azure/data-tables');
const bcrypt = require('bcryptjs');

const PARTITION = 'user';
const TABLE_NAME = process.env.AUTH_TABLE_NAME || 'users';
const LOCAL_FILE = process.env.AUTH_USERS_FILE || path.join(__dirname, '..', '..', '.auth-users.json');

let tablePromise = null;

function tableConnection() {
  return String(process.env.AUTH_TABLE_CONNECTION_STRING || '');
}

function isProductionHost() {
  return Boolean(process.env.WEBSITE_SITE_NAME || process.env.WEBSITE_INSTANCE_ID);
}

function useFileStore() {
  return !tableConnection() && !isProductionHost();
}

async function tableClient() {
  if (!tableConnection()) {
    throw new Error('AUTH_TABLE_CONNECTION_STRING belum diset');
  }

  if (!tablePromise) {
    const client = TableClient.fromConnectionString(tableConnection(), TABLE_NAME);
    tablePromise = client
      .createTable()
      .catch((error) => {
        if (error?.statusCode !== 409) throw error;
      })
      .then(() => client);
  }

  return tablePromise;
}

function readLocal() {
  try {
    const raw = fs.readFileSync(LOCAL_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

function writeLocal(users) {
  fs.mkdirSync(path.dirname(LOCAL_FILE), { recursive: true });
  const temp = `${LOCAL_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(users, null, 2));
  fs.renameSync(temp, LOCAL_FILE);
}

function fromEntity(entity) {
  if (!entity) return null;

  let roles = [];
  try {
    roles = JSON.parse(entity.roles || '[]');
  } catch {
    roles = [];
  }

  return {
    username: entity.rowKey,
    name: entity.name || entity.rowKey,
    passwordHash: entity.passwordHash,
    roles: Array.isArray(roles) ? roles : [],
    createdAt: entity.createdAt || null
  };
}

function toEntity(user) {
  return {
    partitionKey: PARTITION,
    rowKey: user.username,
    name: user.name,
    passwordHash: user.passwordHash,
    roles: JSON.stringify(user.roles || []),
    createdAt: user.createdAt || new Date().toISOString()
  };
}

async function getUser(username) {
  const key = String(username || '').trim().toLowerCase();
  if (!key) return null;

  if (useFileStore()) {
    return readLocal()[key] || null;
  }

  const client = await tableClient();
  try {
    return fromEntity(await client.getEntity(PARTITION, key));
  } catch (error) {
    if (error?.statusCode === 404) return null;
    throw error;
  }
}

async function createUser({ username, name, passwordHash, roles }) {
  const key = String(username || '').trim().toLowerCase();
  const user = {
    username: key,
    name: String(name || key).trim() || key,
    passwordHash,
    roles: Array.isArray(roles) ? roles : [],
    createdAt: new Date().toISOString()
  };

  if (useFileStore()) {
    const users = readLocal();
    if (users[key]) {
      const error = new Error('Username sudah dipakai');
      error.code = 'USER_EXISTS';
      throw error;
    }
    users[key] = user;
    writeLocal(users);
    return user;
  }

  const client = await tableClient();
  try {
    await client.createEntity(toEntity(user));
    return user;
  } catch (error) {
    if (error?.statusCode === 409) {
      const conflict = new Error('Username sudah dipakai');
      conflict.code = 'USER_EXISTS';
      throw conflict;
    }
    throw error;
  }
}

async function hashPassword(password) {
  return bcrypt.hash(String(password), 10);
}

async function verifyPassword(password, passwordHash) {
  return bcrypt.compare(String(password), String(passwordHash || ''));
}

function publicUser(user) {
  if (!user) return null;
  return {
    username: user.username,
    name: user.name,
    roles: Array.isArray(user.roles) ? user.roles : []
  };
}

async function seedDefaultUsers() {
  const enabled =
    String(process.env.AUTH_SEED_USERS || '').toLowerCase() === 'true';
  if (!enabled) return { seeded: [] };

  const accounts = [
    {
      username: process.env.AUTH_SEED_GOV_USER || 'pemerintah',
      password: process.env.AUTH_SEED_GOV_PASSWORD || 'georisk2026',
      name: 'Akses Pemerintah',
      roles: ['pemerintah']
    },
    {
      username: process.env.AUTH_SEED_ADMIN_USER || 'admin',
      password: process.env.AUTH_SEED_ADMIN_PASSWORD || 'admin2026',
      name: 'Akses Admin',
      roles: ['admin', 'pemerintah']
    }
  ];

  const seeded = [];
  for (const account of accounts) {
    const key = account.username.trim().toLowerCase();
    if (!key) continue;
    const existing = await getUser(key);
    if (existing) continue;

    await createUser({
      username: key,
      name: account.name,
      passwordHash: await hashPassword(account.password),
      roles: account.roles
    });
    seeded.push(key);
  }

  return { seeded };
}

module.exports = {
  getUser,
  createUser,
  hashPassword,
  verifyPassword,
  publicUser,
  seedDefaultUsers,
  useFileStore,
  LOCAL_FILE
};
