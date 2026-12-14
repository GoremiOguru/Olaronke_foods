import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { loadDB, saveDB, syncCloudDB, mergeDishesWithDefaults } from '../server/data/db.js';
import { isSupabaseConfigured, supabase, saveSupabaseRecord } from '../server/data/supabaseDb.js';

const JWT_SECRET = 'bfeastas-campus-secret-key-2026';
const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Helper authentication middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ message: 'Authentication required' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ message: 'Invalid or expired session token' });
    req.user = user;
    next();
  });
}

// Resilient authentication middleware for order placement, offline syncing, and counter sales
function authenticateOrderRequest(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (token) {
    jwt.verify(token, JWT_SECRET, (err, user) => {
      if (!err && user) {
        req.user = user;
        return next();
      }
      // If token expired but request is a synced offline order or walk-in sale, proceed with fallback
      if (req.body?.isOfflineOrder || req.body?.isWalkInSale) {
        req.user = {
          id: req.body.studentId || (req.body.isWalkInSale ? 'usr-student-walkin' : 'usr-student-offline'),
          name: req.body.studentName || req.body.customerName || (req.body.isWalkInSale ? 'Walk-in Cash Customer' : 'Student (Offline)'),
          email: req.body.studentEmail || (req.body.isWalkInSale ? 'walkin@topfaith.edu.ng' : 'offline@topfaith.edu.ng'),
          role: req.body.isWalkInSale ? 'admin' : 'student'
        };
        return next();
      }
      return res.status(403).json({ message: 'Invalid or expired session token' });
    });
  } else {
    // No token provided: allow offline sync orders and counter walk-in sales with customer details
    if (req.body?.isOfflineOrder || req.body?.isWalkInSale) {
      req.user = {
        id: req.body.studentId || (req.body.isWalkInSale ? 'usr-student-walkin' : 'usr-student-offline'),
        name: req.body.studentName || req.body.customerName || (req.body.isWalkInSale ? 'Walk-in Cash Customer' : 'Student (Offline)'),
        email: req.body.studentEmail || (req.body.isWalkInSale ? 'walkin@topfaith.edu.ng' : 'offline@topfaith.edu.ng'),
        role: req.body.isWalkInSale ? 'admin' : 'student'
      };
      return next();
    }
    return res.status(401).json({ message: 'Authentication required' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin' && req.user?.role !== 'superadmin') {
    return res.status(403).json({ message: 'Access denied. Administrator privileges required.' });
  }
  next();
}

// Health check endpoint
app.get(['/api/health', '/health', '/api', '/'], (req, res) => {
  return res.json({ status: 'ok', message: "B'feastas Serverless API is active and responsive." });
});

app.get(['/api/debug-supabase', '/debug-supabase'], async (req, res) => {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_PROJECT_URL || process.env.POSTGRES_URL || '';
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || process.env.SUPABASE_SECRET_KEY || '';

  let dbTestResult = null;
  let dbTestError = null;

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.from('dishes').select('id, name').limit(5);
      if (error) {
        dbTestError = error.message;
      } else {
        dbTestResult = data;
      }
    } catch (err) {
      dbTestError = err.message;
    }
  }

  return res.json({
    isSupabaseConfigured,
    hasUrl: Boolean(url),
    urlLength: url.length,
    urlPreview: url ? url.substring(0, 15) + '...' : 'none',
    hasKey: Boolean(key),
    keyLength: key.length,
    dbTestError,
    dbTestResultCount: Array.isArray(dbTestResult) ? dbTestResult.length : null,
    dbTestResult,
    envKeysPresent: Object.keys(process.env).filter(k => k.toLowerCase().includes('supabase') || k.toLowerCase().includes('postgres') || k.toLowerCase().includes('database'))
  });
});

// -------------------------------------------------------------
// IMAGE UPLOAD ROUTE
// -------------------------------------------------------------
app.post(['/api/upload', '/upload'], authenticateToken, requireAdmin, (req, res) => {
  const { imageData } = req.body;

  if (!imageData) {
    return res.status(400).json({ message: 'No image file data provided' });
  }

  // Return the base64 data URL directly to ensure instant rendering in production
  return res.status(201).json({
    imageUrl: imageData,
    message: 'Product photo uploaded successfully!'
  });
});

// -------------------------------------------------------------
// AUTHENTICATION ROUTES
// -------------------------------------------------------------
const AUTHORIZED_ADMIN_EMAILS = new Set(['admin@olaronke.com', 'mrsolaronke@owner.com']);

