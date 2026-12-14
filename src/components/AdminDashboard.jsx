import React, { useState, useEffect, useRef } from 'react';
import { Flame, Plus, Minus, ToggleLeft, ToggleRight, DollarSign, CheckCircle2, Clock, PackageCheck, AlertTriangle, RefreshCw, Search, ShieldCheck, User, MessageCircle, Trash2, Key, Users, MapPin, Package, UtensilsCrossed, Upload, Image as ImageIcon, Check, Edit3, X, Bell, BellRing, Smartphone, Printer, Calendar, Filter, HelpCircle, Bug, QrCode, Share2, ReceiptText, Banknote, CreditCard, Building2, Home, Truck, Phone, Eye, EyeOff, Lock } from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';
import OfficialReceiptModal from './OfficialReceiptModal';
import QRCodeModal from './QRCodeModal';
import { getNextDailyPickupCode, dbPut, dbDelete } from '../utils/offlineDb';
import { lockScroll, unlockScroll, forceUnlockScroll } from '../utils/scrollLock';
import { FACULTY_LOCATIONS, HOSTEL_LOCATIONS, calculateDeliveryFee, isHostelLocation } from '../utils/deliveryPricing';

const getLocalDateKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const createDefaultWalkInPlates = () => ([
  { id: 'plate-100', label: 'Small Plate', price: 100, count: 0 },
  { id: 'plate-200', label: 'Medium Plate', price: 200, count: 1 },
  { id: 'plate-300', label: 'Large Plate', price: 300, count: 0 }
]);

