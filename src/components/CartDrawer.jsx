import React, { useState, useEffect } from 'react';
import { X, Trash2, Plus, Minus, ShoppingBag, ArrowRight, ShieldAlert, Package, Home, CheckSquare, Square, MapPin, AlertTriangle, Layers, Sparkles, Phone, Clock, Building2 } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useSocket } from '../context/SocketContext';
import { lockScroll, unlockScroll, forceUnlockScroll } from '../utils/scrollLock';
import { FACULTY_LOCATIONS, HOSTEL_LOCATIONS, calculateDeliveryFee, isHostelLocation } from '../utils/deliveryPricing';

const ALL_DELIVERY_LOCATIONS = [...FACULTY_LOCATIONS, ...HOSTEL_LOCATIONS];

export default function CartDrawer({ onOpenAuth }) {
  const {
    cart,
    addToCart,
    isCartOpen,
    setIsCartOpen,
    updateScoops,
    assignItemToPlate,
    removeFromCart,
    clearCart,
    autoSplitRicePlates,
    riceExceedsCapacity,
    activePlatesCount,
    mealsTotal,
    takeoutFee,
    deliveryFee,
    grandTotal,
    totalQuantityCount,
    includeTakeoutPack,
    setIncludeTakeoutPack,
    plateSize,
    setPlateSize,
    studentPhone,
    setStudentPhone,
    isHostelDelivery,
    setIsHostelDelivery,
    hostelAddress,
    setHostelAddress,
    scheduledTime,
    setScheduledTime,
    mealInstructions,
    setMealInstructions,
    checkout,
    isSubmitting
  } = useCart();

  const { user } = useAuth();
  const { settings } = useSettings();
  const { dishes } = useSocket();
  const [errorMsg, setErrorMsg] = useState('');
  const [deliveryCategory, setDeliveryCategory] = useState(() => {
    return HOSTEL_LOCATIONS.some(h => hostelAddress && hostelAddress.startsWith(h)) ? 'hostel' : 'faculty';
  });

  // Lock background scroll safely when drawer is open
  useEffect(() => {
    if (isCartOpen) {
      lockScroll();
      return () => {
        unlockScroll();
      };
    }
  }, [isCartOpen]);

  if (!isCartOpen) return null;

  // Filter live available sides & drinks that are in stock and not yet in student's cart
  const dynamicUpsellItems = (dishes || [])
    .filter(d => 
      d.isAvailable && 
      d.scoopsLeft > 0 && 
      (d.category === 'Sides & Extras' || d.category === 'Drinks & Refreshments' || d.category === 'Chicken & Proteins') &&
      !cart.some(cartItem => cartItem.dishId === d.id)
    )
    .slice(0, 2);

  const perPackFee = Number(settings.takeoutPrice) || 300;

  // Group cart items by plate number
  const platesMap = {};
  cart.forEach(item => {
    const pNum = item.plateNumber || 1;
    if (!platesMap[pNum]) platesMap[pNum] = [];
    platesMap[pNum].push(item);
  });

  const sortedPlateNumbers = Object.keys(platesMap).map(Number).sort((a, b) => a - b);
  const maxPlateNum = sortedPlateNumbers.length > 0 ? Math.max(...sortedPlateNumbers) : 1;

  const handleCheckout = async () => {
    setErrorMsg('');
    if (!user) {
      setErrorMsg('Please log in with your Topfaith campus email first.');
      onOpenAuth();
      return;
    }

    if (isHostelDelivery && (!hostelAddress || !hostelAddress.trim())) {
      setErrorMsg('Please select your Faculty building or Hostel for delivery.');
      return;
    }

    try {
      await checkout();
    } catch (err) {
      setErrorMsg(err.message || 'Error processing order');
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        onClick={() => setIsCartOpen(false)}
        className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
      ></div>

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-10">
        <div className="w-screen max-w-md bg-slate-950 border-l border-slate-800 shadow-2xl flex flex-col justify-between">
          
          {/* Header */}
          <div className="p-4 sm:p-6 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-brand-orange text-white flex items-center justify-center font-bold shadow-orange-glow">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-extrabold text-white text-lg">B'feastas Tray</h2>
                <p className="text-xs text-slate-400">
                  {totalQuantityCount} item{totalQuantityCount === 1 ? '' : 's'} across {activePlatesCount} Takeout Plate{activePlatesCount === 1 ? '' : 's'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsCartOpen(false)}
              className="p-2 rounded-xl text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Cart Items Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            
            {/* Student Auth Status */}
            {user ? (
              <div className="p-3 rounded-2xl bg-brand-lemon/10 border border-brand-lemon/30 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-brand-lemon-glow">Ordering as: {user.name}</p>
                  <p className="text-slate-200 text-xs font-mono">{user.email}</p>
                </div>
                <span className="px-2.5 py-1 bg-brand-lemon text-slate-950 font-black rounded-md text-xs">VERIFIED</span>
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Student Login Required</p>
                  <p className="text-xs text-slate-200 font-medium mt-0.5">Log in with your @topfaith.edu.ng email so staff identify your order.</p>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/50 text-rose-300 text-xs font-bold">
                {errorMsg}
              </div>
            )}

            {/* RICE CAPACITY EXCEEDED NOTIFICATION CALLOUT */}
            {riceExceedsCapacity && (
              <div className="p-4 rounded-2xl bg-amber-950/70 border-2 border-amber-500/50 text-amber-200 text-xs space-y-2.5 shadow-lg animate-in fade-in">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-extrabold text-white text-xs">Rice Packaging Notice</p>
                    <p className="text-xs text-amber-100 leading-relaxed mt-0.5 font-medium">
                      One Takeout Plate can hold a maximum of <strong>5 scoops of rice</strong>. Anything more than 5 scoops requires another Takeout Plate (e.g. ₦600 for 2 plates, ₦900 for 3 plates).
                    </p>
                  </div>
                </div>

                <button
                  onClick={autoSplitRicePlates}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all flex items-center justify-center space-x-1.5 shadow-md"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Organize into 5-Scoop Plates</span>
                </button>
              </div>
            )}

            {cart.length === 0 ? (
              <div className="text-center py-16 space-y-3">
                <ShoppingBag className="w-16 h-16 text-slate-700 mx-auto" />
                <p className="font-extrabold text-white text-base">Your tray is empty!</p>
                <p className="text-sm text-slate-300 max-w-xs mx-auto">
                  Browse B'feastas catalog to select Jollof, Chicken, Egusi or cold Zobo!
                </p>
              </div>
            ) : (
              <>
                {/* Smart Upsell Prompt - 100% Dynamic from Live Supabase Inventory */}
                {dynamicUpsellItems.length > 0 && (
                  <div className="p-3.5 bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-brand-lemon/10 border border-brand-orange/30 rounded-2xl space-y-2 mb-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-brand-orange flex items-center gap-1.5 uppercase tracking-wider">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400 animate-pulse" /> Complete Your Plate!
                      </span>
                      <span className="text-xs text-slate-300 font-bold">1-Tap Quick Add</span>
                    </div>
                    <div className={`grid ${dynamicUpsellItems.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                      {dynamicUpsellItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => addToCart(item, 1, 1)}
                          className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-left flex items-center space-x-2 transition-all group"
                        >
                          <img src={item.image} alt={item.name} className="w-8 h-8 rounded-lg object-cover" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-white truncate group-hover:text-brand-orange">+ {item.name}</p>
                            <p className="text-xs text-brand-lemon-glow font-black">₦{item.price.toLocaleString()}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Organised Items Grouped by Takeout Plate */}
                <div className="space-y-6">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <h4 className="text-xs uppercase font-extrabold text-slate-200 tracking-wider flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-brand-orange" /> Takeout Plate Arrangement
                    </h4>
                    <span className="text-xs font-bold text-brand-lemon-glow">
                      {activePlatesCount} Plate{activePlatesCount === 1 ? '' : 's'} (₦{takeoutFee.toLocaleString()})
                    </span>
                  </div>

                  {sortedPlateNumbers.map((plateNum) => {
                    const plateItems = platesMap[plateNum];
                    const plateRiceScoops = plateItems.filter(i => i.isRice).reduce((sum, i) => sum + i.scoops, 0);

                    return (
                      <div key={plateNum} className="bg-slate-900/90 rounded-3xl border border-slate-800 p-4 space-y-3 shadow-xl">
                        
                        {/* Plate Header */}
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                          <div className="flex items-center space-x-2">
                            <span className="w-7 h-7 rounded-xl bg-brand-orange/20 text-brand-orange font-black text-xs border border-brand-orange/40 flex items-center justify-center">
                              #{plateNum}
                            </span>
                            <span className="font-extrabold text-white text-sm">
                              🍱 Takeout Plate #{plateNum}
                            </span>
                          </div>

                          <div className="text-right">
                            <span className="text-xs font-bold text-slate-200 block">
                              Container Fee: <strong className="text-brand-orange">₦{perPackFee}</strong>
                            </span>
                            {plateRiceScoops > 0 && (
                              <span className={`text-xs font-black px-2.5 py-0.5 rounded-md ${
                                plateRiceScoops > 5 
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' 
                                  : 'bg-emerald-500/20 text-emerald-300'
                              }`}>
                                {plateRiceScoops} / 5 scoops rice max
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Plate Items List */}
                        <div className="space-y-2.5">
                          {plateItems.map((item) => (
                            <div
                              key={item.cartItemId}
                              className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800/90 space-y-2"
                            >
                              <div className="flex items-center space-x-3">
                                <img
                                  src={item.image}
                                  alt={item.dishName}
                                  className="w-12 h-12 rounded-xl object-cover border border-slate-800"
                                />
                                <div className="flex-1 min-w-0">
                                  <h5 className="font-extrabold text-white text-sm truncate">{item.dishName}</h5>
                                  <p className="text-xs text-brand-orange font-bold">
                                    ₦{item.price.toLocaleString()} / {item.unitType || 'portion'}
                                  </p>

                                  {/* Quantity Controls */}
                                  <div className="flex items-center space-x-2 mt-1">
                                    <button
                                      onClick={() => updateScoops(item.cartItemId, item.scoops - 1, 99)}
                                      className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center text-xs"
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <span className="text-xs font-bold text-brand-lemon-glow">
                                      {item.scoops} {item.unitType || 'portion'}{item.scoops > 1 ? 's' : ''}
                                    </span>
                                    <button
                                      onClick={() => updateScoops(item.cartItemId, item.scoops + 1, 99)}
                                      className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center text-xs"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>

                                <div className="text-right">
                                  <p className="text-sm font-black text-white">
                                    ₦{(item.price * item.scoops).toLocaleString()}
                                  </p>
                                  <button
                                    onClick={() => removeFromCart(item.cartItemId)}
                                    className="text-slate-400 hover:text-rose-400 p-1 mt-1 inline-block"
                                    title="Remove item"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Plate Assignment Selector */}
                              <div className="pt-2 border-t border-slate-900 flex items-center justify-between text-xs">
                                <span className="text-slate-300 font-semibold">Assign to Plate:</span>
                                <div className="flex items-center space-x-1">
                                  {[1, 2, 3, 4, 5].map((num) => (
                                    <button
                                      key={num}
                                      onClick={() => assignItemToPlate(item.cartItemId, num)}
                                      className={`px-2.5 py-1 rounded-lg font-bold text-xs border transition-colors ${
                                        (item.plateNumber || 1) === num
                                          ? 'bg-brand-orange text-white border-brand-orange shadow'
                                          : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                                      }`}
                                    >
                                      Plate #{num}
                                    </button>
                                  ))}
                                </div>
                              </div>

                            </div>
                          ))}
                        </div>

                      </div>
                    );
                  })}
                </div>

                {/* Takeout Options & Plate Size Selector */}
                <div className="glass-card p-4 rounded-2xl border border-slate-800 space-y-3">
                  <div
                    onClick={() => setIncludeTakeoutPack(!includeTakeoutPack)}
                    className="flex items-center justify-between cursor-pointer select-none"
                  >
                    <div className="flex items-center space-x-2.5">
                      <Package className="w-4 h-4 text-brand-lemon-glow" />
                      <div>
                        <p className="text-xs font-extrabold text-white">Plastic Takeout Containers</p>
                        <p className="text-xs text-slate-300">
                          {activePlatesCount} container plate{activePlatesCount === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-bold text-brand-orange">+₦{takeoutFee.toLocaleString()}</span>
                      {includeTakeoutPack ? (
                        <CheckSquare className="w-4 h-4 text-brand-orange" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-600" />
                      )}
                    </div>
                  </div>

                  {includeTakeoutPack && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1.5 animate-in fade-in">
                      <span className="text-xs font-bold text-slate-200 block">
                        Select Takeout Plate Size:
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { price: 100, label: 'Small', fee: '₦100' },
                          { price: 200, label: 'Medium', fee: '₦200' },
                          { price: 300, label: 'Large', fee: '₦300' }
                        ].map((plate) => (
                          <button
                            key={plate.price}
                            type="button"
                            onClick={() => setPlateSize(plate.price)}
                            className={`py-2 px-1 rounded-xl text-xs font-extrabold border transition-all text-center ${
                              plateSize === plate.price
                                ? 'bg-brand-orange text-white border-brand-orange shadow-orange-glow'
                                : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                            }`}
                          >
                            <span className="block text-xs">{plate.label}</span>
                            <span className="block text-xs font-mono text-amber-300">{plate.fee}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Student Phone / WhatsApp Number */}
                <div className="glass-card p-4 rounded-2xl border border-slate-800 space-y-2">
                  <label className="block text-xs font-extrabold text-white flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-brand-orange" /> Phone / WhatsApp Number:
                  </label>
                  <input
                    type="tel"
                    required
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    placeholder="e.g. 08123456789"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-brand-orange text-white px-3.5 py-2.5 rounded-xl text-xs font-mono focus:outline-none"
                  />
                  <p className="text-xs text-slate-300">
                    Vendor staff will contact you on WhatsApp using this number.
                  </p>
                </div>

                {/* Special Meal Preparation Instructions (Optional) */}
                <div className="glass-card p-4 rounded-2xl border border-amber-500/30 space-y-2.5 bg-amber-500/5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-extrabold text-white flex items-center gap-1.5">
                      <span>📝 Special Meal Instructions (Optional):</span>
                    </label>
                    <span className="text-[11px] font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                      Prints on Kitchen Ticket
                    </span>
                  </div>

                  {/* Quick-tap instruction chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {['No oil', 'More pepper', 'Less pepper', 'No onions', 'Extra stew', 'Stew on the side'].map((chip) => {
                      const isAdded = (mealInstructions || '').toLowerCase().includes(chip.toLowerCase());
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => {
                            if (isAdded) {
                              const cleaned = (mealInstructions || '')
                                .split(',')
                                .map(s => s.trim())
                                .filter(s => s && s.toLowerCase() !== chip.toLowerCase())
                                .join(', ');
                              setMealInstructions(cleaned);
                            } else {
                              setMealInstructions(prev => prev && prev.trim() ? `${prev.trim()}, ${chip}` : chip);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all ${
                            isAdded
                              ? 'bg-amber-500 text-slate-950 border-amber-400 font-black'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white hover:border-amber-500/50'
                          }`}
                        >
                          {isAdded ? `✓ ${chip}` : `+ ${chip}`}
                        </button>
                      );
                    })}
                  </div>

                  <textarea
                    rows={2}
                    maxLength={220}
                    value={mealInstructions}
                    onChange={(e) => setMealInstructions(e.target.value)}
                    placeholder="e.g. No oil, more pepper, no onions, put meat on top..."
                    className="w-full bg-slate-950 border border-slate-700 focus:border-amber-500 text-white px-3.5 py-2.5 rounded-xl text-xs focus:outline-none resize-none"
                  />
                  <p className="text-xs text-slate-300">
                    Tell the kitchen how you want your meal prepared. This will appear on your printed receipt.
                  </p>
                </div>

                {/* Scheduled Pre-Order / Time Slot Selector */}
                <div className="glass-card p-4 rounded-2xl border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-extrabold text-white flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-brand-orange" /> Pickup / Delivery Time Slot:
                    </label>
                    <span className="text-xs font-bold text-brand-lemon-glow bg-brand-lemon/10 px-2 py-0.5 rounded border border-brand-lemon/30">
                      Off-Peak Pre-Order
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'ASAP', label: 'Asap (Now)', desc: 'Immediate' },
                      { id: '12:30 PM', label: '12:30 PM', desc: 'Lunch Break' },
                      { id: '1:15 PM', label: '1:15 PM', desc: 'Afternoon' },
                      { id: '2:00 PM', label: '2:00 PM', desc: 'Post-Lecture' },
                      { id: '5:30 PM', label: '5:30 PM', desc: 'Dinner Slot' }
                    ].map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => setScheduledTime(slot.id)}
                        className={`p-2 rounded-xl text-center border transition-all ${
                          scheduledTime === slot.id
                            ? 'bg-brand-orange text-white border-brand-orange shadow-orange-glow'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <span className="block text-xs font-extrabold">{slot.label}</span>
                        <span className="block text-xs opacity-90">{slot.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Delivery Option */}
                <div className="glass-card p-4 rounded-2xl border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-extrabold text-white flex items-center gap-2">
                      <Home className="w-4 h-4 text-sky-400" /> Delivery or Pickup
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsHostelDelivery(false)}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition-colors ${
                        !isHostelDelivery
                          ? 'bg-brand-orange/20 border-brand-orange text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      Cafeteria Pickup (Free)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsHostelDelivery(true)}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition-colors ${
                        isHostelDelivery
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      Campus Delivery
                    </button>
                  </div>

                  {isHostelDelivery && (
                    <div className="space-y-3 pt-2 border-t border-slate-800 animate-in fade-in">
                      {/* Sub-tabs: Faculty Buildings vs Student Hostels */}
                      <div>
                        <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800 mb-2.5">
                          <button
                            type="button"
                            onClick={() => setDeliveryCategory('faculty')}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                              deliveryCategory === 'faculty'
                                ? 'bg-sky-500 text-slate-950 shadow'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            <Building2 className="w-3.5 h-3.5" />
                            <span>Faculty (Staff/Lecturers)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeliveryCategory('hostel')}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                              deliveryCategory === 'hostel'
                                ? 'bg-sky-500 text-slate-950 shadow'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            <span>🏫 Hostels (Students)</span>
                          </button>
                        </div>

                        <label className="block text-xs font-bold text-slate-200 flex items-center gap-1 mb-1.5">
                          <MapPin className="w-3.5 h-3.5 text-sky-400" />
                          {deliveryCategory === 'faculty' 
                            ? 'Select Faculty Building / Campus House:' 
                            : 'Select Student Hostel Hall:'}
                        </label>

                        <div className="grid grid-cols-2 gap-1.5">
                          {(deliveryCategory === 'faculty' ? FACULTY_LOCATIONS : HOSTEL_LOCATIONS).map((loc) => {
                            const isSelected = hostelAddress === loc;
                            const finalLocFee = calculateDeliveryFee(loc, activePlatesCount);
                            const isFacultyLoc = !isHostelLocation(loc);
                            const baseLocFee = isFacultyLoc ? (loc.toLowerCase().includes('mass') || loc.toLowerCase().includes('engineering') ? 700 : 500) : finalLocFee;
                            const showFacultyStrike = isFacultyLoc && activePlatesCount >= 2 && finalLocFee < baseLocFee;
                            return (
                              <button
                                key={loc}
                                type="button"
                                onClick={() => setHostelAddress(loc)}
                                className={`p-2.5 rounded-xl text-xs font-extrabold border transition-all text-left line-clamp-1 flex items-center justify-between gap-1 ${
                                  isSelected
                                    ? 'bg-sky-500/20 border-sky-400 text-sky-300 shadow-sm'
                                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                <span>{deliveryCategory === 'faculty' ? '🏢' : '🏫'} {loc}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {showFacultyStrike && (
                                    <span className="text-xs line-through text-slate-400 font-normal">₦{baseLocFee}</span>
                                  )}
                                  <span className={`text-xs px-2 py-0.5 rounded font-black ${isSelected ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>₦{finalLocFee.toLocaleString()}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 text-xs text-slate-200 flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>Pickup point: Ground-floor entrance / foyer of selected building.</span>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

          </div>

          {/* Money Breakdown Summary */}
          {cart.length > 0 && (
            <div className="p-6 bg-slate-900 border-t border-slate-800 space-y-4">
              
              <div className="space-y-2 text-xs text-slate-200 bg-slate-950 p-3.5 rounded-2xl border border-slate-800">
                <p className="text-xs uppercase font-extrabold text-slate-300 tracking-wider mb-1">
                  Order Summary:
                </p>

                {cart.map((item) => (
                  <div key={item.cartItemId} className="flex justify-between items-center text-slate-200 gap-2 font-medium">
                    <span className="truncate max-w-[200px] sm:max-w-[260px]">
                      [Plate #{item.plateNumber || 1}] {item.dishName} ({item.scoops} × ₦{item.price.toLocaleString()})
                    </span>
                    <span className="font-mono font-bold text-white shrink-0">
                      ₦{(item.price * item.scoops).toLocaleString()}
                    </span>
                  </div>
                ))}

                {takeoutFee > 0 && (
                  <div className="flex justify-between items-center text-brand-orange font-bold">
                    <span>Takeout Food Containers ({activePlatesCount} plate{activePlatesCount === 1 ? '' : 's'})</span>
                    <span className="font-mono font-bold shrink-0">₦{takeoutFee.toLocaleString()}</span>
                  </div>
                )}

                <div className="flex justify-between items-center text-sky-300 font-bold">
                  <div className="truncate max-w-[210px] sm:max-w-[270px]">
                    <span>{isHostelDelivery ? (hostelAddress && (hostelAddress.toLowerCase().includes('faculty') || hostelAddress.toLowerCase().includes('house')) ? 'Faculty Delivery' : 'Hostel Delivery') : 'Cafeteria Pickup'}</span>
                    {isHostelDelivery && activePlatesCount >= 2 && !isHostelLocation(hostelAddress) && (
                      <span className="block text-xs text-emerald-400 font-black">🎁 ₦100 2-Plate Discount applied!</span>
                    )}
                    {isHostelDelivery && activePlatesCount >= 2 && isHostelLocation(hostelAddress) && (
                      <span className="block text-xs text-emerald-400 font-black">🍱 {activePlatesCount}-Plate Hostel Rate</span>
                    )}
                  </div>
                  <span className="font-mono font-bold shrink-0">{deliveryFee > 0 ? `₦${deliveryFee.toLocaleString()}` : 'FREE'}</span>
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-slate-800 text-base font-black text-white">
                  <span>Grand Total</span>
                  <span className="text-brand-orange text-lg font-black">₦{grandTotal.toLocaleString()}</span>
                </div>
              </div>

              <button
                onClick={handleCheckout}
                disabled={isSubmitting}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-brand-orange to-amber-600 hover:from-orange-500 hover:to-amber-700 text-white font-black text-sm shadow-orange-glow hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center space-x-2"
              >
                {isSubmitting ? (
                  <span>Creating Order...</span>
                ) : (
                  <>
                    <span>Place Order & WhatsApp Receipt</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <button
                onClick={clearCart}
                className="w-full text-center text-xs font-bold text-slate-500 hover:text-slate-300"
              >
                Empty Cart
              </button>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