app.post(['/api/auth/register', '/auth/register'], (req, res) => {
  const { name, email, password, role } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ message: 'Name, email, and password are required.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  let userRole = role === 'admin' ? 'admin' : 'student';

  if (userRole === 'admin' || AUTHORIZED_ADMIN_EMAILS.has(cleanEmail)) {
    return res.status(403).json({
      message: 'Admin portal access is restricted to authorized cafeteria staff accounts only. Please sign in directly.'
    });
  } else {
    const domainRequirement = '@topfaith.edu.ng';
    if (!cleanEmail.endsWith(domainRequirement)) {
      return res.status(400).json({
        message: `Student registration requires an email ending with ${domainRequirement}`
      });
    }
  }

  if (password.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
  }

  const db = loadDB();
  const existingUser = db.users.find(u => u.email.toLowerCase() === cleanEmail);
  if (existingUser) {
    return res.status(400).json({ message: 'An account with this email address already exists.' });
  }

  const salt = bcrypt.genSaltSync(10);
  const passwordHash = bcrypt.hashSync(password, salt);
  const newUser = {
    id: `usr-${userRole}-${Date.now()}`,
    name: name.trim(),
    email: cleanEmail,
    passwordHash,
    role: userRole,
    lastLogin: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };

  db.users.push(newUser);
  saveDB(db);

  const token = jwt.sign(
    { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role },
    JWT_SECRET,
    { expiresIn: '30d' }
  );

  return res.status(201).json({
    token,
    user: {
      id: newUser.id,
      name: newUser.name,
      email: newUser.email,
      role: newUser.role
    }
  });
});

app.post(['/api/auth/login', '/auth/login'], (req, res) => {
  const { email, password, userVault } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Please provide email and password.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const db = loadDB();
  let user = db.users.find(u => u.email.toLowerCase() === cleanEmail);

  const isAuthorizedAdmin = AUTHORIZED_ADMIN_EMAILS.has(cleanEmail);

  if (isAuthorizedAdmin) {
    // Strictly allow only admin@olaronke.com and mrsolaronke@owner.com with password bfeastas123
    if (password !== 'bfeastas123') {
      return res.status(401).json({ message: 'Invalid admin email or password.' });
    }
    if (!user) {
      const isOwner = cleanEmail === 'mrsolaronke@owner.com';
      user = {
        id: isOwner ? 'usr-owner-mrsolaronke' : 'usr-admin-custom-1',
        name: isOwner ? 'Mrs. Olaronke Ogidan (Owner)' : 'Cafeteria Admin Staff',
        email: cleanEmail,
        passwordHash: bcrypt.hashSync('bfeastas123', 10),
        role: isOwner ? 'superadmin' : 'admin',
        createdAt: new Date().toISOString(),
        lastLogin: new Date().toISOString()
      };
      db.users.push(user);
      saveDB(db);
    }
  } else {
    // Block any unauthorized account trying to log in with admin/superadmin privileges
    if (user && (user.role === 'admin' || user.role === 'superadmin')) {
      return res.status(403).json({ message: 'This admin account is not authorized. Use the official cafeteria admin credentials.' });
    }

    // Student @topfaith.edu.ng login/auto-provision
    if (!user && cleanEmail.endsWith('@topfaith.edu.ng')) {
      user = {
        id: `usr-student-${Date.now()}`,
        name: 'Topfaith Student',
        email: cleanEmail,
        passwordHash: bcrypt.hashSync(password, bcrypt.genSaltSync(10)),
        role: 'student',
        createdAt: new Date().toISOString(),
        lastLogin: new Date().toISOString()
      };
      db.users.push(user);
      saveDB(db);
    }

    if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
      return res.status(401).json({ message: 'Invalid email or password credentials.' });
    }
  }

  user.lastLogin = new Date().toISOString();
  saveDB(db);

  const token = jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '30d' }
  );

  return res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  });
});

app.get(['/api/auth/me', '/auth/me'], authenticateToken, (req, res) => {
  const db = loadDB();
  const user = db.users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ message: 'User not found' });

  return res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }
  });
});