export default function AdminDashboard({ onOpenHowToUse }) {
  const { dishes, setDishes, socket, pushPermission, requestPushPermission, addNotification } = useSocket();
  const { token, user, user: currentUser } = useAuth();

  const [orders, setOrders] = useState(() => {
    try {
      const cached = localStorage.getItem('olaronke_cached_orders');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [staffList, setStaffList] = useState([]);
  const [activeTab, setActiveTab] = useState('inventory');
  const [orderSearch, setOrderSearch] = useState('');
  const [quickCodeInput, setQuickCodeInput] = useState('');
  const [dateFilter, setDateFilter] = useState('all'); // 'all', 'today', 'week', 'month'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'Pending Payment Verification', 'Preparing', 'Ready for Pickup', 'Completed', 'Cancelled'
  const [selectedPrintOrder, setSelectedPrintOrder] = useState(null);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [deletingDishId, setDeletingDishId] = useState(null);

  // QR Code Modal State
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);

  // Passcode-Protected Daily Revenue Visibility State (Passcode: 1412)
  const [isRevenueVisible, setIsRevenueVisible] = useState(false);
  const [isPasscodeModalOpen, setIsPasscodeModalOpen] = useState(false);
  const [revenuePasscodeInput, setRevenuePasscodeInput] = useState('');
  const [revenuePasscodeError, setRevenuePasscodeError] = useState('');

  const handleToggleRevenueVisibility = () => {
    if (isRevenueVisible) {
      setIsRevenueVisible(false);
    } else {
      setRevenuePasscodeInput('');
      setRevenuePasscodeError('');
      setIsPasscodeModalOpen(true);
    }
  };

  const handleVerifyRevenuePasscode = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (revenuePasscodeInput.trim() === '1412') {
      setIsRevenueVisible(true);
      setIsPasscodeModalOpen(false);
      setRevenuePasscodeInput('');
      setRevenuePasscodeError('');
    } else {
      setRevenuePasscodeError('Incorrect 4-digit passcode. Try again.');
    }
  };

  // Editing Dish Title & Description State
  const [editingDish, setEditingDish] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Walk-in & Phone Order POS Sale Modal State
  const [isWalkInModalOpen, setIsWalkInModalOpen] = useState(false);
  const [walkInCart, setWalkInCart] = useState([]);
  const [walkInOrderType, setWalkInOrderType] = useState('walkin'); // 'walkin' | 'phone'
  const [walkInPhoneFulfillment, setWalkInPhoneFulfillment] = useState('pickup'); // 'pickup' | 'delivery'
  const [walkInPickupTimeNote, setWalkInPickupTimeNote] = useState('');
  const [walkInCustomerName, setWalkInCustomerName] = useState('');
  const [walkInCustomerPhone, setWalkInCustomerPhone] = useState('');
  const [walkInDeliveryCategory, setWalkInDeliveryCategory] = useState('faculty'); // 'faculty' | 'hostel'
  const [walkInDeliveryAddress, setWalkInDeliveryAddress] = useState(FACULTY_LOCATIONS[0]);
  const [walkInDeliveryRoomNote, setWalkInDeliveryRoomNote] = useState('');
  const [walkInPlates, setWalkInPlates] = useState(() => createDefaultWalkInPlates());
  const [walkInCustomPlatePrice, setWalkInCustomPlatePrice] = useState('');
  const [walkInMealInstructions, setWalkInMealInstructions] = useState('');
  const [walkInPaymentMethod, setWalkInPaymentMethod] = useState('Cash'); // 'Cash' | 'Bank Transfer' | 'POS'
  const [walkInTakeoutPack, setWalkInTakeoutPack] = useState(true);
  const [walkInDirectHandedOver, setWalkInDirectHandedOver] = useState(true);
  const [walkInSubmitting, setWalkInSubmitting] = useState(false);
  const [walkInError, setWalkInError] = useState('');
  const [walkInSearch, setWalkInSearch] = useState('');

  // Live calendar day key — automatically rolls over at 00:00 AM to reset Today's Revenue
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey());

  useEffect(() => {
    const checkDayRollover = () => {
      const latestKey = getLocalDateKey();
      setTodayKey(prev => (prev !== latestKey ? latestKey : prev));
    };

    const nowTime = new Date();
    const nextMidnight = new Date(
      nowTime.getFullYear(),
      nowTime.getMonth(),
      nowTime.getDate() + 1,
      0,
      0,
      1
    );
    const msUntilMidnight = Math.max(1000, nextMidnight.getTime() - nowTime.getTime());

    const midnightTimer = setTimeout(checkDayRollover, msUntilMidnight);
    const safetyInterval = setInterval(checkDayRollover, 30000);

    return () => {
      clearTimeout(midnightTimer);
      clearInterval(safetyInterval);
    };
  }, [todayKey]);

  // File upload state for admin
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');

  const [vendorSettings, setVendorSettings] = useState({
    accountName: 'OLARONKE OGIDAN',
    bankName: 'MONIEPOINT',
    accountNumber: '8234786544',
    whatsappName: 'Isaac',
    whatsappNumber: '08133314798',
    takeoutPrice: 300
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSuccessMsg, setSettingsSuccessMsg] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('olaronke_settings');
      if (saved) setVendorSettings(prev => ({ ...prev, ...JSON.parse(saved) }));
    } catch (e) {}

    fetch('/api/settings')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data) {
          setVendorSettings(prev => {
            const merged = { ...prev, ...data };
            try { localStorage.setItem('olaronke_settings', JSON.stringify(merged)); } catch (e) {}
            return merged;
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSuccessMsg('');
    try {
      try {
        localStorage.setItem('olaronke_settings', JSON.stringify(vendorSettings));
        window.dispatchEvent(new Event('olaronke_settings_updated'));
      } catch (e) {}

      const action = {
        id: `settings-save-${Date.now()}`,
        endpoint: '/api/settings',
        method: 'PATCH',
        payload: vendorSettings
      };

      const success = await executeAdminAction(action);
      if (!success) {
        queueAdminAction(action);
      }
      setSettingsSuccessMsg('✓ Cafeteria settings saved! Active immediately on device and will sync to all devices.');
    } catch (err) {
      console.warn('Settings save fallback notice:', err);
      setSettingsSuccessMsg('✓ Saved on this phone! Will sync across devices when internet connects.');
    } finally {
      setSavingSettings(false);
    }
  };

  const [newDish, setNewDish] = useState({
    name: '',
    description: '',
    price: 500,
    scoopsLeft: 30,
    unitType: 'scoop',
    category: 'Rice Dishes',
    image: ''
  });
  const [addingDish, setAddingDish] = useState(false);
  const [dishSuccessMsg, setDishSuccessMsg] = useState('');

  // Helper for guaranteed sequential pickup code (e.g. GEN-001)
  const getPickupCode = (ord) => {
    if (ord?.pickupCode) {
      const code = String(ord.pickupCode);
      return code.startsWith('GEN-') ? code : (/^\d+$/.test(code) ? `GEN-${code.padStart(3, '0')}` : code);
    }
    if (!ord?.id) return 'GEN-001';
    let num = 0;
    for (let i = 0; i < ord.id.length; i++) num += ord.id.charCodeAt(i);
    return `GEN-${String(100 + (num % 900))}`;
  };

  const knownOrderIdsRef = useRef(null);
  const isFirstLoadRef = useRef(true);

  const fetchOrdersAndStaff = async (includeStaff = false) => {
    if (!token) return;
    try {
      const [resOrders, resStaff] = await Promise.all([
        fetch('/api/orders', { headers: { 'Authorization': `Bearer ${token}` } }).catch(() => null),
        includeStaff
          ? fetch('/api/admin/staff', { headers: { 'Authorization': `Bearer ${token}` } }).catch(() => null)
          : Promise.resolve(null)
      ]);

      if (resOrders && resOrders.ok) {
        try {
          const dataOrders = await resOrders.json();
          if (Array.isArray(dataOrders)) {
            // Detect newly synced offline orders or live online orders via polling
            if (!isFirstLoadRef.current && knownOrderIdsRef.current) {
              const newArrivals = dataOrders.filter(o => !knownOrderIdsRef.current.has(o.id));
              if (newArrivals.length > 0) {
                try {
                  const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
                  audio.play().catch(() => {});
                } catch (e) {}

                if (newArrivals.length === 1) {
                  const o = newArrivals[0];
                  if (typeof addNotification === 'function') {
                    addNotification({
                      id: Date.now() + Math.random(),
                      title: `🚨 New Order #${o.id}${o.isOfflineOrder ? ' (From Student Phone)' : ''}!`,
                      message: `${o.studentName} • Code #${getPickupCode(o)} • ₦${Number(o.totalPrice || 0).toLocaleString()}`,
                      type: 'success'
                    });
                  }
                } else if (newArrivals.length > 1) {
                  // Batch de-bouncing: prevent audio/toast flooding when multiple offline orders sync together
                  if (typeof addNotification === 'function') {
                    const sampleCodes = newArrivals.slice(0, 3).map(o => '#' + getPickupCode(o)).join(', ');
                    addNotification({
                      id: Date.now() + Math.random(),
                      title: `🚨 ${newArrivals.length} New Orders Received!`,
                      message: `Pickup Codes: ${sampleCodes}${newArrivals.length > 3 ? '...' : ''} (Synced from students)`,
                      type: 'success'
                    });
                  }
                }

                if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
                  try {
                    const first = newArrivals[0];
                    new Notification(`🚨 B'feastas Orders (${newArrivals.length} new)`, {
                      body: `${first.studentName} • Code #${getPickupCode(first)}\n${newArrivals.length > 1 ? `+ ${newArrivals.length - 1} more order(s)` : ''}`,
                      icon: '/images/compay logo.jpeg'
                    });
                  } catch (e) {}
                }
              }
            }
            // Merge with local offline walk-in orders AND cached orders so queue is never emptied by offline/empty response
            let localPending = [];
            try {
              const raw = localStorage.getItem('olaronke_pending_offline_orders');
              if (raw) localPending = JSON.parse(raw);
            } catch (e) {}

            let cached = [];
            try {
              const rawCached = localStorage.getItem('olaronke_cached_orders');
              if (rawCached) cached = JSON.parse(rawCached);
            } catch (e) {}

            const mergedMap = new Map();
            (cached || []).forEach(o => o && o.id && mergedMap.set(o.id, o));
            dataOrders.forEach(o => o && o.id && mergedMap.set(o.id, { ...(mergedMap.get(o.id) || {}), ...o }));
            (localPending || []).forEach(o => o && o.id && mergedMap.set(o.id, { ...(mergedMap.get(o.id) || {}), ...o }));
            const mergedList = Array.from(mergedMap.values()).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

            isFirstLoadRef.current = false;
            knownOrderIdsRef.current = new Set(dataOrders.map(o => o.id));
            setOrders(mergedList);
          }
        } catch (e) {}
      } else {
        // When server is unreachable (offline), retain full order queue from storage
        let localPending = [];
        try {
          const raw = localStorage.getItem('olaronke_pending_offline_orders');
          if (raw) localPending = JSON.parse(raw);
        } catch (e) {}

        let cached = [];
        try {
          const rawCached = localStorage.getItem('olaronke_cached_orders');
          if (rawCached) cached = JSON.parse(rawCached);
        } catch (e) {}

        const mergedMap = new Map();
        (cached || []).forEach(o => o && o.id && mergedMap.set(o.id, o));
        (localPending || []).forEach(o => o && o.id && mergedMap.set(o.id, { ...(mergedMap.get(o.id) || {}), ...o }));
        const mergedList = Array.from(mergedMap.values()).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        if (mergedList.length > 0) {
          setOrders(mergedList);
        }
      }

      if (resStaff && resStaff.ok) {
        try {
          const dataStaff = await resStaff.json();
          if (Array.isArray(dataStaff)) {
            setStaffList(prev => {
              const map = new Map();
              if (Array.isArray(prev)) {
                prev.forEach(s => {
                  if (s && (s.id || s.email)) map.set(s.id || s.email, s);
                });
              }
              dataStaff.forEach(s => {
                if (s && (s.id || s.email)) {
                  const key = s.id || s.email;
                  map.set(key, { ...(map.get(key) || {}), ...s });
                }
              });
              return Array.from(map.values());
            });
          }
        } catch (e) {}
      }
    } catch (err) {
      console.warn('Error fetching admin data:', err);
    }
  };

  // Helper to execute an admin action (dish update, add, delete, or settings change)
  const executeAdminAction = async (action) => {
    try {
      const res = await fetch(action.endpoint, {
        method: action.method || 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: (action.payload || action.body) ? JSON.stringify(action.payload || action.body) : undefined
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  };

  // Helper to queue an admin action into IndexedDB and local storage if offline
  const queueAdminAction = (action) => {
    try {
      const payload = { ...action, queuedAt: Date.now() };
      dbPut('pending_actions', payload);
      const raw = localStorage.getItem('olaronke_pending_admin_actions');
      const queue = raw ? JSON.parse(raw) : [];
      queue.push(payload);
      localStorage.setItem('olaronke_pending_admin_actions', JSON.stringify(queue));
    } catch (e) {}
  };

  // Background auto-sync for Mrs. Olaronke and Admin offline menu edits
  useEffect(() => {
    const syncPendingAdminActions = async () => {
      try {
        const raw = localStorage.getItem('olaronke_pending_admin_actions');
        if (!raw) return;
        const queue = JSON.parse(raw);
        if (!Array.isArray(queue) || queue.length === 0) return;

        const remaining = [];
        let anySynced = false;

        for (const action of queue) {
          const success = await executeAdminAction(action);
          if (success) {
            anySynced = true;
          } else {
            remaining.push(action);
          }
        }

        localStorage.setItem('olaronke_pending_admin_actions', JSON.stringify(remaining));

        if (anySynced && remaining.length === 0) {
          if (typeof refreshDishes === 'function') refreshDishes();
          if (typeof addNotification === 'function') {
            addNotification({
              id: Date.now(),
              title: '✓ Menu Updated Everywhere!',
              message: 'Your food changes have been sent to all student phones and cafeteria counters.',
              type: 'success'
            });
          }
        }
      } catch (err) {
        console.warn('Error syncing pending admin actions:', err);
      }
    };

    window.addEventListener('online', syncPendingAdminActions);
    const syncInterval = setInterval(syncPendingAdminActions, 4000);
    syncPendingAdminActions();

    return () => {
      window.removeEventListener('online', syncPendingAdminActions);
      clearInterval(syncInterval);
    };
  }, [token]);

  // Cache orders locally so offline reload immediately shows walk-in sales & student orders
  useEffect(() => {
    try {
      if (Array.isArray(orders) && orders.length > 0) {
        localStorage.setItem('olaronke_cached_orders', JSON.stringify(orders));
      }
    } catch (e) {}
  }, [orders]);

  // Background auto-sync for offline walk-in sales recorded by counter staff
  useEffect(() => {
    const syncWalkInOrders = async () => {
      try {
        const raw = localStorage.getItem('olaronke_pending_offline_orders');
        if (!raw) return;
        const pending = JSON.parse(raw);
        if (!Array.isArray(pending) || pending.length === 0) return;

        const remaining = [];
        for (const order of pending) {
          try {
            const authToken = order.savedToken || token;
            const res = await fetch('/api/orders', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
              },
              body: JSON.stringify({ ...order, isOfflineOrder: true })
            });

            if (res.ok) {
              const synced = await res.json();
              if (typeof addNotification === 'function') {
                addNotification({
                  id: Date.now() + Math.random(),
                  title: '⚡ Offline Sale Synced!',
                  message: `Walk-in Order #${synced.id} (Code #${getPickupCode(synced)}) synced to live cafeteria records.`,
                  type: 'success'
                });
              }
              setOrders(prev => (prev || []).map(o => o.id === order.id ? { ...o, ...synced, isOfflineOrder: false } : o));
            } else {
              remaining.push(order);
            }
          } catch (e) {
            remaining.push(order);
          }
        }

        localStorage.setItem('olaronke_pending_offline_orders', JSON.stringify(remaining));
      } catch (err) {
        console.warn('Sync walk-in orders notice:', err);
      }
    };

    window.addEventListener('online', syncWalkInOrders);
    const syncWalkInInterval = setInterval(syncWalkInOrders, 4000);
    syncWalkInOrders();
    return () => {
      window.removeEventListener('online', syncWalkInOrders);
      clearInterval(syncWalkInInterval);
    };
  }, [token]);

  useEffect(() => {
    fetchOrdersAndStaff(true);
    let pollTimer = null;

    const scheduleAdminPoll = () => {
      clearTimeout(pollTimer);
      const delay = (typeof document !== 'undefined' && document.hidden) ? 60000 : 15000;
      pollTimer = setTimeout(async () => {
        await fetchOrdersAndStaff(false);
        scheduleAdminPoll();
      }, delay);
    };

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        fetchOrdersAndStaff(false).then(scheduleAdminPoll);
      } else {
        scheduleAdminPoll();
      }
    };

    scheduleAdminPoll();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      clearTimeout(pollTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [token]);

  useEffect(() => {
    if (isWalkInModalOpen || editingDish || selectedPrintOrder) {
      lockScroll();
      return () => {
        unlockScroll();
      };
    } else {
      unlockScroll();
    }
  }, [isWalkInModalOpen, editingDish, selectedPrintOrder]);

  useEffect(() => {
    if (!socket) return;

    socket.on('order:new', (newOrder) => {
      setOrders(prev => [newOrder, ...prev]);
      try {
        const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
        audio.play().catch(() => {});
      } catch (e) {}
    });

    socket.on('order:status_updated', (updatedOrder) => {
      setOrders(prev => prev.map(o => o.id === updatedOrder.id ? updatedOrder : o));
    });

    socket.on('orders:deleted', (data) => {
      if (data?.orderId) {
        setOrders(prev => prev.filter(o => o.id !== data.orderId));
      }
    });

    socket.on('orders:update', (updatedOrders) => {
      if (Array.isArray(updatedOrders)) {
        setOrders(updatedOrders);
      }
    });

    return () => {
      socket.off('order:new');
      socket.off('order:status_updated');
      socket.off('orders:deleted');
      socket.off('orders:update');
    };
  }, [socket]);

  // Helper function to compress heavy device camera photos before upload
  const compressImageFile = (file) => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const maxDim = 800;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.onerror = () => resolve(e.target.result);
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  };

  // Handle uploading product image file directly from phone or laptop (works 100% offline too!)
  const handleFileUpload = async (e, isEditMode = false) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, JPEG, WEBP).');
      return;
    }

    setUploadingImage(true);
    setUploadSuccessMsg('');

    try {
      const compressedBase64 = await compressImageFile(file);
      let uploadedUrl = compressedBase64;

      if (typeof navigator !== 'undefined' && navigator.onLine) {
        try {
          const res = await fetch('/api/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify({ imageData: compressedBase64, fileName: file.name })
          });

          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data.imageUrl) uploadedUrl = data.imageUrl;
          }
        } catch (netErr) {
          console.warn('Network upload skipped, using device photo offline:', netErr);
        }
      }

      if (isEditMode && editingDish) {
        setEditingDish(prev => ({ ...prev, image: uploadedUrl }));
      } else {
        setNewDish(prev => ({ ...prev, image: uploadedUrl }));
      }

      setUploadSuccessMsg('✅ Photo ready! You can publish even while offline.');
      setTimeout(() => setUploadSuccessMsg(''), 4000);
    } catch (err) {
      console.error('Error during image processing:', err);
      alert('Could not process this image file. Please try another photo.');
    } finally {
      setUploadingImage(false);
    }
  };

  // Save Dish Title, Description, Price, Stock & Photo Edit
  const handleSaveDishEdit = async (e) => {
    e.preventDefault();
    if (!editingDish) return;
    setSavingEdit(true);

    const editedPayload = {
      name: editingDish.name,
      description: editingDish.description,
      price: Number(editingDish.price),
      scoopsLeft: Number(editingDish.scoopsLeft),
      unitType: editingDish.unitType,
      category: editingDish.category,
      image: editingDish.image,
      isAvailable: editingDish.isAvailable
    };

    setDishes(prev => {
      const updated = prev.map(d => d.id === editingDish.id ? { ...d, ...editedPayload } : d);
      try {
        const item = updated.find(d => d.id === editingDish.id);
        if (item) dbPut('dishes', item);
        localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const action = {
      id: `dish-edit-${editingDish.id}-${Date.now()}`,
      endpoint: `/api/dishes/${editingDish.id}`,
      method: 'PATCH',
      payload: editedPayload
    };

    const success = await executeAdminAction(action);
    if (!success) {
      queueAdminAction(action);
    }

    setEditingDish(null);
    setSavingEdit(false);
  };

  const handleScoopChange = async (dishId, newScoops) => {
    const validScoops = Math.max(0, newScoops);
    const isAvail = validScoops > 0;
    setDishes(prev => {
      const updated = prev.map(d => d.id === dishId ? { ...d, scoopsLeft: validScoops, isAvailable: isAvail } : d);
      try {
        const item = updated.find(d => d.id === dishId);
        if (item) dbPut('dishes', item);
        localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const action = {
      id: `dish-scoop-${dishId}-${Date.now()}`,
      endpoint: `/api/dishes/${dishId}`,
      method: 'PATCH',
      payload: { scoopsLeft: validScoops, isAvailable: isAvail }
    };

    const success = await executeAdminAction(action);
    if (!success) {
      queueAdminAction(action);
    }
  };

  const handleToggleAvailability = async (dishId, currentAvailability) => {
    const targetDish = dishes.find(d => d.id === dishId);
    const nextState = !currentAvailability;
    const updatedScoops = nextState ? (targetDish && targetDish.scoopsLeft > 0 ? targetDish.scoopsLeft : 30) : 0;

    setDishes(prev => {
      const updated = prev.map(d => d.id === dishId ? { ...d, isAvailable: nextState, scoopsLeft: updatedScoops } : d);
      try {
        const item = updated.find(d => d.id === dishId);
        if (item) dbPut('dishes', item);
        localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const action = {
      id: `dish-avail-${dishId}-${Date.now()}`,
      endpoint: `/api/dishes/${dishId}`,
      method: 'PATCH',
      payload: { isAvailable: nextState, scoopsLeft: updatedScoops }
    };

    const success = await executeAdminAction(action);
    if (!success) {
      queueAdminAction(action);
    }
  };

  const handlePriceChange = async (dishId, newPrice) => {
    const priceNum = Math.max(0, Number(newPrice));
    setDishes(prev => {
      const updated = prev.map(d => d.id === dishId ? { ...d, price: priceNum } : d);
      try {
        const item = updated.find(d => d.id === dishId);
        if (item) dbPut('dishes', item);
        localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const action = {
      id: `dish-price-${dishId}-${Date.now()}`,
      endpoint: `/api/dishes/${dishId}`,
      method: 'PATCH',
      payload: { price: priceNum }
    };

    const success = await executeAdminAction(action);
    if (!success) {
      queueAdminAction(action);
    }
  };

  const handleDeleteDish = async (dishId, dishName) => {
    if (!window.confirm(`Are you sure you want to remove "${dishName}" from the cafeteria menu?`)) {
      return;
    }

    setDeletingDishId(dishId);
    setDishes(prev => {
      const updated = prev.filter(d => d.id !== dishId);
      try {
        if (typeof dbDelete === 'function') dbDelete('dishes', dishId);
        localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const action = {
      id: `dish-del-${dishId}-${Date.now()}`,
      endpoint: `/api/dishes/${dishId}`,
      method: 'DELETE'
    };

    const success = await executeAdminAction(action);
    if (!success) {
      queueAdminAction(action);
    }
    setDeletingDishId(null);
  };

  const handleOrderStatusChange = async (orderId, newStatus) => {
    forceUnlockScroll();
    const isPaymentConfirmed = newStatus.includes('Confirmed') || newStatus === 'Completed' || newStatus === 'Paid' || newStatus.includes('Preparing') || newStatus.includes('Ready');
    setOrders(prev => {
      const updated = (prev || []).map(o => o.id === orderId ? {
        ...o,
        status: newStatus,
        paymentConfirmed: isPaymentConfirmed ? true : o.paymentConfirmed,
        confirmedByAdmin: currentUser?.name || user?.name || 'Staff'
      } : o);
      try {
        localStorage.setItem('olaronke_cached_orders', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.ok) {
        const updatedOrder = await res.json();
        setOrders(prev => {
          const updated = (prev || []).map(o => o.id === orderId ? { ...o, ...updatedOrder } : o);
          try {
            localStorage.setItem('olaronke_cached_orders', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });
      } else {
        queueAdminAction({
          type: 'order_status',
          endpoint: `/api/orders/${orderId}/status`,
          method: 'PATCH',
          payload: { status: newStatus }
        });
      }
    } catch (err) {
      console.warn('Offline status update queued for cloud sync:', err);
      queueAdminAction({
        type: 'order_status',
        endpoint: `/api/orders/${orderId}/status`,
        method: 'PATCH',
        payload: { status: newStatus }
      });
      if (typeof addNotification === 'function') {
        addNotification({
          id: Date.now(),
          title: '⚡ Status Saved Offline',
          message: `Order status set to "${newStatus}". Will sync to cloud when connected.`,
          type: 'info'
        });
      }
    } finally {
      forceUnlockScroll();
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!window.confirm(`Permanently remove Order #${orderId} from history?`)) return;

    setOrders(prev => {
      const updated = (prev || []).filter(o => o.id !== orderId);
      try {
        localStorage.setItem('olaronke_cached_orders', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const deleteAction = {
      id: `order-del-${orderId}-${Date.now()}`,
      endpoint: `/api/orders/${orderId}`,
      method: 'DELETE'
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueAdminAction(deleteAction);
      return;
    }

    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) {
        queueAdminAction(deleteAction);
      }
    } catch (err) {
      console.warn('Offline order delete queued for cloud sync:', err);
      queueAdminAction(deleteAction);
    }
  };

  const handleCreateDish = async (e) => {
    e.preventDefault();
    setAddingDish(true);
    setDishSuccessMsg('');

    const defaultCategoryImg = newDish.category === 'Drinks & Refreshments' ? '/images/coke.png'
      : newDish.category === 'Chicken & Proteins' ? '/images/fried_chicken.png'
      : newDish.category === 'Swallow & Soups' ? '/images/egusi_soup.png'
      : newDish.category === 'Sides & Extras' ? '/images/fried_plantain.png'
      : '/images/jollof_rice.png';

    const newDishItem = {
      id: `dish-${Date.now()}`,
      name: newDish.name.trim(),
      description: (newDish.description || '').trim(),
      price: Number(newDish.price) || 500,
      scoopsLeft: Number(newDish.scoopsLeft) || 30,
      unitType: newDish.unitType || (newDish.category === 'Drinks & Refreshments' ? 'bottle' : 'scoop'),
      isAvailable: true,
      category: newDish.category || 'Rice Dishes',
      image: newDish.image || defaultCategoryImg
    };

    // Optimistically update state & local storage instantly
    setDishes(prev => {
      const exists = prev.some(d => d.name.toLowerCase() === newDishItem.name.toLowerCase());
      const updated = exists 
        ? prev.map(d => d.name.toLowerCase() === newDishItem.name.toLowerCase() ? { ...d, ...newDishItem } : d) 
        : [newDishItem, ...prev];
      try {
        dbPut('dishes', newDishItem);
        localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    setDishSuccessMsg(`✓ "${newDishItem.name}" added to menu!`);
    setNewDish({
      name: '',
      description: '',
      price: 500,
      scoopsLeft: 30,
      unitType: 'scoop',
      category: 'Rice Dishes',
      image: ''
    });

    const action = {
      id: `dish-create-${newDishItem.id}-${Date.now()}`,
      endpoint: '/api/dishes',
      method: 'POST',
      payload: newDishItem
    };

    const success = await executeAdminAction(action);
    if (!success) {
      queueAdminAction(action);
    }

    setAddingDish(false);
    setTimeout(() => setActiveTab('inventory'), 800);
  };

  const handleAddWalkInDish = (dish) => {
    setWalkInCart(prev => {
      const existing = prev.find(item => item.dishId === dish.id);
      if (existing) {
        if (existing.scoops >= dish.scoopsLeft) return prev;
        return prev.map(item => item.dishId === dish.id ? { ...item, scoops: item.scoops + 1 } : item);
      } else {
        if (dish.scoopsLeft <= 0) return prev;
        return [...prev, {
          dishId: dish.id,
          dishName: dish.name,
          price: Number(dish.price),
          scoops: 1,
          unitType: dish.unitType || 'portion',
          category: dish.category || 'Rice Dishes'
        }];
      }
    });
  };

  const handleUpdateWalkInScoops = (dishId, delta) => {
    setWalkInCart(prev => {
      return prev.map(item => {
        if (item.dishId === dishId) {
          const newScoops = item.scoops + delta;
          const dish = dishes.find(d => d.id === dishId);
          if (newScoops <= 0) return null;
          if (dish && newScoops > dish.scoopsLeft) return item;
          return { ...item, scoops: newScoops };
        }
        return item;
      }).filter(Boolean);
    });
  };

  const handleRecordWalkInSale = async (e, andPrint = false) => {
    if (e && e.preventDefault) e.preventDefault();
    setWalkInError('');

    if (walkInCart.length === 0) {
      setWalkInError('Please select at least one dish portion to record this sale.');
      return;
    }

    const isPhoneOrder = walkInOrderType === 'phone';
    const isDelivery = isPhoneOrder && walkInPhoneFulfillment === 'delivery';
    const isPhoneReservation = isPhoneOrder && walkInPhoneFulfillment === 'pickup';

    const fullDeliveryAddress = isDelivery 
      ? `${walkInDeliveryAddress}${walkInDeliveryRoomNote.trim() ? ` - ${walkInDeliveryRoomNote.trim()}` : ''}`
      : (isPhoneReservation ? 'Cafeteria Physical Pickup (Call-Ahead Reservation)' : '');

    if (isDelivery && !walkInDeliveryAddress) {
      setWalkInError('Please select a faculty building or hostel for delivery.');
      return;
    }

    setWalkInSubmitting(true);
    let orderToPrint = null;
    try {
      const activePlatesList = walkInTakeoutPack
        ? walkInPlates.filter(p => Number(p.count) > 0)
        : [];
      const plateCountVal = activePlatesList.reduce((sum, p) => sum + Number(p.count), 0);
      const hasTakeoutPlates = walkInTakeoutPack && plateCountVal > 0;
      const takeoutFee = hasTakeoutPlates
        ? activePlatesList.reduce((sum, p) => sum + (Number(p.price) * Number(p.count)), 0)
        : 0;
      const platesBreakdown = hasTakeoutPlates
        ? activePlatesList.map(p => ({ label: p.label, price: Number(p.price), count: Number(p.count) }))
        : [];
      const plateSizeVal = platesBreakdown.length === 1 ? platesBreakdown[0].price : 0;
      const plateSizeName = hasTakeoutPlates
        ? platesBreakdown.map(p => `${p.count}x ${p.label} (₦${p.price})`).join(', ')
        : 'No Takeout Plate';

      const effectiveDeliveryPlates = Math.max(1, plateCountVal || 1);
      const deliveryFee = isDelivery ? calculateDeliveryFee(fullDeliveryAddress, effectiveDeliveryPlates) : 0;

      const walkInItemsTotal = walkInCart.reduce((sum, i) => sum + (Number(i.price) * Number(i.scoops)), 0);
      const walkInTotal = walkInItemsTotal + takeoutFee + deliveryFee;

      const customerDisplayName = walkInCustomerName.trim() || (
        isDelivery 
          ? 'Phone Delivery Caller' 
          : isPhoneReservation 
          ? 'Phone Reservation Caller' 
          : 'Walk-in Cash Customer'
      );

      const itemPrefix = isDelivery 
        ? '[Phone Delivery]' 
        : isPhoneReservation 
        ? '[Phone Reservation]' 
        : '[Counter Walk-in]';

      const formattedItems = walkInCart.map(item => ({
        dishId: item.dishId,
        dishName: `${itemPrefix} ${item.dishName}`,
        price: item.price,
        scoops: item.scoops,
        unitType: item.unitType,
        category: item.category
      }));

      const payload = {
        items: formattedItems,
        includeTakeoutPack: hasTakeoutPlates,
        plateSize: plateSizeVal,
        plateSizeName,
        plateCount: effectiveDeliveryPlates,
        platesBreakdown,
        takeoutFee,
        deliveryFee,
        isHostelDelivery: isDelivery,
        isPhoneReservation,
        hostelAddress: fullDeliveryAddress,
        studentPhone: walkInCustomerPhone.trim(),
        scheduledTime: isPhoneReservation && walkInPickupTimeNote.trim() ? walkInPickupTimeNote.trim() : null,
        mealInstructions: walkInMealInstructions.trim(),
        isWalkInSale: true,
        customerName: customerDisplayName,
        studentName: customerDisplayName,
        paymentMethod: walkInPaymentMethod,
        directCompleted: (isDelivery || isPhoneReservation) ? false : walkInDirectHandedOver,
        paymentConfirmed: true
      };

      let recordedOnline = false;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4500);
        try {
          const res = await fetch('/api/orders', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            },
            body: JSON.stringify(payload),
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          if (res.ok) {
            recordedOnline = true;
            const resData = await res.json().catch(() => null);
            const createdOrder = resData?.order || (resData?.id ? resData : null);
            if (createdOrder) {
              orderToPrint = {
                ...createdOrder,
                includeTakeoutPack: hasTakeoutPlates,
                plateCount: createdOrder.plateCount ?? effectiveDeliveryPlates,
                plateSize: createdOrder.plateSize ?? plateSizeVal,
                plateSizeName: createdOrder.plateSizeName || plateSizeName,
                platesBreakdown: Array.isArray(createdOrder.platesBreakdown) && createdOrder.platesBreakdown.length > 0 ? createdOrder.platesBreakdown : platesBreakdown,
                isWalkInSale: true,
                isPhoneReservation: Boolean(createdOrder.isPhoneReservation ?? isPhoneReservation),
                isHostelDelivery: Boolean(createdOrder.isHostelDelivery ?? isDelivery),
                studentName: createdOrder.studentName || customerDisplayName,
                studentPhone: createdOrder.studentPhone || walkInCustomerPhone.trim(),
                mealInstructions: createdOrder.mealInstructions || walkInMealInstructions.trim()
              };
            } else {
              const fallbackPickupCode = await getNextDailyPickupCode();
              orderToPrint = {
                id: `WALK-${Date.now().toString().slice(-4)}`,
                pickupCode: fallbackPickupCode,
                studentName: customerDisplayName,
                studentPhone: walkInCustomerPhone.trim(),
                items: formattedItems,
                includeTakeoutPack: hasTakeoutPlates,
                plateCount: effectiveDeliveryPlates,
                plateSize: plateSizeVal,
                plateSizeName,
                platesBreakdown,
                takeoutFee,
                deliveryFee,
                isHostelDelivery: isDelivery,
                isPhoneReservation,
                hostelAddress: fullDeliveryAddress,
                scheduledTime: isPhoneReservation && walkInPickupTimeNote.trim() ? walkInPickupTimeNote.trim() : null,
                mealInstructions: walkInMealInstructions.trim(),
                totalPrice: walkInTotal,
                paymentMethod: walkInPaymentMethod,
                status: (isDelivery || isPhoneReservation) ? 'Preparing' : (walkInDirectHandedOver ? 'Completed' : 'Preparing'),
                paymentConfirmed: true,
                isWalkInSale: true,
                createdAt: new Date().toISOString()
              };
            }
            // Refresh orders list in background so print triggers immediately without lag
            fetchOrdersAndStaff();
          } else {
            console.warn('Online walk-in order response status:', res.status);
          }
        } catch (netErr) {
          clearTimeout(timeoutId);
          console.warn('Network issue while recording walk-in sale:', netErr);
        }
      }

      // Offline resilience: if server was unreachable or session token lapsed, save locally so cashier is never blocked!
      if (!recordedOnline) {
        const offlinePickupCode = await getNextDailyPickupCode();
        const offlineOrderId = `WALK-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 90)}`;
        const localOrder = {
          id: offlineOrderId,
          pickupCode: offlinePickupCode,
          studentId: 'usr-student-walkin',
          studentName: customerDisplayName,
          studentEmail: 'walkin@topfaith.edu.ng',
          studentPhone: walkInCustomerPhone.trim(),
          items: formattedItems,
          includeTakeoutPack: hasTakeoutPlates,
          plateCount: effectiveDeliveryPlates,
          plateSize: plateSizeVal,
          plateSizeName,
          platesBreakdown,
          takeoutFee,
          deliveryFee,
          isHostelDelivery: isDelivery,
          isPhoneReservation,
          hostelAddress: fullDeliveryAddress,
          scheduledTime: isPhoneReservation && walkInPickupTimeNote.trim() ? walkInPickupTimeNote.trim() : null,
          mealInstructions: walkInMealInstructions.trim(),
          totalPrice: walkInTotal,
          paymentMethod: walkInPaymentMethod,
          status: (isDelivery || isPhoneReservation) ? 'Preparing' : (walkInDirectHandedOver ? 'Completed' : 'Preparing'),
          paymentConfirmed: true,
          confirmedByAdmin: currentUser?.name || user?.name || 'Counter Staff',
          isWalkInSale: true,
          isOfflineOrder: true,
          createdAt: new Date().toISOString()
        };

        orderToPrint = localOrder;

        setOrders(prev => {
          let baseList = Array.isArray(prev) && prev.length > 0 ? prev : [];
          if (baseList.length === 0) {
            try {
              const c = localStorage.getItem('olaronke_cached_orders');
              if (c) baseList = JSON.parse(c);
            } catch (e) {}
          }
          const updated = [localOrder, ...(Array.isArray(baseList) ? baseList.filter(o => o.id !== localOrder.id) : [])];
          try {
            localStorage.setItem('olaronke_cached_orders', JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });

        try {
          const pending = JSON.parse(localStorage.getItem('olaronke_pending_offline_orders') || '[]');
          pending.push({ ...localOrder, savedToken: token });
          localStorage.setItem('olaronke_pending_offline_orders', JSON.stringify(pending));
        } catch (e) {}

        if (typeof addNotification === 'function') {
          addNotification({
            id: Date.now(),
            title: isDelivery 
              ? '📞 Phone Delivery Order Saved!' 
              : isPhoneReservation 
              ? '📞 Phone Meal Reservation Saved!' 
              : '💵 Counter Sale Saved!',
            message: `Recorded on this device! Will update cafeteria records when internet connects.`,
            type: 'success'
          });
        }
      } else {
        if (typeof addNotification === 'function') {
          addNotification({
            id: Date.now(),
            title: isDelivery 
              ? '✓ Phone Delivery Order Placed!' 
              : isPhoneReservation 
              ? '✓ Phone Meal Reservation Placed!' 
              : '✓ Counter Sale Confirmed!',
            message: `Recorded ${walkInPaymentMethod} sale of ₦${walkInTotal.toLocaleString()}.`,
            type: 'success'
          });
        }
      }

      // Deduct inventory immediately in UI & local storage
      setDishes(prev => {
        const updated = (Array.isArray(prev) ? prev : []).map(d => {
          const inCart = formattedItems.find(it => it.dishId === d.id);
          if (inCart) {
            const left = Math.max(0, d.scoopsLeft - inCart.scoops);
            return { ...d, scoopsLeft: left, isAvailable: left > 0 };
          }
          return d;
        });
        try {
          localStorage.setItem('olaronke_custom_dishes', JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      // Reset POS fields for the next customer
      setWalkInCart([]);
      setWalkInCustomerName('');
      setWalkInCustomerPhone('');
      setWalkInDeliveryRoomNote('');
      setWalkInPickupTimeNote('');
      setWalkInPlates(createDefaultWalkInPlates());
      setWalkInCustomPlatePrice('');
      setWalkInMealInstructions('');

      if (andPrint && orderToPrint) {
        // Keep the POS modal open in the background and trigger immediate printing
        setAutoPrintReceipt(true);
        setSelectedPrintOrder(orderToPrint);
      } else {
        setIsWalkInModalOpen(false);
        forceUnlockScroll();
      }
    } catch (err) {
      setWalkInError(err.message || 'Error processing sale');
    } finally {
      setWalkInSubmitting(false);
    }
  };

  const now = new Date();
  const isSameDay = (d1, d2) => d1.getDate() === d2.getDate() && d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear();

  const isWithinDays = (date, days) => {
    const diff = now.getTime() - date.getTime();
    return diff >= 0 && diff <= days * 24 * 60 * 60 * 1000;
  };

  const filteredDishes = dishes.filter(d => 
    d.name.toLowerCase().includes(dishSearch.toLowerCase()) || 
    d.category.toLowerCase().includes(dishSearch.toLowerCase()) ||
    (d.description && d.description.toLowerCase().includes(dishSearch.toLowerCase()))
  );

  const filteredOrders = orders.filter(o => {
    const orderDate = new Date(o.createdAt || Date.now());

    // 1. Date Filter
    if (dateFilter === 'today' && !isSameDay(orderDate, now)) return false;
    if (dateFilter === 'week' && !isWithinDays(orderDate, 7)) return false;
    if (dateFilter === 'month' && !isWithinDays(orderDate, 30)) return false;

    // 2. Status Filter
    if (statusFilter !== 'all') {
      if (statusFilter === 'Pending Payment Verification' && o.status !== 'Pending Payment Verification') return false;
      if (statusFilter === 'Preparing' && (o.status !== 'Preparing' && o.status !== 'Payment Confirmed & Preparing')) return false;
      if (statusFilter === 'Ready for Pickup' && (!o.status.includes('Ready'))) return false;
      if (statusFilter === 'Completed' && o.status !== 'Completed') return false;
      if (statusFilter === 'Cancelled' && o.status !== 'Cancelled') return false;
    }

    // 3. Search Query Filter
    const q = orderSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      (o.studentName && o.studentName.toLowerCase().includes(q)) ||
      (o.studentEmail && o.studentEmail.toLowerCase().includes(q)) ||
      (o.id && o.id.toLowerCase().includes(q)) ||
      (o.hostelAddress && o.hostelAddress.toLowerCase().includes(q)) ||
      (o.pickupCode && String(o.pickupCode).includes(q)) ||
      getPickupCode(o).includes(q)
    );
  });

  const cleanQuickCode = quickCodeInput.trim().replace(/^[#\s]+/, '').toUpperCase();
  const matchedQuickOrder = cleanQuickCode.length >= 1 
    ? orders.find(o => {
        const fullCode = getPickupCode(o).toUpperCase();
        const bareCode = fullCode.replace(/^GEN-/, '');
        const bareInput = cleanQuickCode.replace(/^GEN-/, '');
        return fullCode === cleanQuickCode ||
          bareCode === bareInput ||
          (bareInput.length >= 2 && bareCode.endsWith(bareInput)) ||
          fullCode.endsWith(cleanQuickCode) ||
          String(o.id).toUpperCase().includes(cleanQuickCode);
      })
    : null;

  const totalRevenue = filteredOrders.reduce((sum, o) => sum + (o.status !== 'Cancelled' ? (Number(o.totalPrice) || 0) : 0), 0);

  // Today-only revenue metrics — automatically reset at 00:00 AM when todayKey advances
  const todayOrdersList = orders.filter(o => {
    if (!o.createdAt) return false;
    return getLocalDateKey(new Date(o.createdAt)) === todayKey;
  });
  const todayRevenue = todayOrdersList.reduce((sum, o) => sum + (o.status !== 'Cancelled' ? (Number(o.totalPrice) || 0) : 0), 0);
  const todayPhysicalRevenue = todayOrdersList
    .filter(o => o.paymentMethod === 'Cash' || o.studentEmail === 'walkin@topfaith.edu.ng' || (o.studentName && o.studentName.toLowerCase().includes('walk-in')))
    .reduce((sum, o) => sum + (o.status !== 'Cancelled' ? (Number(o.totalPrice) || 0) : 0), 0);
  const todayOnlineRevenue = Math.max(0, todayRevenue - todayPhysicalRevenue);

  const pendingCount = filteredOrders.filter(o => o.status === 'Pending Payment Verification').length;
  const preparingCount = filteredOrders.filter(o => o.status === 'Preparing' || o.status === 'Payment Confirmed & Preparing').length;
  const readyCount = filteredOrders.filter(o => o.status && o.status.includes('Ready')).length;
  const completedCount = filteredOrders.filter(o => o.status === 'Completed').length;
  const cancelledCount = filteredOrders.filter(o => o.status === 'Cancelled').length;

  const handleSendDailyWhatsAppSummary = () => {
    const todayOrders = orders.filter(o => {
      if (!o.createdAt) return false;
      const d = new Date(o.createdAt);
      return d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });

    const totalRevenue = todayOrders.reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0);
    const totalTakeoutFees = todayOrders.reduce((sum, o) => sum + (Number(o.takeoutFee) || 0), 0);
    const totalDeliveryFees = todayOrders.reduce((sum, o) => sum + (Number(o.deliveryFee) || 0), 0);
    const verifiedOrdersCount = todayOrders.filter(o => o.paymentConfirmed || o.status === 'Completed').length;

    const cashRevenue = todayOrders
      .filter(o => o.paymentMethod === 'Cash' || o.studentEmail === 'walkin@topfaith.edu.ng' || (o.studentName && o.studentName.toLowerCase().includes('walk-in')))
      .reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0);
    const transferRevenue = Math.max(0, totalRevenue - cashRevenue);

    // Calculate Top-Selling Dish / Drink of the Day
    const itemCounts = {};
    todayOrders.forEach(o => {
      (o.items || []).forEach(item => {
        const cleanName = (item.dishName || '').replace(/^\[Plate #\d+\]\s*/, '').trim();
        if (cleanName) {
          itemCounts[cleanName] = (itemCounts[cleanName] || 0) + Math.max(1, Number(item.scoops || 1));
        }
      });
    });

    let topSellingItem = 'None yet today';
    let topSellingCount = 0;
    Object.entries(itemCounts).forEach(([name, count]) => {
      if (count > topSellingCount) {
        topSellingCount = count;
        topSellingItem = `${name} (${count} portion${count > 1 ? 's' : ''} sold)`;
      }
    });

    const ownerPhone = '2347032739252';
    const summaryText = `📊 EXECUTIVE DAILY FINANCIAL SUMMARY - MRS. OLARONKE OGIDAN\n` +
      `--------------------------------------\n` +
      `📅 Date: ${now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}\n` +
      `🍱 Total Orders Today: ${todayOrders.length} orders (${verifiedOrdersCount} verified)\n` +
      `🔥 Top-Selling Item: ${topSellingItem}\n` +
      `💰 Total Revenue Collected: ₦${totalRevenue.toLocaleString()}\n` +
      `💵 Physical Cash in Drawer: ₦${cashRevenue.toLocaleString()}\n` +
      `📱 Bank Transfers / Online: ₦${transferRevenue.toLocaleString()}\n` +
      `📦 Takeout Packaging Fees: ₦${totalTakeoutFees.toLocaleString()}\n` +
      `🚚 Delivery Fees Collected: ₦${totalDeliveryFees.toLocaleString()}\n` +
      `--------------------------------------\n` +
      `Sent from B'feastas Executive Cafeteria Portal`;

    window.open(`https://wa.me/${ownerPhone}?text=${encodeURIComponent(summaryText)}`, '_blank');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Admin Header Banner */}
        <div className="glass-card p-6 rounded-3xl border border-brand-orange/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 rounded-2xl bg-brand-orange/20 text-brand-orange border border-brand-orange/40 flex items-center justify-center font-black">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black text-white">Cafeteria Management</h1>
                <span className="px-2.5 py-0.5 text-[10px] font-black uppercase bg-brand-lemon/20 text-brand-lemon-glow rounded-full border border-brand-lemon/40">
                  KITCHEN ONLINE
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Staff Account: <strong className="text-brand-orange">{currentUser?.name}</strong> ({currentUser?.email})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 sm:gap-3 w-full lg:w-auto">
            {/* Record Walk-in & Phone POS Sale Button */}
            <button
              onClick={() => {
                setIsWalkInModalOpen(true);
                setWalkInCart([]);
                setWalkInError('');
                setWalkInCustomerName('');
                setWalkInCustomerPhone('');
                setWalkInOrderType('walkin');
                setWalkInPhoneFulfillment('pickup');
                setWalkInPickupTimeNote('');
                setWalkInDeliveryCategory('faculty');
                setWalkInDeliveryAddress(FACULTY_LOCATIONS[0]);
                setWalkInDeliveryRoomNote('');
                setWalkInTakeoutPack(true);
                setWalkInPlates(createDefaultWalkInPlates());
                setWalkInCustomPlatePrice('');
                setWalkInMealInstructions('');
                setWalkInDirectHandedOver(true);
                setWalkInPaymentMethod('Cash');
              }}
              className="flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg transition-all w-full sm:w-auto"
              title="Record Walk-in Cash or Phone Delivery Sale"
            >
              <ReceiptText className="w-4 h-4 shrink-0" />
              <span className="truncate">Walk-in & Phone POS</span>
            </button>

            {/* Table & Counter QR Code Generator */}
            <button
              onClick={() => setIsQrModalOpen(true)}
              className="flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-all shadow-md w-full sm:w-auto"
              title="Print Table QR Codes for Cafeteria"
            >
              <QrCode className="w-4 h-4 text-brand-orange shrink-0" />
              <span className="truncate">Print QR Codes</span>
            </button>

            {/* WhatsApp Financial Summary Button */}
            <button
              onClick={handleSendDailyWhatsAppSummary}
              className="flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl text-xs font-extrabold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 transition-all shadow-md w-full sm:w-auto"
              title="Send Daily Cash Summary to Mrs. Olaronke on WhatsApp"
            >
              <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">WhatsApp Summary</span>
            </button>

            {/* How to Use Staff Guide Button */}
            {typeof onOpenHowToUse === 'function' && (
              <button
                onClick={onOpenHowToUse}
                className="flex items-center justify-center space-x-1.5 px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-all shadow-md w-full sm:w-auto"
              >
                <HelpCircle className="w-4 h-4 text-brand-lemon-glow shrink-0" />
                <span className="truncate">Staff Guide</span>
              </button>
            )}

            {/* Phone Home Screen Notification Button */}
            <button
              onClick={requestPushPermission}
              className={`flex items-center justify-center space-x-1.5 px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md w-full sm:w-auto ${
                pushPermission === 'granted'
                  ? 'bg-brand-lemon/20 text-brand-lemon-glow border border-brand-lemon/40'
                  : 'bg-brand-orange text-white hover:bg-orange-600 shadow-orange-glow'
              }`}
              title="Get notifications when new orders arrive"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <BellRing className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {pushPermission === 'granted'
                  ? 'Alerts On'
                  : 'Order Alerts'}
              </span>
            </button>

            <button
              onClick={() => fetchOrdersAndStaff(true)}
              className="flex items-center justify-center space-x-1.5 bg-slate-900 hover:bg-slate-800 text-slate-200 px-3 sm:px-4 py-2.5 rounded-xl text-xs font-bold border border-slate-800 transition-colors w-full sm:w-auto"
            >
              <RefreshCw className="w-4 h-4 text-brand-lemon-glow shrink-0" />
              <span className="truncate">Refresh Feed</span>
            </button>
          </div>
        </div>

        {/* Live Overview Stats Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="glass-card p-5 rounded-2xl border border-slate-800">
            <div className="flex justify-between items-center text-slate-400 mb-2">
              <span className="text-xs font-extrabold uppercase">Total Orders</span>
              <PackageCheck className="w-5 h-5 text-sky-400" />
            </div>
            <p className="text-3xl font-black text-white">{orders.length}</p>
            <p className="text-xs text-slate-300 font-medium mt-1">Live student order queue</p>
          </div>

          <div className="glass-card p-5 rounded-2xl border border-slate-800">
            <div className="flex justify-between items-center text-slate-400 mb-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold uppercase">Today's Revenue</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-bold">Resets 00:00</span>
              </div>
              <button
                type="button"
                onClick={handleToggleRevenueVisibility}
                className={`p-1.5 rounded-xl border transition-all flex items-center gap-1 text-xs font-bold ${
                  isRevenueVisible
                    ? 'bg-brand-lemon/20 border-brand-lemon/40 text-brand-lemon-glow hover:bg-brand-lemon/30'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-brand-orange'
                }`}
                title={isRevenueVisible ? "Hide Today's Revenue" : "Enter 4-digit passcode to view Today's Revenue"}
                aria-label={isRevenueVisible ? "Hide Today's Revenue" : "Unlock Today's Revenue"}
              >
                {isRevenueVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            </div>
            <p
              onClick={!isRevenueVisible ? handleToggleRevenueVisibility : undefined}
              className={`text-3xl font-black text-brand-lemon-glow ${!isRevenueVisible ? 'cursor-pointer select-none tracking-widest' : ''}`}
              title={!isRevenueVisible ? 'Click to enter passcode' : undefined}
            >
              {isRevenueVisible ? `₦${todayRevenue.toLocaleString()}` : '₦ ••••••'}
            </p>
            <div className="flex items-center justify-between text-xs text-slate-300 mt-1.5 pt-1 border-t border-slate-800 font-bold">
              <span>💵 Physical: <strong className="text-emerald-400">{isRevenueVisible ? `₦${todayPhysicalRevenue.toLocaleString()}` : '••••'}</strong></span>
              <span>📱 Online: <strong className="text-sky-400">{isRevenueVisible ? `₦${todayOnlineRevenue.toLocaleString()}` : '••••'}</strong></span>
            </div>
          </div>

          <div className="glass-card p-5 rounded-2xl border border-slate-800">
            <div className="flex justify-between items-center text-slate-400 mb-2">
              <span className="text-xs font-extrabold uppercase">Active Dishes</span>
              <Flame className="w-5 h-5 text-brand-orange" />
            </div>
            <p className="text-3xl font-black text-white">{dishes.length}</p>
            <p className="text-xs text-slate-300 font-medium mt-1">{dishes.filter(d => d.isAvailable).length} available for order</p>
          </div>

          <div className="glass-card p-5 rounded-2xl border border-slate-800">
            <div className="flex justify-between items-center text-slate-400 mb-2">
              <span className="text-xs font-extrabold uppercase">Vendor Staff</span>
              <Users className="w-5 h-5 text-brand-orange" />
            </div>
            <p className="text-3xl font-black text-brand-orange">{staffList.length}</p>
            <p className="text-xs text-slate-300 font-medium mt-1">Registered admin staff</p>
          </div>
        </div>

        {/* Tab Navigation Controls */}
        <div className="flex items-center space-x-3 border-b border-slate-800 pb-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab('inventory')}
            className={`px-5 py-3 rounded-2xl font-extrabold text-sm transition-all flex items-center space-x-2 whitespace-nowrap ${
              activeTab === 'inventory'
                ? 'bg-brand-orange text-white shadow-orange-glow'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Flame className="w-4 h-4" />
            <span>Food & Stock ({dishes.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={`px-5 py-3 rounded-2xl font-extrabold text-sm transition-all flex items-center space-x-2 whitespace-nowrap ${
              activeTab === 'orders'
                ? 'bg-brand-orange text-white shadow-orange-glow'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Student Orders ({orders.length})</span>
            {orders.some(o => o.status === 'Pending Payment Verification') && (
              <span className="w-2.5 h-2.5 rounded-full bg-brand-lemon-glow animate-ping"></span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('staff')}
            className={`px-5 py-3 rounded-2xl font-extrabold text-sm transition-all flex items-center space-x-2 whitespace-nowrap ${
              activeTab === 'staff'
                ? 'bg-brand-lemon text-slate-950 font-black shadow-lemon-glow'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Staff Team ({staffList.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('add-dish')}
            className={`px-5 py-3 rounded-2xl font-extrabold text-sm transition-all flex items-center space-x-2 whitespace-nowrap ${
              activeTab === 'add-dish'
                ? 'bg-brand-lemon text-slate-950 font-black shadow-lemon-glow'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Add New Food</span>
          </button>

          <button
            onClick={() => setActiveTab('settings')}
            className={`px-5 py-3 rounded-2xl font-extrabold text-sm transition-all flex items-center space-x-2 whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-brand-lemon text-slate-950 font-black shadow-lemon-glow'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <span>⚙️ Bank & Payment Settings</span>
          </button>
        </div>

        {/* TAB 1: INVENTORY MANAGER */}
        {activeTab === 'inventory' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-black text-white">Live Catalog Controls</h2>
                <p className="text-xs text-slate-400">Click "✏️ Edit Info" to change food titles, descriptions, prices or photos.</p>
              </div>
              <div className="relative w-72">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dishSearch}
                  onChange={(e) => setDishSearch(e.target.value)}
                  placeholder="Search food item..."
                  className="w-full bg-slate-900 border border-slate-800 text-white pl-9 pr-3 py-2 rounded-xl text-xs focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredDishes.map((dish) => {
                const labelUnit = dish.unitType || (dish.category === 'Drinks & Refreshments' ? 'bottle' : 'scoop');
                return (
                  <div
                    key={dish.id}
                    className={`glass-card p-5 rounded-3xl border transition-all space-y-4 ${
                      !dish.isAvailable || dish.scoopsLeft === 0
                        ? 'border-slate-800 opacity-80'
                        : dish.scoopsLeft <= 5
                        ? 'border-brand-orange/60 shadow-orange-glow'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start space-x-3">
                      <img
                        src={dish.image}
                        alt={dish.name}
                        className="w-16 h-16 rounded-2xl object-cover border border-slate-700 shrink-0"
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <h4 className="font-extrabold text-white text-base truncate">{dish.name}</h4>
                          <button
                            onClick={() => handleDeleteDish(dish.id, dish.name)}
                            disabled={deletingDishId === dish.id}
                            className="p-1 text-slate-500 hover:text-rose-400 rounded transition-colors"
                            title="Delete food item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-[11px] text-brand-orange font-semibold">{dish.category}</p>
                        <p className="text-xs text-slate-400 line-clamp-2 mt-0.5">{dish.description}</p>
                      </div>
                    </div>

                    {/* Edit Dish Title & Details Trigger Button */}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        onClick={() => setEditingDish({ ...dish })}
                        className="w-full flex items-center justify-center space-x-1.5 py-2 bg-slate-800 hover:bg-slate-700 text-brand-lemon-glow rounded-xl text-xs font-bold border border-slate-700 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Food Title, Description & Photo</span>
                      </button>
                    </div>

                    <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-semibold">Stock Remaining:</span>
                        <span className={`font-black text-sm ${dish.scoopsLeft <= 5 ? 'text-brand-orange' : 'text-brand-lemon-glow'}`}>
                          {dish.scoopsLeft} {labelUnit}s
                        </span>
                      </div>

                      <div className="flex items-center justify-between space-x-2 pt-1">
                        <button
                          onClick={() => handleScoopChange(dish.id, dish.scoopsLeft - 5)}
                          className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-extrabold rounded-lg"
                        >
                          -5
                        </button>
                        <button
                          onClick={() => handleScoopChange(dish.id, dish.scoopsLeft - 1)}
                          className="w-8 h-8 bg-slate-800 hover:bg-slate-700 text-white rounded-lg flex items-center justify-center font-bold"
                        >
                          <Minus className="w-4 h-4" />
                        </button>

                        <input
                          type="number"
                          value={dish.scoopsLeft}
                          onChange={(e) => handleScoopChange(dish.id, e.target.value)}
                          className="w-14 text-center bg-slate-900 border border-slate-700 text-amber-300 text-sm font-black py-1 rounded-lg focus:outline-none"
                        />

                        <button
                          onClick={() => handleScoopChange(dish.id, dish.scoopsLeft + 1)}
                          className="w-8 h-8 bg-slate-800 hover:bg-slate-700 text-white rounded-lg flex items-center justify-center font-bold"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleScoopChange(dish.id, dish.scoopsLeft + 5)}
                          className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-extrabold rounded-lg"
                        >
                          +5
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                      <span className="text-xs text-slate-400 font-bold">Status:</span>
                      <button
                        onClick={() => handleToggleAvailability(dish.id, dish.isAvailable)}
                        className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors ${
                          dish.isAvailable
                            ? 'bg-brand-lemon/20 text-brand-lemon-glow border border-brand-lemon/30'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        {dish.isAvailable ? <ToggleRight className="w-4 h-4 text-brand-lemon-glow" /> : <ToggleLeft className="w-4 h-4 text-rose-400" />}
                        <span>{dish.isAvailable ? 'Available' : 'Out of Stock'}</span>
                      </button>
                    </div>

                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* EDIT DISH TITLE & DESCRIPTION MODAL */}
        {editingDish && (
          <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
            <div className="relative w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden text-slate-100 p-6 space-y-5">
              
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-brand-orange" /> Edit Dish Title & Details
                </h3>
                <button
                  onClick={() => setEditingDish(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveDishEdit} className="space-y-4">
                
                {/* Photo uploader */}
                <div className="p-3 bg-slate-950 rounded-2xl border border-slate-800 flex items-center space-x-4">
                  <img
                    src={editingDish.image || '/images/jollof_rice.png'}
                    alt="Dish preview"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-700"
                  />
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-white">Food Image</p>
                    <label className="cursor-pointer bg-brand-orange text-white text-xs font-extrabold px-3 py-1.5 rounded-lg shadow-orange-glow inline-flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingImage ? 'Uploading...' : 'Upload New Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, true)}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Dish Title / Name</label>
                  <input
                    type="text"
                    required
                    value={editingDish.name}
                    onChange={(e) => setEditingDish({ ...editingDish, name: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 text-white px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-brand-orange font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Dish Description</label>
                  <textarea
                    rows={3}
                    value={editingDish.description}
                    onChange={(e) => setEditingDish({ ...editingDish, description: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 text-white px-3.5 py-2.5 rounded-xl text-xs focus:outline-none focus:border-brand-orange"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">Price (₦)</label>
                    <input
                      type="number"
                      required
                      value={editingDish.price}
                      onChange={(e) => setEditingDish({ ...editingDish, price: Number(e.target.value) })}
                      className="w-full bg-slate-950 border border-slate-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">Stock Count</label>
                    <input
                      type="number"
                      required
                      value={editingDish.scoopsLeft}
                      onChange={(e) => setEditingDish({ ...editingDish, scoopsLeft: Number(e.target.value) })}
                      className="w-full bg-slate-950 border border-slate-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">Category</label>
                    <select
                      value={editingDish.category}
                      onChange={(e) => setEditingDish({ ...editingDish, category: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 text-white px-3 py-2 rounded-xl text-xs focus:outline-none"
                    >
                      <option value="Rice Dishes">Rice Dishes</option>
                      <option value="Pasta & Noodles">Pasta & Noodles</option>
                      <option value="Yam Dishes">Yam Dishes</option>
                      <option value="Bread">Bread</option>
                      <option value="Chicken & Proteins">Chicken & Proteins</option>
                      <option value="Swallow & Soups">Swallow & Soups</option>
                      <option value="Sides & Extras">Sides & Extras</option>
                      <option value="Made-to-Order & On-Demand">Made-to-Order & On-Demand</option>
                      <option value="Drinks & Refreshments">Drinks & Refreshments</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">Unit Label</label>
                    <select
                      value={editingDish.unitType}
                      onChange={(e) => setEditingDish({ ...editingDish, unitType: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 text-white px-3 py-2 rounded-xl text-xs focus:outline-none"
                    >
                      <option value="scoop">scoop</option>
                      <option value="portion">portion</option>
                      <option value="piece">piece</option>
                      <option value="loaf">loaf</option>
                      <option value="half loaf">half loaf</option>
                      <option value="bottle">bottle</option>
                      <option value="plate">plate</option>
                      <option value="wrap">wrap</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end space-x-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingDish(null)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-6 py-2.5 bg-gradient-to-r from-brand-orange to-amber-600 hover:from-orange-500 hover:to-amber-700 text-white rounded-xl text-xs font-black shadow-orange-glow"
                  >
                    {savingEdit ? 'Saving Edits...' : 'Save Live Edits'}
                  </button>
                </div>

              </form>

            </div>
          </div>
        )}

        {/* TAB 2: LIVE STUDENT ORDERS QUEUE & HISTORY ANALYTICS */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            
            {/* Top Bar: Title & Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-black text-white flex items-center gap-2">
                  <Clock className="w-5 h-5 text-brand-orange" /> Student Order History & Live Queue
                </h2>
                <p className="text-xs text-slate-400">Track orders by date, verify payment, cancel unconfirmed orders, or print receipts.</p>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search name, email, code, faculty or hostel..."
                  className="w-full bg-slate-900 border border-slate-800 text-white pl-9 pr-3 py-2 rounded-xl text-xs focus:outline-none focus:border-brand-orange"
                />
              </div>
            </div>

            {/* 1-Second Counter Quick-Code Lookup & Handover */}
            <div className="p-4 bg-gradient-to-r from-emerald-950/70 via-slate-900 to-emerald-950/70 border border-emerald-500/30 rounded-3xl shadow-lg space-y-3">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-black">
                    <Key className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white flex items-center gap-2">
                      <span>Counter 1-Second Code Handover</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold uppercase">Rush Fast-Pass</span>
                    </h3>
                    <p className="text-xs text-slate-300 font-medium">Type customer's 3-digit code to instantly dispense food & complete order.</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-48">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-400 font-mono font-black text-sm">#</span>
                    <input
                      type="text"
                      maxLength={10}
                      value={quickCodeInput}
                      onChange={(e) => setQuickCodeInput(e.target.value.replace(/[^a-zA-Z0-9-]/g, ''))}
                      placeholder="e.g. 001 or GEN-001"
                      className="w-full bg-slate-950 border-2 border-emerald-500/50 focus:border-emerald-400 text-amber-300 font-mono text-base font-black pl-8 pr-3 py-2 rounded-2xl focus:outline-none tracking-wider text-center uppercase"
                    />
                  </div>
                  {quickCodeInput && (
                    <button
                      type="button"
                      onClick={() => setQuickCodeInput('')}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Matched Order Fast Handover Card */}
              {matchedQuickOrder && (
                <div className="p-3.5 bg-slate-950 border-2 border-emerald-500/70 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-lg text-amber-300 bg-amber-500/10 px-2.5 py-0.5 rounded-lg border border-amber-500/30">
                        #{getPickupCode(matchedQuickOrder)}
                      </span>
                      <span className="font-extrabold text-white text-sm">{matchedQuickOrder.studentName}</span>
                      <span className="text-xs text-emerald-400 font-bold">₦{matchedQuickOrder.totalPrice.toLocaleString()} ({matchedQuickOrder.paymentMethod})</span>
                      <span className={`text-xs px-2.5 py-0.5 rounded font-bold uppercase ${matchedQuickOrder.status === 'Completed' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                        {matchedQuickOrder.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 line-clamp-1">
                      {matchedQuickOrder.items?.map(it => `${it.scoops}x ${it.dishName?.replace(/^\[(Counter Walk-in|Plate #\d+)\]\s*/i, '')}`).join(' • ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        handleOrderStatusChange(matchedQuickOrder.id, 'Completed');
                        setQuickCodeInput('');
                        forceUnlockScroll();
                      }}
                      disabled={matchedQuickOrder.status === 'Completed'}
                      className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 shadow-lg ${
                        matchedQuickOrder.status === 'Completed'
                          ? 'bg-slate-800 text-slate-400 cursor-not-allowed'
                          : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-500/20'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{matchedQuickOrder.status === 'Completed' ? 'Already Handed Over' : 'Mark Handed Over'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedPrintOrder(matchedQuickOrder)}
                      className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      title="Print Thermal Receipt"
                    >
                      <Printer className="w-4 h-4 text-emerald-400" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Filter Bar 1: Date Range Tabs */}
            <div className="bg-slate-900 p-3 rounded-2xl border border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-brand-orange" /> Period:
                </span>
                {[
                  { key: 'all', label: 'All Time' },
                  { key: 'today', label: 'Today' },
                  { key: 'week', label: 'This Week' },
                  { key: 'month', label: 'This Month' }
                ].map(tf => (
                  <button
                    key={tf.key}
                    onClick={() => setDateFilter(tf.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                      dateFilter === tf.key
                        ? 'bg-brand-orange text-white shadow-orange-glow'
                        : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                    }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>

              <div className="text-xs font-bold text-amber-300 flex items-center gap-2">
                <span>
                  Period Revenue:{' '}
                  <strong className="text-white text-sm font-black">
                    {isRevenueVisible ? `₦${totalRevenue.toLocaleString()}` : '₦ ••••••'}
                  </strong>{' '}
                  ({filteredOrders.length} orders)
                </span>
                <button
                  type="button"
                  onClick={handleToggleRevenueVisibility}
                  className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors"
                  title={isRevenueVisible ? 'Hide Revenue' : 'Enter passcode to view revenue'}
                >
                  {isRevenueVisible ? <Eye className="w-3.5 h-3.5 text-brand-lemon-glow" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Filter Bar 2: Status Filter Pills */}
            <div className="flex items-center space-x-2 overflow-x-auto pb-1 text-xs">
              <span className="text-slate-400 font-bold flex items-center gap-1 shrink-0">
                <Filter className="w-3.5 h-3.5 text-brand-lemon-glow" /> Status:
              </span>
              {[
                { key: 'all', label: `All (${filteredOrders.length})` },
                { key: 'Pending Payment Verification', label: `Pending (${pendingCount})` },
                { key: 'Preparing', label: `Cooking (${preparingCount})` },
                { key: 'Ready for Pickup', label: `Ready (${readyCount})` },
                { key: 'Completed', label: `Completed (${completedCount})` },
                { key: 'Cancelled', label: `Cancelled (${cancelledCount})` }
              ].map(sf => (
                <button
                  key={sf.key}
                  onClick={() => setStatusFilter(sf.key)}
                  className={`px-3 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-colors ${
                    statusFilter === sf.key
                      ? 'bg-slate-800 text-brand-lemon-glow border border-brand-lemon/50'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  {sf.label}
                </button>
              ))}
            </div>

            {/* Orders Feed List */}
            {filteredOrders.length === 0 ? (
              <div className="glass-card p-12 rounded-3xl text-center border border-slate-800">
                <PackageCheck className="w-12 h-12 text-slate-600 mx-auto mb-2" />
                <p className="font-extrabold text-white">No student orders match your selected filters</p>
                <p className="text-xs text-slate-500 mt-1">Try switching date range or status filters above.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredOrders.map((ord) => {
                  const codeDisplay = getPickupCode(ord);
                  const orderTimeStr = new Date(ord.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  const orderDateStr = new Date(ord.createdAt || Date.now()).toLocaleDateString();

                  return (
                    <div
                      key={ord.id}
                      className="glass-card p-5 rounded-3xl border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                    >
                      <div className="space-y-3 max-w-xl">
                        
                        {/* Header Badge Row */}
                        <div className="flex items-center space-x-3 flex-wrap gap-y-2">
                          <span className="font-mono text-xs font-black bg-slate-950 text-brand-orange px-2.5 py-1 rounded-lg border border-slate-800">
                            #{ord.id}
                          </span>

                          <span className="flex items-center gap-1 font-mono text-xs font-black bg-brand-orange/20 text-amber-300 px-3 py-1 rounded-lg border border-brand-orange/50 shadow-inner">
                            <Key className="w-3.5 h-3.5 text-brand-orange" /> Pickup Code: <strong className="text-amber-300 text-sm font-mono">#{codeDisplay}</strong>
                          </span>

                          {ord.isOfflineOrder && (
                            <span className="flex items-center gap-1 font-mono text-xs font-bold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-lg border border-emerald-500/40">
                              📶 Offline Token
                            </span>
                          )}

                          {ord.scheduledTime && (
                            <span className="flex items-center gap-1.5 font-mono text-xs font-black bg-amber-500/20 text-amber-300 px-3 py-1 rounded-lg border border-amber-500/50 shadow-inner">
                              <Clock className="w-3.5 h-3.5 text-amber-400" /> Scheduled Pickup: <strong className="text-white text-xs font-extrabold">{ord.scheduledTime}</strong>
                            </span>
                          )}
                        </div>

                        {/* Customer & Address Details Box */}
                        <div className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                              <User className="w-4 h-4 text-brand-orange" />
                              Student: <span className="text-brand-lemon-glow font-black text-sm">{ord.studentName}</span>
                            </p>

                            <button
                              onClick={() => setSelectedPrintOrder(ord)}
                              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-amber-300 text-xs font-bold rounded-lg border border-amber-500/30 flex items-center gap-1"
                              title="Print official receipt"
                            >
                              <Printer className="w-3 h-3 text-amber-400" />
                              <span>Print Receipt</span>
                            </button>
                          </div>

                          <p className="text-xs text-slate-300 font-mono">{ord.studentEmail}</p>

                          {ord.studentPhone && (
                            <div className="pt-0.5">
                              <a
                                href={`https://wa.me/${ord.studentPhone.startsWith('0') ? '234' + ord.studentPhone.slice(1) : ord.studentPhone}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-400 hover:underline bg-emerald-950/60 px-2.5 py-1 rounded-lg border border-emerald-500/40"
                              >
                                <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                                <span>WhatsApp Student: {ord.studentPhone}</span>
                              </a>
                            </div>
                          )}

                          <p className="text-xs font-bold pt-1 text-sky-300 flex items-center gap-1">
                            {ord.isHostelDelivery ? (
                              <>
                                <MapPin className="w-3.5 h-3.5 text-sky-400" />
                                <span>{ord.hostelAddress?.toLowerCase().includes('faculty') || ord.hostelAddress?.toLowerCase().includes('house') ? '🏢 Faculty Delivery: ' : '🏫 Hostel Delivery: '}</span>
                                <span className="text-white font-bold">{ord.hostelAddress}</span>
                              </>
                            ) : ord.isPhoneReservation ? (
                              <>
                                <Phone className="w-3.5 h-3.5 text-amber-400" />
                                <span className="text-amber-300 font-bold">📞 Phone Meal Reservation (Physical Pickup)</span>
                                {ord.scheduledTime && <span className="text-slate-400 font-mono text-[11px]">({ord.scheduledTime})</span>}
                              </>
                            ) : (
                              <>
                                <Package className="w-3.5 h-3.5 text-brand-lemon-glow" />
                                Cafeteria Pickup
                              </>
                            )}
                          </p>

                          {ord.confirmedByAdmin && (
                            <p className="text-xs text-slate-400 pt-0.5 font-medium">
                              Last updated by: <strong className="text-slate-200">{ord.confirmedByAdmin}</strong>
                            </p>
                          )}
                        </div>

                        {/* Itemized Order Breakdown */}
                        <div className="space-y-1">
                          <p className="text-xs uppercase font-extrabold text-slate-300">Items Ordered:</p>
                          <div className="flex flex-wrap gap-2">
                            {ord.items.map((item, idx) => (
                              <span key={idx} className="bg-slate-950 text-slate-200 text-xs font-semibold px-2.5 py-1 rounded-xl border border-slate-800">
                                {item.dishName} ({item.scoops} {item.unitType || 'portion'}{item.scoops > 1 ? 's' : ''})
                              </span>
                            ))}
                            {ord.includeTakeoutPack && (
                              <span className="bg-brand-orange/10 text-brand-orange-glow text-xs font-semibold px-2 py-1 rounded-xl border border-brand-orange/30">
                                Plastic Takeout Container ({ord.plateSizeName || (ord.plateSize ? `₦${ord.plateSize} plate` : 'Takeout pack')}) (+₦{(ord.takeoutFee !== undefined ? ord.takeoutFee : 300).toLocaleString()})
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Special Meal Instructions Badge (Visible to Kitchen Staff) */}
                        {ord.mealInstructions && String(ord.mealInstructions).trim() && (
                          <div className="p-2.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 font-bold">
                            ⚠️ Kitchen Instruction: <span className="text-white font-black">{String(ord.mealInstructions).trim()}</span>
                          </div>
                        )}

                      </div>

                      {/* Right Action Column */}
                      <div className="lg:text-right space-y-3">
                        <div>
                          <span className="text-xs uppercase font-extrabold text-slate-300 block">Total Amount</span>
                          <span className="text-2xl font-black text-white">₦{ord.totalPrice.toLocaleString()}</span>
                        </div>

                        <div className="space-y-2">
                          <span className="text-xs font-bold text-slate-400 block">Update Order Status:</span>
                          <div className="flex flex-wrap gap-1.5 lg:justify-end">
                            <button
                              onClick={() => handleOrderStatusChange(ord.id, 'Payment Confirmed & Preparing')}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                                ord.status === 'Payment Confirmed & Preparing' || ord.status === 'Preparing'
                                  ? 'bg-amber-500 text-slate-950 font-black shadow-lg'
                                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                              }`}
                            >
                              Confirm Payment & Cook
                            </button>

                            <button
                              onClick={() => handleOrderStatusChange(ord.id, 'Ready for Pickup / Out for Delivery')}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                                ord.status && ord.status.includes('Ready')
                                  ? 'bg-sky-500 text-slate-950 font-black shadow-lg'
                                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                              }`}
                            >
                              Ready / Delivery
                            </button>

                            <button
                              onClick={() => handleOrderStatusChange(ord.id, 'Completed')}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                                ord.status === 'Completed'
                                  ? 'bg-brand-lemon text-slate-950 font-black shadow-lemon-glow'
                                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                              }`}
                            >
                              Completed
                            </button>

                            <button
                              onClick={() => handleOrderStatusChange(ord.id, 'Cancelled')}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                                ord.status === 'Cancelled'
                                  ? 'bg-rose-600 text-white font-black'
                                  : 'bg-slate-950 text-rose-400 hover:bg-rose-500/20 border border-slate-800'
                              }`}
                            >
                              Cancel Order
                            </button>

                            <button
                              onClick={() => handleDeleteOrder(ord.id)}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-extrabold bg-slate-950 text-slate-500 hover:text-rose-400 border border-slate-800 transition-colors flex items-center gap-1"
                              title="Permanently remove order record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      </div>

                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Printable Official Receipt Modal Triggered by Admin */}
        {selectedPrintOrder && (
          <OfficialReceiptModal
            order={selectedPrintOrder}
            autoPrint={autoPrintReceipt}
            onClose={() => {
              setSelectedPrintOrder(null);
              setAutoPrintReceipt(false);
              if (!isWalkInModalOpen) {
                forceUnlockScroll();
              }
            }}
          />
        )}

        {/* TAB 3: ADMIN STAFF ROSTER */}
        {activeTab === 'staff' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-xl font-black text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-brand-lemon-glow" /> Vendor Staff Roster
              </h2>
              <p className="text-xs text-slate-400">Previously registered and logged-in administrator staff members.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {staffList.map((staff) => (
                <div
                  key={staff.id}
                  className="glass-card p-5 rounded-3xl border border-slate-800 space-y-3"
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-12 h-12 rounded-2xl bg-brand-lemon/20 text-brand-lemon-glow border border-brand-lemon/40 flex items-center justify-center font-black text-lg">
                      {staff.name ? staff.name.charAt(0) : 'S'}
                    </div>
                    <div>
                      <h4 className="font-extrabold text-white text-base">{staff.name}</h4>
                      <p className="text-xs text-slate-400 font-mono">{staff.email}</p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex justify-between items-center text-xs">
                    <span className="text-slate-500">Last Logged In:</span>
                    <span className="text-brand-lemon-glow font-semibold">
                      {new Date(staff.lastLogin).toLocaleDateString()} at {new Date(staff.lastLogin).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: ADD NEW FOOD FORM WITH PHOTO UPLOADER */}
        {activeTab === 'add-dish' && (
          <div className="glass-card p-8 rounded-3xl border border-slate-800 max-w-2xl mx-auto space-y-6">
            <div>
              <h2 className="text-xl font-black text-white flex items-center gap-2">
                <Plus className="w-5 h-5 text-brand-lemon-glow" /> Add New Food to B'feastas Catalog
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Upload photos of your dish directly from your phone/device gallery!
              </p>
            </div>

            {dishSuccessMsg && (
              <div className="p-4 rounded-2xl bg-brand-lemon/20 border border-brand-lemon/40 text-brand-lemon-glow font-bold text-sm">
                {dishSuccessMsg}
              </div>
            )}

            {uploadSuccessMsg && (
              <div className="p-3 rounded-2xl bg-sky-500/20 border border-sky-400/40 text-sky-200 font-bold text-xs">
                {uploadSuccessMsg}
              </div>
            )}

            <form onSubmit={handleCreateDish} className="space-y-4">
              
              {/* Product Photo Upload Section (No Code Needed!) */}
              <div className="p-4 bg-slate-950 rounded-2xl border-2 border-dashed border-slate-800 text-center space-y-3">
                <div className="flex items-center justify-center space-x-3">
                  <img
                    src={newDish.image || '/images/jollof_rice.png'}
                    alt="Preview"
                    className="w-20 h-20 rounded-2xl object-cover border border-slate-700 shadow-md"
                  />
                  <div className="text-left space-y-1">
                    <p className="text-xs font-bold text-white flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-brand-lemon-glow" /> Product Food Photo
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Tap below to select a photo from your phone or device gallery.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-center space-x-3">
                  <label className="cursor-pointer bg-brand-orange hover:bg-orange-600 text-white text-xs font-extrabold px-4 py-2.5 rounded-xl shadow-orange-glow flex items-center gap-2 transition-transform hover:scale-105">
                    <Upload className="w-4 h-4" />
                    <span>{uploadingImage ? 'Uploading Photo...' : '📁 Upload Photo from Device'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileUpload(e, false)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Dish / Item Name</label>
                <input
                  type="text"
                  required
                  value={newDish.name}
                  onChange={(e) => setNewDish({ ...newDish, name: e.target.value })}
                  placeholder="e.g. Viju Milk 50cl / Sosa Orange Juice"
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none focus:border-brand-orange font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newDish.description}
                  onChange={(e) => setNewDish({ ...newDish, description: e.target.value })}
                  placeholder="Short appetizing description..."
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none focus:border-brand-orange"
                />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Price (₦)</label>
                  <input
                    type="number"
                    required
                    value={newDish.price}
                    onChange={(e) => setNewDish({ ...newDish, price: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Initial Stock Count</label>
                  <input
                    type="number"
                    required
                    value={newDish.scoopsLeft}
                    onChange={(e) => setNewDish({ ...newDish, scoopsLeft: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Unit Type</label>
                  <select
                    value={newDish.unitType}
                    onChange={(e) => setNewDish({ ...newDish, unitType: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none font-bold"
                  >
                    <option value="bottle">bottle</option>
                    <option value="scoop">scoop</option>
                    <option value="portion">portion</option>
                    <option value="piece">piece</option>
                    <option value="plate">plate</option>
                    <option value="wrap">wrap</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Category</label>
                  <select
                    value={newDish.category}
                    onChange={(e) => {
                      const cat = e.target.value;
                      const autoUnit = cat === 'Drinks & Refreshments' ? 'bottle'
                        : cat === 'Bread' ? 'loaf'
                        : cat === 'Yam Dishes' ? 'portion'
                        : cat === 'Chicken & Proteins' ? 'portion'
                        : cat === 'Sides & Extras' ? 'piece'
                        : cat === 'Swallow & Soups' ? 'plate'
                        : 'scoop';
                      setNewDish(prev => ({ ...prev, category: cat, unitType: autoUnit }));
                    }}
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                  >
                    <option value="Rice Dishes">Rice Dishes</option>
                    <option value="Pasta & Noodles">Pasta & Noodles</option>
                    <option value="Yam Dishes">Yam Dishes</option>
                    <option value="Bread">Bread</option>
                    <option value="Chicken & Proteins">Chicken & Proteins</option>
                    <option value="Swallow & Soups">Swallow & Soups</option>
                    <option value="Sides & Extras">Sides & Extras</option>
                    <option value="Made-to-Order & On-Demand">Made-to-Order & On-Demand</option>
                    <option value="Drinks & Refreshments">Drinks & Refreshments</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-300">Custom Image Link (Optional)</label>
                    {newDish.image && (
                      <button
                        type="button"
                        onClick={() => setNewDish(prev => ({ ...prev, image: '' }))}
                        className="text-[10px] text-rose-400 hover:text-rose-300 font-extrabold"
                      >
                        ✕ Clear Photo
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={newDish.image?.startsWith('data:') ? '[Uploaded Device Photo]' : newDish.image}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val !== '[Uploaded Device Photo]') {
                        setNewDish(prev => ({ ...prev, image: val }));
                      }
                    }}
                    placeholder="Leave blank for auto photo"
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={addingDish}
                className="w-full py-4 rounded-2xl bg-brand-lemon hover:bg-lime-400 text-slate-950 font-black text-sm transition-all shadow-lemon-glow"
              >
                {addingDish ? 'Publishing Food...' : 'Publish Food to Live Catalog'}
              </button>
            </form>
          </div>
        )}

        {/* TAB 5: VENDOR BANK ACCOUNT & APP SETTINGS (NO CODE NEEDED) */}
        {activeTab === 'settings' && (
          <div className="glass-card p-8 rounded-3xl border border-slate-800 max-w-2xl mx-auto space-y-6">
            <div>
              <h2 className="text-xl font-black text-white flex items-center gap-2">
                <span>⚙️ No-Code Vendor Payment & Contact Settings</span>
              </h2>
              <p className="text-xs text-slate-400">
                Staff can permanently update bank transfer details and WhatsApp numbers directly from this panel without writing any code.
              </p>
            </div>

            {settingsSuccessMsg && (
              <div className="p-4 rounded-2xl bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{settingsSuccessMsg}</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Bank Account Holder Name</label>
                <input
                  type="text"
                  required
                  value={vendorSettings.accountName || ''}
                  onChange={(e) => setVendorSettings({ ...vendorSettings, accountName: e.target.value })}
                  placeholder="e.g. OLARONKE OGIDAN"
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Bank Name</label>
                  <input
                    type="text"
                    required
                    value={vendorSettings.bankName || ''}
                    onChange={(e) => setVendorSettings({ ...vendorSettings, bankName: e.target.value })}
                    placeholder="e.g. MONIEPOINT"
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Moniepoint Account Number</label>
                  <input
                    type="text"
                    required
                    value={vendorSettings.accountNumber || ''}
                    onChange={(e) => setVendorSettings({ ...vendorSettings, accountNumber: e.target.value })}
                    placeholder="e.g. 8234786544"
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm font-mono focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Staff WhatsApp Contact Name</label>
                  <input
                    type="text"
                    required
                    value={vendorSettings.whatsappName || ''}
                    onChange={(e) => setVendorSettings({ ...vendorSettings, whatsappName: e.target.value })}
                    placeholder="e.g. Isaac"
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Staff WhatsApp Phone Number</label>
                  <input
                    type="text"
                    required
                    value={vendorSettings.whatsappNumber || ''}
                    onChange={(e) => setVendorSettings({ ...vendorSettings, whatsappNumber: e.target.value })}
                    placeholder="e.g. 08133314798"
                    className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm font-mono focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Plastic Takeout Container Fee (₦)</label>
                <input
                  type="number"
                  required
                  value={vendorSettings.takeoutPrice || 300}
                  onChange={(e) => setVendorSettings({ ...vendorSettings, takeoutPrice: Number(e.target.value) })}
                  placeholder="300"
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm font-mono focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Website Hero Title</label>
                <input
                  type="text"
                  value={vendorSettings.heroTitle || ''}
                  onChange={(e) => setVendorSettings({ ...vendorSettings, heroTitle: e.target.value })}
                  placeholder="e.g. Welcome to B'feastas"
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Website Hero Subtitle / Description</label>
                <textarea
                  rows={3}
                  value={vendorSettings.heroSubtitle || ''}
                  onChange={(e) => setVendorSettings({ ...vendorSettings, heroSubtitle: e.target.value })}
                  placeholder="Enter homepage custom subtitle copy..."
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Top Announcement Header</label>
                <input
                  type="text"
                  value={vendorSettings.announcementText || ''}
                  onChange={(e) => setVendorSettings({ ...vendorSettings, announcementText: e.target.value })}
                  placeholder="e.g. Topfaith University Campus Gourmet Dining"
                  className="w-full bg-slate-950 border border-slate-700 text-white px-4 py-3 rounded-xl text-sm focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="w-full py-4 rounded-2xl bg-brand-lemon hover:bg-lime-400 text-slate-950 font-black text-sm transition-all shadow-lemon-glow"
              >
                {savingSettings ? 'Saving Settings...' : 'Save Settings permanently'}
              </button>
            </form>
          </div>
        )}

        {/* Table & Counter QR Code Generator Modal */}
        <QRCodeModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
        />

        {/* 4-Digit Revenue Passcode Modal */}
        {isPasscodeModalOpen && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsPasscodeModalOpen(false);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200"
          >
            <div className="w-full max-w-xs bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden text-slate-100 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-brand-orange/20 text-brand-orange border border-brand-orange/40 flex items-center justify-center">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white">Revenue Passcode</h3>
                    <p className="text-[11px] text-slate-400">Enter 4-digit PIN to view</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPasscodeModalOpen(false)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleVerifyRevenuePasscode} className="space-y-3">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  autoFocus
                  value={revenuePasscodeInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                    setRevenuePasscodeInput(digits);
                    if (revenuePasscodeError) setRevenuePasscodeError('');
                  }}
                  placeholder="• • • •"
                  className="w-full bg-slate-950 border-2 border-slate-700 focus:border-brand-orange text-white text-center text-2xl font-mono font-black tracking-[0.5em] py-3 rounded-2xl focus:outline-none"
                />

                {revenuePasscodeError && (
                  <p className="text-xs font-bold text-rose-400 text-center">
                    {revenuePasscodeError}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsPasscodeModalOpen(false)}
                    className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={revenuePasscodeInput.length < 4}
                    className="flex-1 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-brand-orange to-amber-500 hover:from-orange-500 hover:to-amber-600 text-slate-950 disabled:opacity-40"
                  >
                    Unlock
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Walk-in Cash / Counter Sale POS Modal */}
        {isWalkInModalOpen && (() => {
          const walkInItemsTotal = walkInCart.reduce((sum, i) => sum + (Number(i.price) * Number(i.scoops)), 0);
          const activeWalkInPlates = walkInTakeoutPack ? walkInPlates.filter(p => Number(p.count) > 0) : [];
          const walkInTotalPlateCount = activeWalkInPlates.reduce((sum, p) => sum + Number(p.count), 0);
          const walkInPlateCountNum = Math.max(1, walkInTotalPlateCount || 1);
          const walkInTakeoutTotal = activeWalkInPlates.reduce((sum, p) => sum + (Number(p.price) * Number(p.count)), 0);
          const isPhoneOrder = walkInOrderType === 'phone';
          const isDelivery = isPhoneOrder && walkInPhoneFulfillment === 'delivery';
          const isWalkInDelivery = isDelivery;
          const isPhoneReservation = isPhoneOrder && walkInPhoneFulfillment === 'pickup';

          const walkInFullAddress = isDelivery
            ? `${walkInDeliveryAddress}${walkInDeliveryRoomNote.trim() ? ` - ${walkInDeliveryRoomNote.trim()}` : ''}`
            : (isPhoneReservation ? 'Cafeteria Physical Pickup (Call-Ahead Reservation)' : '');

          const walkInDeliveryFee = isDelivery ? calculateDeliveryFee(walkInFullAddress, walkInPlateCountNum) : 0;
          const walkInGrandTotal = walkInItemsTotal + walkInTakeoutTotal + walkInDeliveryFee;

          const handleAdjustWalkInPlate = (plateId, delta) => {
            setWalkInPlates(prev => prev.map(p => (
              p.id === plateId ? { ...p, count: Math.max(0, Number(p.count) + delta) } : p
            )));
          };

          const handleAddCustomWalkInPlate = () => {
            const parsedPrice = Math.floor(Number(walkInCustomPlatePrice));
            if (!parsedPrice || parsedPrice <= 0) return;
            setWalkInPlates(prev => {
              const existing = prev.find(p => Number(p.price) === parsedPrice);
              if (existing) {
                return prev.map(p => Number(p.price) === parsedPrice ? { ...p, count: Number(p.count) + 1 } : p);
              }
              return [...prev, {
                id: `plate-custom-${parsedPrice}-${Date.now()}`,
                label: `₦${parsedPrice} Plate`,
                price: parsedPrice,
                count: 1
              }];
            });
            setWalkInCustomPlatePrice('');
          };

          return (
            <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200 print:hidden">
              <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden text-slate-100 flex flex-col max-h-[92vh]">
                {/* Modal Header */}
                <div className="bg-gradient-to-r from-emerald-600 via-teal-700 to-emerald-800 p-5 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center font-bold">
                      <ReceiptText className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black">Cafeteria Point of Sale (POS)</h3>
                      <p className="text-xs text-emerald-100">
                        {isDelivery 
                          ? '📞 Phone Call Delivery Order' 
                          : isPhoneReservation 
                          ? '📞 Phone Call Meal Reservation (Physical Pickup)' 
                          : '🚶 In-Person Counter Cash Order'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsWalkInModalOpen(false)}
                    className="p-2 rounded-xl bg-black/20 hover:bg-black/40 text-white transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-6 overflow-y-auto space-y-5 flex-1">
                  {walkInError && (
                    <div className="p-3 bg-red-500/20 border border-red-500/40 text-red-200 text-xs font-bold rounded-xl flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
                      <span>{walkInError}</span>
                    </div>
                  )}

                  {/* Mode Selector: Walk-in vs Phone Call */}
                  <div className="bg-slate-950 p-1.5 rounded-2xl border border-slate-800 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setWalkInOrderType('walkin');
                        setWalkInDirectHandedOver(true);
                      }}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 ${
                        walkInOrderType === 'walkin'
                          ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-slate-950 shadow-md font-black'
                          : 'text-slate-400 hover:text-white hover:bg-slate-900'
                      }`}
                    >
                      <span>🚶 In-Person Walk-in</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWalkInOrderType('phone');
                        setWalkInDirectHandedOver(false);
                      }}
                      className={`py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 ${
                        walkInOrderType === 'phone'
                          ? 'bg-gradient-to-r from-brand-orange to-amber-500 text-slate-950 shadow-md font-black'
                          : 'text-slate-400 hover:text-white hover:bg-slate-900'
                      }`}
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>📞 Phone Call Order</span>
                    </button>
                  </div>

                  {/* Phone Order Fulfillment Selector (Physical Pickup vs Campus Delivery) */}
                  {isPhoneOrder && (
                    <div className="p-3.5 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                      <label className="block text-xs font-black text-slate-200">
                        Phone Order Fulfillment:
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setWalkInPhoneFulfillment('pickup')}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            walkInPhoneFulfillment === 'pickup'
                              ? 'bg-emerald-500/20 border-emerald-500 text-white shadow-md'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 font-black text-xs text-emerald-400">
                            <Package className="w-4 h-4" />
                            <span>📍 Physical Cafeteria Pickup</span>
                          </div>
                          <p className="text-[11px] text-slate-300 mt-1">
                            Caller will come physically to cafeteria. Meal reserved ahead! <strong>Delivery: ₦0 (FREE)</strong>
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setWalkInPhoneFulfillment('delivery')}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            walkInPhoneFulfillment === 'delivery'
                              ? 'bg-amber-500/20 border-amber-500 text-white shadow-md'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 font-black text-xs text-amber-400">
                            <Truck className="w-4 h-4" />
                            <span>🚚 Campus Delivery</span>
                          </div>
                          <p className="text-[11px] text-slate-300 mt-1">
                            Rider delivers to hostel or faculty building. Standard delivery fee applies.
                          </p>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Physical Pickup Meal Reservation Banner */}
                  {isPhoneReservation && (
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-emerald-300 text-xs flex items-center gap-2">
                      <Package className="w-4 h-4 shrink-0 text-emerald-400" />
                      <span>
                        <strong>Call-Ahead Meal Reservation:</strong> Student called to reserve their food and will come physically to the cafeteria to pick it up. <strong>No delivery fee is charged (₦0).</strong> Kitchen prepares it ahead so it is hot and ready when they arrive!
                      </span>
                    </div>
                  )}

                  {/* Campus Delivery Banner */}
                  {isDelivery && (
                    <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-amber-300 text-xs flex items-center gap-2">
                      <Truck className="w-4 h-4 shrink-0 text-amber-400" />
                      <span><strong>Campus Delivery:</strong> Delivery fee is added automatically, and the order will be tracked for rider dispatch!</span>
                    </div>
                  )}

                  {/* Customer Information Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-extrabold text-slate-300 mb-1">
                        {isPhoneOrder ? 'Caller / Student Name *' : 'Customer Name or Note (Optional)'}:
                      </label>
                      <input
                        type="text"
                        value={walkInCustomerName}
                        onChange={(e) => setWalkInCustomerName(e.target.value)}
                        placeholder={isPhoneOrder ? 'e.g. Chisom (Caller)' : 'e.g. Student in Blue / Chisom'}
                        className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-extrabold text-slate-300 mb-1">
                        {isPhoneOrder ? 'Caller Phone Number *' : 'Phone Number (Optional)'}:
                      </label>
                      <input
                        type="tel"
                        value={walkInCustomerPhone}
                        onChange={(e) => setWalkInCustomerPhone(e.target.value)}
                        placeholder="e.g. 0812 345 6789"
                        className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Expected Arrival Time / Note (For Phone Meal Reservation) */}
                  {isPhoneReservation && (
                    <div>
                      <label className="block text-xs font-extrabold text-slate-300 mb-1">
                        Expected Arrival Time / Note (Optional):
                      </label>
                      <input
                        type="text"
                        value={walkInPickupTimeNote}
                        onChange={(e) => setWalkInPickupTimeNote(e.target.value)}
                        placeholder="e.g. Arriving in 15 mins / Lunch break 1:30 PM"
                        className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Payment Method Selector */}
                  <div>
                    <label className="block text-xs font-extrabold text-slate-300 mb-1">
                      Payment Method:
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {['Cash', 'Bank Transfer', 'POS'].map(method => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setWalkInPaymentMethod(method)}
                          className={`py-2 px-2 rounded-xl text-xs font-black border transition-all text-center ${
                            walkInPaymentMethod === method
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {method === 'Cash' ? '💵 Cash' : method === 'POS' ? '💳 POS' : '📱 Transfer'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Delivery Location Section (Only for Phone Delivery Orders) */}
                  {isDelivery && (
                    <div className="p-4 bg-slate-950 rounded-2xl border border-amber-500/30 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 text-brand-orange" /> Delivery Destination:
                        </label>
                        <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setWalkInDeliveryCategory('faculty');
                              setWalkInDeliveryAddress(FACULTY_LOCATIONS[0]);
                            }}
                            className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                              walkInDeliveryCategory === 'faculty'
                                ? 'bg-amber-500 text-slate-950'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            🏢 Faculty (₦700/500)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setWalkInDeliveryCategory('hostel');
                              setWalkInDeliveryAddress(HOSTEL_LOCATIONS[0]);
                            }}
                            className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                              walkInDeliveryCategory === 'hostel'
                                ? 'bg-amber-500 text-slate-950'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            🏠 Hostels (₦300/400)
                          </button>
                        </div>
                      </div>

                      {/* Location Quick Select Buttons */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {(walkInDeliveryCategory === 'faculty' ? FACULTY_LOCATIONS : HOSTEL_LOCATIONS).map(loc => {
                          const fee = calculateDeliveryFee(loc, walkInPlateCountNum);
                          const isSelected = walkInDeliveryAddress === loc;
                          return (
                            <button
                              key={loc}
                              type="button"
                              onClick={() => setWalkInDeliveryAddress(loc)}
                              className={`p-2 rounded-xl text-left border transition-all text-xs ${
                                isSelected
                                  ? 'bg-amber-500 text-slate-950 border-amber-400 font-black shadow-md'
                                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              <p className="font-bold truncate">{loc}</p>
                              <p className={`text-[11px] ${isSelected ? 'text-slate-900 font-extrabold' : 'text-amber-400'}`}>
                                ₦{fee.toLocaleString()}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      {/* Room No. / Landmark Note */}
                      <div>
                        <input
                          type="text"
                          value={walkInDeliveryRoomNote}
                          onChange={(e) => setWalkInDeliveryRoomNote(e.target.value)}
                          placeholder="Room No. / Office / Landmark (e.g. Room 204 or Ground Floor Entrance)"
                          className="w-full bg-slate-900 border border-slate-800 focus:border-amber-500 text-white px-3 py-2 rounded-xl text-xs focus:outline-none"
                        />
                      </div>

                      {/* Delivery Fee Calculation Badge */}
                      <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800/80">
                        <span className="text-slate-400">Calculated Delivery Fee ({walkInPlateCountNum} plate{walkInPlateCountNum === 1 ? '' : 's'}):</span>
                        <div className="text-right">
                          <span className="font-mono font-black text-amber-400 text-sm">
                            ₦{walkInDeliveryFee.toLocaleString()}
                          </span>
                          {walkInPlateCountNum >= 2 && !isHostelLocation(walkInFullAddress) && (
                            <span className="block text-[10px] text-emerald-400 font-bold">
                              🎁 ₦100 multi-plate discount applied!
                            </span>
                          )}
                          {walkInPlateCountNum >= 2 && isHostelLocation(walkInFullAddress) && (
                            <span className="block text-[10px] text-emerald-400 font-bold">
                              🍱 {walkInPlateCountNum}-plate hostel rate applied
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Dish Selector Section */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-slate-300 flex items-center gap-1.5">
                        <Flame className="w-4 h-4 text-brand-orange" /> Tap Dishes to Add to Order:
                      </label>
                      <input
                        type="text"
                        value={walkInSearch}
                        onChange={(e) => setWalkInSearch(e.target.value)}
                        placeholder="Filter menu..."
                        className="bg-slate-950 border border-slate-800 text-white px-2.5 py-1.5 rounded-lg text-xs focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-1 bg-slate-950/60 rounded-2xl border border-slate-800">
                      {dishes
                        .filter(d => !walkInSearch || d.name.toLowerCase().includes(walkInSearch.toLowerCase()))
                        .map(dish => {
                          const inCart = walkInCart.find(i => i.dishId === dish.id);
                          const isOutOfStock = dish.scoopsLeft <= 0;
                          return (
                            <button
                              key={dish.id}
                              type="button"
                              disabled={isOutOfStock}
                              onClick={() => handleAddWalkInDish(dish)}
                              className={`p-2 rounded-xl border text-left transition-all relative ${
                                isOutOfStock
                                  ? 'opacity-40 border-slate-800 bg-slate-950 cursor-not-allowed'
                                  : inCart
                                  ? 'bg-emerald-500/20 border-emerald-500 text-white'
                                  : 'bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-300'
                              }`}
                            >
                              <p className="text-xs font-bold line-clamp-1">{dish.name}</p>
                              <div className="flex items-center justify-between mt-1 text-xs">
                                <span className="font-mono text-emerald-400 font-extrabold">₦{Number(dish.price).toLocaleString()}</span>
                                <span className={`text-xs font-bold ${dish.scoopsLeft < 5 ? 'text-red-400' : 'text-slate-400'}`}>
                                  {dish.scoopsLeft} left
                                </span>
                              </div>
                              {inCart && (
                                <span className="absolute -top-1.5 -right-1.5 bg-emerald-500 text-slate-950 font-black text-xs w-5 h-5 rounded-full flex items-center justify-center border-2 border-slate-900">
                                  {inCart.scoops}
                                </span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {/* Items in Order Summary Table */}
                  {walkInCart.length > 0 && (
                    <div className="space-y-2 bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
                      <p className="text-xs font-black uppercase text-slate-200 tracking-wider">
                        Selected Items ({walkInCart.reduce((sum, i) => sum + i.scoops, 0)} portions):
                      </p>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {walkInCart.map(item => (
                          <div key={item.dishId} className="flex items-center justify-between text-xs bg-slate-900/80 p-2 rounded-xl">
                            <span className="font-bold text-white truncate max-w-[200px]">{item.dishName}</span>
                            <div className="flex items-center gap-3">
                              <span className="font-mono text-emerald-300 font-bold">₦{(item.price * item.scoops).toLocaleString()}</span>
                              <div className="flex items-center gap-1.5 bg-slate-950 rounded-lg p-0.5 border border-slate-800">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateWalkInScoops(item.dishId, -1)}
                                  className="w-5 h-5 flex items-center justify-center text-slate-400 hover:text-white"
                                >
                                  -
                                </button>
                                <span className="text-xs font-mono font-black text-white px-1">{item.scoops}</span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateWalkInScoops(item.dishId, 1)}
                                  className="w-5 h-5 flex items-center justify-center text-slate-400 hover:text-white"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Special Meal Instruction Input (Prints on Kitchen Receipt if entered) */}
                  <div>
                    <label className="block text-xs font-extrabold text-amber-300 mb-1">
                      📝 Meal Instruction for Kitchen (Optional — prints on receipt):
                    </label>
                    <input
                      type="text"
                      maxLength={220}
                      value={walkInMealInstructions}
                      onChange={(e) => setWalkInMealInstructions(e.target.value)}
                      placeholder="e.g. No oil, more pepper, no onions, extra stew..."
                      className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 text-white px-3.5 py-2 rounded-xl text-xs focus:outline-none"
                    />
                  </div>

                  {/* Plate Size & Multi-Plate Quantity Section */}
                  <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-3">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-200">
                      <input
                        type="checkbox"
                        checked={walkInTakeoutPack}
                        onChange={(e) => setWalkInTakeoutPack(e.target.checked)}
                        className="rounded accent-emerald-500 w-4 h-4"
                      />
                      <span>Include Takeout Container / Packaging</span>
                    </label>

                    {walkInTakeoutPack && (
                      <div className="space-y-3 pt-2 border-t border-slate-800/80">
                        <div className="flex items-center justify-between">
                          <label className="block text-[11px] font-black uppercase tracking-wider text-slate-400">
                            Mix & Match Takeout Plates (Different Prices Allowed):
                          </label>
                          <span className="text-[11px] font-bold text-emerald-400">
                            {walkInTotalPlateCount} plate{walkInTotalPlateCount === 1 ? '' : 's'} selected
                          </span>
                        </div>

                        {/* Individual Steppers for Each Plate Price */}
                        <div className="space-y-1.5">
                          {walkInPlates.map(plate => (
                            <div
                              key={plate.id}
                              className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                                plate.count > 0
                                  ? 'bg-emerald-500/10 border-emerald-500/40'
                                  : 'bg-slate-900 border-slate-800'
                              }`}
                            >
                              <div>
                                <span className="text-xs font-bold text-white">{plate.label}</span>
                                <span className="ml-2 text-xs font-mono font-extrabold text-emerald-400">
                                  ₦{Number(plate.price).toLocaleString()}
                                </span>
                                {plate.count > 0 && (
                                  <span className="ml-2 text-[11px] text-slate-300 font-mono">
                                    = ₦{(Number(plate.price) * Number(plate.count)).toLocaleString()}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 bg-slate-950 p-1 rounded-lg border border-slate-800">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustWalkInPlate(plate.id, -1)}
                                  className="w-7 h-7 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm"
                                >
                                  -
                                </button>
                                <span className={`text-sm font-mono font-black px-2 min-w-[24px] text-center ${plate.count > 0 ? 'text-emerald-400' : 'text-slate-500'}`}>
                                  {plate.count}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustWalkInPlate(plate.id, 1)}
                                  className="w-7 h-7 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Custom Plate Price Adder */}
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="50"
                            step="50"
                            value={walkInCustomPlatePrice}
                            onChange={(e) => setWalkInCustomPlatePrice(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomWalkInPlate();
                              }
                            }}
                            placeholder="Custom plate price (e.g. 150, 400, 500)..."
                            className="flex-1 bg-slate-900 border border-slate-800 focus:border-emerald-500 text-white px-3 py-2 rounded-xl text-xs focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleAddCustomWalkInPlate}
                            className="px-3.5 py-2 rounded-xl text-xs font-black bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 transition-colors whitespace-nowrap"
                          >
                            + Add Plate
                          </button>
                        </div>

                        {/* Plate Subtotal Calculation Line */}
                        <div className="flex items-center justify-between text-xs text-slate-300 pt-1 border-t border-slate-800/60">
                          <span>Takeout Plates Total ({walkInTotalPlateCount}):</span>
                          <span className="font-mono font-bold text-emerald-300">
                            ₦{walkInTakeoutTotal.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Immediate Handover checkbox (for in-person walk-ins only) */}
                    {walkInOrderType === 'walkin' && (
                      <div className="pt-2 border-t border-slate-800/80">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-300">
                          <input
                            type="checkbox"
                            checked={walkInDirectHandedOver}
                            onChange={(e) => setWalkInDirectHandedOver(e.target.checked)}
                            className="rounded accent-emerald-500 w-4 h-4"
                          />
                          <span>Immediately Handed Over (Mark as Completed)</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                {/* Modal Footer with Live Recalculations & Actions */}
                <div className="p-5 bg-slate-950 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span>Meals: ₦{walkInItemsTotal.toLocaleString()}</span>
                      {walkInTakeoutPack && <span>• Plates: ₦{walkInTakeoutTotal.toLocaleString()}</span>}
                      {isDelivery ? (
                        <span>• Delivery: ₦{walkInDeliveryFee.toLocaleString()}</span>
                      ) : isPhoneReservation ? (
                        <span className="text-emerald-400 font-bold">• Pickup: ₦0 (Free)</span>
                      ) : null}
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-black text-slate-300 uppercase">Total:</span>
                      <span className="text-2xl font-black text-emerald-400">
                        ₦{walkInGrandTotal.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      onClick={() => setIsWalkInModalOpen(false)}
                      className="px-3.5 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={walkInSubmitting || walkInCart.length === 0}
                      onClick={(e) => handleRecordWalkInSale(e, false)}
                      className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 transition-all disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>{walkInSubmitting ? 'Recording...' : 'Confirm Sale Only'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={walkInSubmitting || walkInCart.length === 0}
                      onClick={(e) => handleRecordWalkInSale(e, true)}
                      className="px-5 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-lg transition-all disabled:opacity-50 flex items-center gap-2"
                    >
                      <Printer className="w-4 h-4" />
                      <span>{walkInSubmitting ? 'Processing...' : 'Confirm & Print Receipt'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      </div>
    </div>
  );
}
