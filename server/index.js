import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadDB, saveDB } from './data/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JWT_SECRET = 'bfeastas-campus-secret-key-2026';
const PORT = process.env.PORT || 5000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'DELETE']
  }
});

// Increase JSON body payload limit to allow high-resolution image uploads
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Serve static images directory
const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));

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

// -------------------------------------------------------------
// IMAGE UPLOAD ROUTE (Allows Staff to Upload Food Photos from Device)
// -------------------------------------------------------------
app.post('/api/upload', authenticateToken, requireAdmin, (req, res) => {
  const { imageData, fileName } = req.body;

  if (!imageData) {
    return res.status(400).json({ message: 'No image file data provided' });
  }

  try {
    // Ensure public/images/uploads directory exists
    const uploadsDir = path.join(publicDir, 'images', 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    // Extract base64 content type and raw data
    const matches = imageData.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
    if (!matches) {
      return res.status(400).json({ message: 'Invalid image data format' });
    }

    const ext = matches[1] || 'png';
    const base64Data = matches[2];
    const buffer = Buffer.from(base64Data, 'base64');

    const uniqueFileName = `food-${Date.now()}-${Math.floor(Math.random() * 1000)}.${ext}`;
    const filePath = path.join(uploadsDir, uniqueFileName);

    fs.writeFileSync(filePath, buffer);

    const imageUrl = `/images/uploads/${uniqueFileName}`;
    return res.status(201).json({
      imageUrl,
      message: 'Product photo uploaded successfully!'
    });
  } catch (err) {
    console.error('Image upload failed:', err);
    return res.status(500).json({ message: 'Failed to save product image.' });
  }
});

// -------------------------------------------------------------
// AUTHENTICATION ROUTES
// -------------------------------------------------------------
const AUTHORIZED_ADMIN_EMAILS = new Set(['admin@olaronke.com', 'mrsolaronke@owner.com']);

app.post('/api/auth/register', (req, res) => {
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

app.post('/api/auth/login', (req, res) => {
  const { email, password, userVault } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Please provide email and password.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const db = loadDB();
  let user = db.users.find(u => u.email.toLowerCase() === cleanEmail);

  const isAuthorizedAdmin = AUTHORIZED_ADMIN_EMAILS.has(cleanEmail);

  if (isAuthorizedAdmin) {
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
    if (user && (user.role === 'admin' || user.role === 'superadmin')) {
      return res.status(403).json({ message: 'This admin account is not authorized. Use the official cafeteria admin credentials.' });
    }

    if (!user && cleanEmail.endsWith('@topfaith.edu.ng')) {
      const salt = bcrypt.genSaltSync(10);
      user = {
        id: `usr-student-${Date.now()}`,
        name: 'Topfaith Student',
        email: cleanEmail,
        passwordHash: bcrypt.hashSync(password, salt),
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

app.get('/api/auth/me', authenticateToken, (req, res) => {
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

app.post('/api/auth/reset-password', (req, res) => {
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
    const isAdminEmail = cleanEmail.includes('admin') || cleanEmail.includes('olaronke') || cleanEmail.includes('staff');
    const isStudentEmail = cleanEmail.endsWith('@topfaith.edu.ng');
    
    if (isAdminEmail || isStudentEmail) {
      const salt = bcrypt.genSaltSync(10);
      user = {
        id: `usr-${isAdminEmail ? 'admin' : 'student'}-${Date.now()}`,
        name: isAdminEmail ? 'Cafeteria Admin Staff' : 'Topfaith Student',
        email: cleanEmail,
        passwordHash: bcrypt.hashSync(newPassword, salt),
        role: isAdminEmail ? 'admin' : 'student',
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

app.post('/api/auth/change-password', authenticateToken, (req, res) => {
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

app.get('/api/admin/staff', authenticateToken, requireAdmin, (req, res) => {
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
app.get('/api/dishes', (req, res) => {
  const db = loadDB();
  return res.json(db.dishes);
});

app.post('/api/dishes', authenticateToken, requireAdmin, (req, res) => {
  const { name, description, price, scoopsLeft, isAvailable, category, image, unitType } = req.body;

  if (!name || price === undefined || scoopsLeft === undefined) {
    return res.status(400).json({ message: 'Dish name, price, and stock count are required.' });
  }

  const db = loadDB();
  const newDish = {
    id: `dish-${Date.now()}`,
    name: name.trim(),
    description: description?.trim() || '',
    price: Number(price),
    scoopsLeft: Number(scoopsLeft),
    unitType: unitType || (category === 'Drinks & Refreshments' ? 'bottle' : 'scoop'),
    isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true,
    category: category || 'Rice Dishes',
    image: image || '/images/jollof_rice.png'
  };

  db.dishes.push(newDish);
  saveDB(db);

  io.emit('inventory:update', db.dishes);
  return res.status(201).json(newDish);
});

app.patch('/api/dishes/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const { scoopsLeft, isAvailable, price, name, description, category, image, unitType } = req.body;

  const db = loadDB();
  const dishIndex = db.dishes.findIndex(d => d.id === id);

  if (dishIndex === -1) {
    return res.status(404).json({ message: 'Dish not found' });
  }

  const dish = db.dishes[dishIndex];

  if (scoopsLeft !== undefined) dish.scoopsLeft = Math.max(0, Number(scoopsLeft));
  if (isAvailable !== undefined) dish.isAvailable = Boolean(isAvailable);
  if (price !== undefined) dish.price = Number(price);
  if (name !== undefined) dish.name = name.trim();
  if (description !== undefined) dish.description = description.trim();
  if (category !== undefined) dish.category = category;
  if (image !== undefined) dish.image = image;
  if (unitType !== undefined) dish.unitType = unitType;

  db.dishes[dishIndex] = dish;
  saveDB(db);

  io.emit('inventory:update', db.dishes);
  return res.json(dish);
});

app.delete('/api/dishes/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const db = loadDB();

  const exists = db.dishes.some(d => d.id === id);
  if (!exists) return res.status(404).json({ message: 'Dish not found' });

  db.dishes = db.dishes.filter(d => d.id !== id);
  saveDB(db);

  io.emit('inventory:update', db.dishes);
  return res.json({ message: 'Dish deleted successfully' });
});

// -------------------------------------------------------------
// ORDERS ROUTES
// -------------------------------------------------------------
app.get('/api/orders', authenticateToken, (req, res) => {
  const db = loadDB();
  if (req.user.role === 'admin' || req.user.role === 'superadmin') {
    const sorted = [...db.orders].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.json(sorted);
  } else {
    const studentOrders = db.orders
      .filter(o => o.studentId === req.user.id || o.studentEmail === req.user.email)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.json(studentOrders);
  }
});

app.post('/api/orders', authenticateOrderRequest, (req, res) => {
  const { items, includeTakeoutPack, plateSize, plateSizeName, takeoutFee: reqTakeoutFee, isHostelDelivery, hostelAddress, studentPhone, scheduledTime, pickupTime, scheduledPickupTime, mealInstructions } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Order items cannot be empty.' });
  }

  if (isHostelDelivery && (!hostelAddress || !hostelAddress.trim())) {
    return res.status(400).json({ message: 'Please specify your faculty building or hostel address for delivery.' });
  }

  const db = loadDB();

  // Idempotent check for offline orders re-synced by client
  const incomingId = req.body.id || req.body.orderId;
  if (incomingId) {
    const existingOrder = db.orders.find(o => o.id === incomingId);
    if (existingOrder) {
      return res.status(200).json(existingOrder);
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

    sanitizedItems.push({
      ...item,
      dishId: dish.id,
      dishName: item.dishName || dish.name,
      price: authoritativePrice,
      scoops,
      subtotal: itemSubtotal
    });
  }

  sanitizedItems.forEach(item => {
    const dish = db.dishes.find(d => d.id === item.dishId);
    if (dish) {
      dish.scoopsLeft = Math.max(0, dish.scoopsLeft - item.scoops);
      if (dish.scoopsLeft === 0) {
        dish.isAvailable = false;
      }
    }
  });

  const activePlatesCount = req.body.plateCount ? Math.max(1, Number(req.body.plateCount)) : Math.max(1, new Set(sanitizedItems.map(i => i.plateNumber || 1)).size);
  const perPackPrice = Number(plateSize) || db.settings.takeoutPrice || 300;
  const takeoutFee = includeTakeoutPack !== false ? (reqTakeoutFee !== undefined ? reqTakeoutFee : (activePlatesCount * perPackPrice)) : 0;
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
  const deliveryFee = isHostelDelivery ? (req.body.deliveryFee !== undefined ? Number(req.body.deliveryFee) : calculatedDeliveryFee) : 0;
  const totalPrice = mealsTotal + takeoutFee + deliveryFee;

  let pickupCode = req.body.pickupCode ? String(req.body.pickupCode) : null;
  if (!pickupCode) {
    const todayStr = new Date().toDateString();
    const todayCount = (db.orders || []).filter(o => o.createdAt && new Date(o.createdAt).toDateString() === todayStr).length;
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

  io.emit('inventory:update', db.dishes);
  io.to('admin-room').emit('order:new', newOrder);

  return res.status(201).json(newOrder);
});

app.patch('/api/orders/:id/status', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status) return res.status(400).json({ message: 'Status is required' });

  const db = loadDB();
  const order = db.orders.find(o => o.id === id);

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

  io.emit('inventory:update', db.dishes);
  io.to(`user:${order.studentId}`).emit('order:status_updated', order);
  io.to('admin-room').emit('order:status_updated', order);
  io.emit('order:broadcast_status', order);

  return res.json(order);
});

app.delete('/api/orders/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const db = loadDB();

  db.orders = db.orders.filter(o => o.id !== id);
  saveDB(db);

  io.emit('orders:deleted', { orderId: id });
  io.emit('orders:update', db.orders);

  return res.json({ message: `Order #${id} deleted successfully.` });
});

app.get('/api/settings', (req, res) => {
  const db = loadDB();
  return res.json(db.settings || {});
});

app.patch('/api/settings', authenticateToken, requireAdmin, (req, res) => {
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
  io.emit('settings:update', db.settings);
  return res.json(db.settings);
});

// SOCKET CONNECTION
io.on('connection', (socket) => {
  socket.on('join:room', (data) => {
    if (data?.role === 'admin' || data?.role === 'superadmin') {
      socket.join('admin-room');
    }
    if (data?.userId) {
      socket.join(`user:${data.userId}`);
    }
  });
});

server.listen(PORT, () => {
  console.log(`🚀 B'feastas Server running on http://localhost:${PORT}`);
});