app.post(['/api/auth/reset-password', '/auth/reset-password'], (req, res) => {
  const { email, newPassword, userVault } = req.body;

  if (!email || !newPassword) {
    return res.status(400).json({ message: 'Please provide email and new password.' });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const db = loadDB();
  let user = db.users.find(u => u.email.toLowerCase() === cleanEmail);

  if (!user) {
    // Only allow auto-provision on reset for student @topfaith.edu.ng emails (never admin)
    const isStudentEmail = cleanEmail.endsWith('@topfaith.edu.ng');

    if (isStudentEmail) {
      user = {
        id: `usr-student-${Date.now()}`,
        name: 'Topfaith Student',
        email: cleanEmail,
        passwordHash: bcrypt.hashSync(newPassword, bcrypt.genSaltSync(10)),
        role: 'student',
        createdAt: new Date().toISOString(),
        lastLogin: new Date().toISOString()
      };
      db.users.push(user);
      saveDB(db);
    }
  }

  if (!user) {
    return res.status(404).json({ message: 'No registered user found with this email address.' });
  }

  const salt = bcrypt.genSaltSync(10);
  user.passwordHash = bcrypt.hashSync(newPassword, salt);
  saveDB(db);

  return res.json({ message: 'Password reset successfully! You can now log in with your new password.' });
});

app.post(['/api/auth/change-password', '/auth/change-password'], authenticateToken, (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: 'Please provide current and new passwords.' });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ message: 'New password must be at least 6 characters long.' });
  }

  const db = loadDB();
  const user = db.users.find(u => u.id === req.user.id);

  if (!user || !bcrypt.compareSync(currentPassword, user.passwordHash)) {
    return res.status(400).json({ message: 'Incorrect current password.' });
  }

  const salt = bcrypt.genSaltSync(10);
  user.passwordHash = bcrypt.hashSync(newPassword, salt);
  saveDB(db);

  return res.json({ message: '🎉 Password updated successfully!' });
});

app.get(['/api/admin/staff', '/admin/staff'], authenticateToken, requireAdmin, (req, res) => {
  const db = loadDB();
  const staffList = db.users
    .filter(u => u.role === 'admin' || u.role === 'superadmin')
    .map(u => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      lastLogin: u.lastLogin || u.createdAt
    }));

  return res.json(staffList);
});

// -------------------------------------------------------------
// DISHES & INVENTORY ROUTES
// -------------------------------------------------------------
app.get(['/api/dishes', '/dishes'], async (req, res) => {
  // Edge CDN cache: 25s fresh, 120s stale-while-revalidate to dramatically reduce Fast Origin Transfer
  res.setHeader('Cache-Control', 'public, s-maxage=25, stale-while-revalidate=120');
  let db = await syncCloudDB();

  if (isSupabaseConfigured && supabase) {
    try {
      try {
        const settingsRes = await supabase.from('settings').select('*').limit(1);
        if (!settingsRes.error && settingsRes.data?.[0]?.deletedDishIds) {
          db.deletedDishIds = settingsRes.data[0].deletedDishIds;
        }
      } catch (e) { }

      const { data, error } = await supabase.from('dishes').select('*');
      if (!error && Array.isArray(data)) {
        const sanitized = data.map(d => {
          const rawScoops = d.scoopsLeft !== undefined && d.scoopsLeft !== null ? d.scoopsLeft : d.scoopsleft;
          const parsedScoops = (rawScoops !== undefined && rawScoops !== null && !isNaN(Number(rawScoops))) ? Math.max(0, Number(rawScoops)) : 30;

          const rawAvailable = d.isAvailable !== undefined && d.isAvailable !== null ? d.isAvailable : d.isavailable;
          const parsedAvailable = rawAvailable !== undefined && rawAvailable !== null ? Boolean(rawAvailable) : (parsedScoops > 0);

          return {
            id: d.id,
            name: d.name,
            description: d.description || '',
            price: Number(d.price) || 500,
            scoopsLeft: parsedScoops,
            unitType: d.unitType || d.unittype || 'scoop',
            isAvailable: parsedAvailable && parsedScoops > 0,
            category: d.category || 'Rice Dishes',
            prepTime: d.prepTime || d.preptime || null,
            image: d.image || '/images/jollof_rice.png'
          };
        });

        // Calculate sales count per dish from orders history
        const dishSalesMap = {};
        if (Array.isArray(db.orders)) {
          db.orders.forEach(o => {
            if (o.status !== 'Cancelled') {
              (o.items || []).forEach(it => {
                const dId = it.dishId;
                const qty = Math.max(1, Number(it.scoops || 1));
                if (dId) {
                  dishSalesMap[dId] = (dishSalesMap[dId] || 0) + qty;
                }
              });
            }
          });
        }

        const mergedDishes = mergeDishesWithDefaults(sanitized, db.deletedDishIds).map(d => ({
          ...d,
          salesCount: dishSalesMap[d.id] || 0
        }));
        db.dishes = mergedDishes;

        // Auto-seed Supabase with baseline default dishes only if Supabase table is empty
        if (data.length === 0) {
          try {
            for (const dish of mergedDishes) {
              await saveSupabaseRecord('dishes', dish);
            }
          } catch (e) { }
        }

        return res.json(mergedDishes);
      }
    } catch (e) {
      console.warn('Supabase dishes fetch notice:', e.message);
    }
  }

  const dishSalesMap = {};
  if (Array.isArray(db.orders)) {
    db.orders.forEach(o => {
      if (o.status !== 'Cancelled') {
        (o.items || []).forEach(it => {
          const dId = it.dishId;
          const qty = Math.max(1, Number(it.scoops || 1));
          if (dId) {
            dishSalesMap[dId] = (dishSalesMap[dId] || 0) + qty;
          }
        });
      }
    });
  }

  const formattedLocalDishes = (db.dishes || []).map(d => ({
    ...d,
    salesCount: dishSalesMap[d.id] || 0
  }));

  return res.json(formattedLocalDishes);
});

app.post(['/api/dishes', '/dishes'], authenticateToken, requireAdmin, async (req, res) => {
  const { name, description, price, scoopsLeft, isAvailable, category, image, unitType, prepTime } = req.body;

  if (!name || price === undefined || scoopsLeft === undefined) {
    return res.status(400).json({ message: 'Dish name, price, and stock count are required.' });
  }

  const db = loadDB();
  const newDish = {
    id: req.body.id || `dish-${Date.now()}`,
    name: name.trim(),
    description: description?.trim() || '',
    price: Number(price),
    scoopsLeft: Number(scoopsLeft),
    unitType: unitType || (category === 'Drinks & Refreshments' ? 'bottle' : 'scoop'),
    isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true,
    category: category || 'Rice Dishes',
    prepTime: prepTime || null,
    image: image || '/images/jollof_rice.png'
  };

  db.dishes.push(newDish);
  saveDB(db);

  if (isSupabaseConfigured) {
    await saveSupabaseRecord('dishes', newDish);
  }

  return res.status(201).json(newDish);
});

app.patch(['/api/dishes/:id', '/dishes/:id'], authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { scoopsLeft, isAvailable, price, name, description, category, image, unitType, prepTime } = req.body;

  const db = loadDB();
  let dishIndex = db.dishes.findIndex(d => d.id === id);
  let dish = dishIndex !== -1 ? db.dishes[dishIndex] : null;

  // On cold serverless instances, custom dishes created earlier live in Supabase, not local memory
  if (!dish && isSupabaseConfigured && supabase) {
    try {
      const { data: supaDish } = await supabase.from('dishes').select('*').eq('id', id).maybeSingle();
      if (supaDish) {
        dish = {
          id: supaDish.id,
          name: supaDish.name,
          description: supaDish.description || '',
          price: Number(supaDish.price) || 500,
          scoopsLeft: Number(supaDish.scoopsLeft ?? supaDish.scoopsleft ?? 30),
          unitType: supaDish.unitType || supaDish.unittype || 'scoop',
          isAvailable: Boolean(supaDish.isAvailable ?? supaDish.isavailable ?? true),
          category: supaDish.category || 'Rice Dishes',
          prepTime: supaDish.prepTime || supaDish.preptime || null,
          image: supaDish.image || '/images/jollof_rice.png'
        };
      }
    } catch (e) {}
  }

  // If still not found but request has full dish fields, allow upsert so edits never fail with 404
  if (!dish && name) {
    dish = {
      id,
      name: name.trim(),
      description: (description || '').trim(),
      price: Number(price) || 500,
      scoopsLeft: Math.max(0, Number(scoopsLeft ?? 30)),
      unitType: unitType || 'scoop',
      isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true,
      category: category || 'Rice Dishes',
      prepTime: prepTime || null,
      image: image || '/images/jollof_rice.png'
    };
  }

  if (!dish) {
    return res.status(404).json({ message: 'Dish not found' });
  }

  if (scoopsLeft !== undefined) dish.scoopsLeft = Math.max(0, Number(scoopsLeft));
  if (isAvailable !== undefined) dish.isAvailable = Boolean(isAvailable);
  if (price !== undefined) dish.price = Number(price);
  if (name !== undefined) dish.name = name.trim();
  if (description !== undefined) dish.description = description.trim();
  if (category !== undefined) dish.category = category;
  if (image !== undefined) dish.image = image;
  if (unitType !== undefined) dish.unitType = unitType;
  if (prepTime !== undefined) dish.prepTime = prepTime;

  if (dishIndex !== -1) {
    db.dishes[dishIndex] = dish;
  } else {
    db.dishes.push(dish);
  }
  saveDB(db);

  if (isSupabaseConfigured) {
    await saveSupabaseRecord('dishes', dish);
  }

  return res.json(dish);
});

app.delete(['/api/dishes/:id', '/dishes/:id'], authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const db = loadDB();

  const targetDish = db.dishes.find(d => d.id === id || d.name?.toLowerCase().includes('test'));
  const targetName = targetDish ? targetDish.name : id;

  if (!db.deletedDishIds) db.deletedDishIds = [];
  if (!db.deletedDishIds.includes(id)) db.deletedDishIds.push(id);
  if (targetName && !db.deletedDishIds.includes(targetName)) db.deletedDishIds.push(targetName);

  db.dishes = db.dishes.filter(d => d.id !== id && d.name !== targetName);
  saveDB(db);

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('dishes').delete().eq('id', id);
      if (targetName) {
        await supabase.from('dishes').delete().ilike('name', `%${targetName}%`);
      }
      await saveSupabaseRecord('settings', { id: 1, deletedDishIds: db.deletedDishIds });
    } catch (e) { }
  }

  return res.json({ message: 'Dish deleted successfully' });
});

// -------------------------------------------------------------
// ORDERS ROUTES
// -------------------------------------------------------------
app.get(['/api/orders', '/orders'], authenticateToken, async (req, res) => {
  // Enable ETag revalidation so unchanged polls return 304 Not Modified (0 bytes body)
  res.setHeader('Cache-Control', 'private, no-cache');
  const stripItemImages = (items) => Array.isArray(items)
    ? items.map(({ image, ...rest }) => rest)
    : [];

  if (isSupabaseConfigured && supabase) {
    try {
      const isAdminRole = req.user.role === 'admin' || req.user.role === 'superadmin';
      const requestedLimit = Number(req.query.limit);
      const defaultLimit = isAdminRole ? 80 : 20;
      const orderLimit = Number.isInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, isAdminRole ? 250 : 50)
        : defaultLimit;

      let query = supabase.from('orders').select('*').order('createdAt', { ascending: false }).limit(orderLimit);
      if (!isAdminRole) {
        query = query.or(`studentId.eq.${req.user.id},studentEmail.ilike.${req.user.email}`);
      }
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        const formatted = data.map(o => ({
          ...o,
          items: stripItemImages(o.items),
          scheduledTime: o.scheduledTime || (Array.isArray(o.items) && o.items[0]?.scheduledTime) || null
        }));
        return res.json(formatted);
      }
    } catch (e) {
      console.warn('Supabase orders fetch notice:', e.message);
    }
  }
  const db = loadDB();
  if (req.user.role === 'admin' || req.user.role === 'superadmin') {
    const sorted = [...db.orders]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 80)
      .map(o => ({ ...o, items: stripItemImages(o.items) }));
    return res.json(sorted);
  } else {
    const studentOrders = db.orders
      .filter(o => o.studentId === req.user.id || o.studentEmail === req.user.email)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 20)
      .map(o => ({ ...o, items: stripItemImages(o.items) }));
    return res.json(studentOrders);
  }
});

app.post(['/api/orders', '/orders'], authenticateOrderRequest, async (req, res) => {
  const { items, includeTakeoutPack, plateSize, plateSizeName, takeoutFee: reqTakeoutFee, isHostelDelivery, hostelAddress, studentPhone, scheduledTime, pickupTime, scheduledPickupTime, mealInstructions } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Order items cannot be empty.' });
  }

  if (isHostelDelivery && (!hostelAddress || !hostelAddress.trim())) {
    return res.status(400).json({ message: 'Please specify your faculty building or hostel address for delivery.' });
  }

  const db = loadDB();

  // Idempotent check for offline orders re-synced by client to prevent duplicate inventory deductions
  const incomingId = req.body.id || req.body.orderId;
  if (incomingId) {
    const existingOrder = db.orders.find(o => o.id === incomingId);
    if (existingOrder) {
      return res.status(200).json(existingOrder);
    }
    if (isSupabaseConfigured && supabase) {
      try {
        const { data: supaExisting } = await supabase.from('orders').select('*').eq('id', incomingId).maybeSingle();
        if (supaExisting) {
          return res.status(200).json(supaExisting);
        }
      } catch (e) {}
    }
  }

  const sanitizedItems = [];
  let mealsTotal = 0;

  for (const item of items) {
    const scoops = Math.floor(Number(item.scoops));
    if (!Number.isInteger(scoops) || scoops < 1) {
      return res.status(400).json({ message: `Invalid portion/scoop quantity for "${item.dishName || item.dishId}". Must be at least 1.` });
    }

    const dish = db.dishes.find(d => d.id === item.dishId);
    if (!dish) {
      return res.status(400).json({ message: `Dish "${item.dishName || item.dishId}" is no longer on the menu.` });
    }
    if (!dish.isAvailable) {
      return res.status(400).json({ message: `Sorry, "${dish.name}" is currently unavailable.` });
    }
    if (dish.scoopsLeft < scoops) {
      return res.status(400).json({
        message: `Insufficient quantity for "${dish.name}". Only ${dish.scoopsLeft} ${dish.unitType || 'portions'} remaining!`
      });
    }

    const authoritativePrice = Number(dish.price);
    const itemSubtotal = authoritativePrice * scoops;
    mealsTotal += itemSubtotal;

    const { image: _ignoredImage, ...itemWithoutImage } = item;
    sanitizedItems.push({
      ...itemWithoutImage,
      dishId: dish.id,
      dishName: item.dishName || dish.name,
      price: authoritativePrice,
      scoops,
      subtotal: itemSubtotal
    });
  }

  // Live Supabase atomic stock check to prevent race conditions during high-volume campus rushes
  if (isSupabaseConfigured && supabase) {
    try {
      const dishIds = sanitizedItems.map(i => i.dishId);
      const { data: liveDishes } = await supabase.from('dishes').select('*').in('id', dishIds);
      if (Array.isArray(liveDishes) && liveDishes.length > 0) {
        for (const item of sanitizedItems) {
          const live = liveDishes.find(d => d.id === item.dishId);
          if (live) {
            const rawScoops = live.scoopsLeft !== undefined && live.scoopsLeft !== null ? live.scoopsLeft : live.scoopsleft;
            const liveScoops = (rawScoops !== undefined && rawScoops !== null) ? Number(rawScoops) : 30;
            if (liveScoops < item.scoops) {
              return res.status(400).json({
                message: `Insufficient quantity for "${live.name || item.dishName}". Only ${liveScoops} portion(s) remaining!`
              });
            }
          }
        }
      }
    } catch (e) {
      console.warn('Live stock verification fallback:', e.message);
    }
  }

  for (const item of sanitizedItems) {
    const dish = db.dishes.find(d => d.id === item.dishId);
    if (dish) {
      dish.scoopsLeft = Math.max(0, dish.scoopsLeft - item.scoops);
      if (dish.scoopsLeft === 0) {
        dish.isAvailable = false;
      }
      if (isSupabaseConfigured) {
        await saveSupabaseRecord('dishes', dish);
      }
    }
  }

  const activePlatesCount = req.body.plateCount ? Math.max(1, Number(req.body.plateCount)) : Math.max(1, new Set(sanitizedItems.map(i => i.plateNumber || 1)).size);
  const perPackPrice = Number(plateSize) || db.settings.takeoutPrice || 300;
  const takeoutFee = includeTakeoutPack !== false ? (reqTakeoutFee !== undefined ? reqTakeoutFee : (activePlatesCount * perPackPrice)) : 0;
  
  // Campus Delivery Pricing:
  // - Thomas Abraham Hall & Clock Hall: 1 plate = ₦400, 2 plates = ₦700, 3 plates = ₦1,000, >3 = +₦250/extra plate
  // - Maria/Mariam Abraham Hall & Psalm One Hall: 1 plate = ₦300, 2 plates = ₦500, 3 plates = ₦750, >3 = +₦250/extra plate
  // - Faculties: MASS & ENGINEERING = ₦700 (₦600 for 2+), others = ₦500 (₦400 for 2+)
  const addrLower = (hostelAddress || '').toLowerCase();
  let calculatedDeliveryFee = 0;
  if (isHostelDelivery) {
    if (addrLower.includes('thomas abraham') || addrLower.includes('clock hall')) {
      calculatedDeliveryFee = activePlatesCount === 1 ? 400 : activePlatesCount === 2 ? 700 : activePlatesCount === 3 ? 1000 : 1000 + (activePlatesCount - 3) * 250;
    } else if (addrLower.includes('maria abraham') || addrLower.includes('mariam abraham') || addrLower.includes('psalm one')) {
      calculatedDeliveryFee = activePlatesCount === 1 ? 300 : activePlatesCount === 2 ? 500 : activePlatesCount === 3 ? 750 : 750 + (activePlatesCount - 3) * 250;
    } else {
      const isSpecialFaculty = addrLower.includes('mass') || addrLower.includes('engineering');
      const baseDeliveryFee = isSpecialFaculty ? 700 : 500;
      const deliveryDiscount = activePlatesCount >= 2 ? 100 : 0;
      calculatedDeliveryFee = Math.max(0, baseDeliveryFee - deliveryDiscount);
    }
  }
  const deliveryFee = isHostelDelivery 
    ? (req.body.deliveryFee !== undefined ? Number(req.body.deliveryFee) : calculatedDeliveryFee) 
    : 0;
  const totalPrice = mealsTotal + takeoutFee + deliveryFee;

  let pickupCode = req.body.pickupCode ? String(req.body.pickupCode) : null;
  if (!pickupCode) {
    let todayCount = 0;
    if (isSupabaseConfigured && supabase) {
      try {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const { count } = await supabase.from('orders').select('*', { count: 'exact', head: true }).gte('createdAt', todayStart.toISOString());
        if (Number.isInteger(count)) todayCount = count;
      } catch (e) {}
    }
    if (todayCount === 0) {
      const todayStr = new Date().toDateString();
      todayCount = (db.orders || []).filter(o => o.createdAt && new Date(o.createdAt).toDateString() === todayStr).length;
    }
    pickupCode = `GEN-${String(todayCount + 1).padStart(3, '0')}`;
  } else if (!pickupCode.startsWith('GEN-') && /^\d+$/.test(pickupCode)) {
    pickupCode = `GEN-${pickupCode.padStart(3, '0')}`;
  }
  const orderId = incomingId || `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
  const finalScheduledTime = scheduledTime || pickupTime || scheduledPickupTime || null;

  const isAdminUser = req.user.role === 'admin' || req.user.role === 'superadmin';
  const isWalkInSale = Boolean(req.body.isWalkInSale || (isAdminUser && (req.body.paymentMethod === 'Cash' || req.body.paymentMethod === 'POS')));

  const studentId = isWalkInSale ? 'usr-student-walkin' : (req.body.studentId || req.user.id);
  const studentName = (isWalkInSale && req.body.customerName) 
    ? req.body.customerName.trim() 
    : (isWalkInSale ? 'Walk-in Cash Customer' : (req.body.studentName || req.user.name));
  const studentEmail = isWalkInSale ? 'walkin@topfaith.edu.ng' : (req.body.studentEmail || req.user.email);
  const paymentMethod = req.body.paymentMethod || (isWalkInSale ? 'Cash' : 'Bank Transfer');
  const paymentConfirmed = isWalkInSale ? true : (isAdminUser ? Boolean(req.body.paymentConfirmed) : false);
  const status = isWalkInSale ? (req.body.directCompleted ? 'Completed' : 'Preparing') : 'Pending Payment Verification';

  const newOrder = {
    id: orderId,
    pickupCode,
    studentId,
    studentName,
    studentEmail,
    studentPhone: (studentPhone || req.user.phone || '').trim(),
    items: sanitizedItems,
    includeTakeoutPack: includeTakeoutPack !== false,
    plateCount: activePlatesCount,
    plateSize: perPackPrice,
    plateSizeName: plateSizeName || `₦${perPackPrice} plate`,
    platesBreakdown: Array.isArray(req.body.platesBreakdown) ? req.body.platesBreakdown : null,
    takeoutFee,
    deliveryFee,
    isHostelDelivery: Boolean(isHostelDelivery),
    isPhoneReservation: Boolean(req.body.isPhoneReservation),
    hostelAddress: isHostelDelivery ? hostelAddress.trim() : (req.body.isPhoneReservation ? 'Cafeteria Physical Pickup (Call-Ahead)' : ''),
    scheduledTime: finalScheduledTime,
    mealInstructions: typeof mealInstructions === 'string' ? mealInstructions.trim() : '',
    totalPrice,
    paymentMethod,
    status,
    paymentConfirmed,
    confirmedByAdmin: isWalkInSale ? req.user.name : null,
    isWalkInSale,
    isOfflineOrder: Boolean(req.body.isOfflineOrder),
    isCancelled: false,
    createdAt: new Date().toISOString()
  };

  db.orders.push(newOrder);
  saveDB(db);

  if (isSupabaseConfigured) {
    await saveSupabaseRecord('orders', newOrder);
  }

  return res.status(201).json(newOrder);
});

app.patch(['/api/orders/:id/status', '/orders/:id/status'], authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status) return res.status(400).json({ message: 'Status is required' });

  const db = loadDB();
  let order = db.orders.find(o => o.id === id);

  if (!order && isSupabaseConfigured && supabase) {
    try {
      const { data: supaOrder } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
      if (supaOrder) {
        order = supaOrder;
        db.orders.push(order);
      }
    } catch (e) {
      console.warn('Supabase order lookup notice:', e.message);
    }
  }

  if (!order) return res.status(404).json({ message: 'Order not found' });

  order.status = status;
  order.confirmedByAdmin = req.user.name;

  if (status.includes('Confirmed') || status === 'Completed' || status === 'Paid' || status.includes('Preparing') || status.includes('Ready')) {
    order.paymentConfirmed = true;
  }

  const isNewStatusCancelled = status.toLowerCase().includes('cancel') || status.toLowerCase().includes('reject') || status.toLowerCase().includes('fail');
  const wasPreviouslyCancelled = Boolean(order.isCancelled);

  if (isNewStatusCancelled && !wasPreviouslyCancelled) {
    order.isCancelled = true;
    order.paymentConfirmed = false;
  } else if (!isNewStatusCancelled && wasPreviouslyCancelled) {
    order.isCancelled = false;
  }

  saveDB(db);

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('orders').update({
        status: order.status,
        paymentConfirmed: order.paymentConfirmed
      }).eq('id', id);
    } catch (supaErr) {
      console.warn('Supabase direct status update notice:', supaErr.message);
    }
    await saveSupabaseRecord('orders', order);
  }

  return res.json(order);
});

app.delete(['/api/orders/:id', '/orders/:id'], authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const db = loadDB();

  db.orders = db.orders.filter(o => o.id !== id);
  saveDB(db);

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('orders').delete().eq('id', id);
    } catch (e) { }
  }

  return res.json({ message: `Order #${id} deleted successfully.` });
});

app.get(['/api/settings', '/settings'], async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.from('settings').select('*').limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        const db = loadDB();
        db.settings = { ...db.settings, ...data[0] };
        return res.json(db.settings);
      }
    } catch (e) {
      console.warn('Supabase settings fetch notice:', e.message);
    }
  }
  const db = loadDB();
  return res.json(db.settings || {});
});

app.patch(['/api/settings', '/settings'], authenticateToken, requireAdmin, async (req, res) => {
  const { accountName, bankName, accountNumber, whatsappName, whatsappNumber, takeoutPrice, heroTitle, heroSubtitle, announcementText } = req.body;
  const db = loadDB();

  if (!db.settings) db.settings = {};

  if (accountName !== undefined) db.settings.accountName = accountName.trim();
  if (bankName !== undefined) db.settings.bankName = bankName.trim();
  if (accountNumber !== undefined) db.settings.accountNumber = accountNumber.trim();
  if (whatsappName !== undefined) db.settings.whatsappName = whatsappName.trim();
  if (whatsappNumber !== undefined) db.settings.whatsappNumber = whatsappNumber.trim();
  if (takeoutPrice !== undefined) db.settings.takeoutPrice = Number(takeoutPrice);
  if (heroTitle !== undefined) db.settings.heroTitle = heroTitle.trim();
  if (heroSubtitle !== undefined) db.settings.heroSubtitle = heroSubtitle.trim();
  if (announcementText !== undefined) db.settings.announcementText = announcementText.trim();

  saveDB(db);

  if (isSupabaseConfigured) {
    await saveSupabaseRecord('settings', { id: 1, ...db.settings });
  }

  return res.json(db.settings);
});

// Vercel Serverless Function Export
export default app;

