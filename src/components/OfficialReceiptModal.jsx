import React, { useEffect } from 'react';
import { X, Printer, Copy, Check } from 'lucide-react';
import { lockScroll, unlockScroll, forceUnlockScroll } from '../utils/scrollLock';
import { calculateDeliveryFee } from '../utils/deliveryPricing';

export default function OfficialReceiptModal({ order, onClose, autoPrint = false }) {
  const [copied, setCopied] = React.useState(false);
  const lastAutoPrintedIdRef = React.useRef(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!order) return;
    lockScroll();
    return () => {
      unlockScroll();
    };
  }, [order]);

  useEffect(() => {
    if (!order || !autoPrint) return;
    const orderKey = order.id || order.pickupCode || 'print';
    if (lastAutoPrintedIdRef.current === orderKey) return;
    lastAutoPrintedIdRef.current = orderKey;

    const handleAfterPrint = () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      unlockScroll();
      if (typeof onCloseRef.current === 'function') onCloseRef.current();
    };

    window.addEventListener('afterprint', handleAfterPrint);

    const timer = setTimeout(() => {
      window.print();
    }, 150);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [order?.id, order?.pickupCode, autoPrint]);

  if (!order) return null;

  const handleClose = () => {
    unlockScroll();
    if (typeof onClose === 'function') onClose();
  };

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

  const pickupCode = getPickupCode(order);
  const formattedDate = new Date(order.createdAt || Date.now()).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
  const formattedTime = new Date(order.createdAt || Date.now()).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  const isPaymentVerified = Boolean(
    order.paymentConfirmed || 
    order.status === 'Confirmed' || 
    order.status === 'Completed' || 
    order.status === 'Paid'
  );

  const deliveryFeeNum = Number(
    order.deliveryFee !== undefined 
      ? order.deliveryFee 
      : calculateDeliveryFee(order.hostelAddress, order.plateCount || 1)
  );

  const displayOrderId = order.id?.startsWith('WALK-') ? order.id : `GEN-${String(order.id).replace(/\D/g, '').slice(-4) || '1005'}`;

  const handlePrint = () => {
    window.print();
    setTimeout(() => {
      forceUnlockScroll();
    }, 400);
  };

  const handleCopy = () => {
    const text = `🧾 Benefeastas Nig Enterprise\nOrder: ${displayOrderId} • Code #${pickupCode}\nDate: ${formattedDate}, ${formattedTime}\nTotal: ₦${Number(order.totalPrice || 0).toLocaleString()}.00\nPayment: ${order.paymentMethod || 'cash'}\nThank you for your purchase!`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 z-[60] overflow-y-auto flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200 print-active-receipt"
    >
      
      {/* Outer Modal Container */}
      <div className="relative w-full max-w-sm bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-300 p-6 print-receipt-card print:p-2 print:border-none print:shadow-none print:w-full print:max-w-none font-mono text-xs selection:bg-slate-300">
        
        {/* Close Button (Hidden on Print) */}
        <button
          onClick={handleClose}
          className="absolute top-3 right-3 p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition-colors print:hidden"
          title="Close Receipt"
        >
          <X className="w-4 h-4" />
        </button>

        {/* 1. Header (Centered, Reference Style) */}
        <div className="text-center space-y-0.5 pt-1">
          <h2 className="text-base font-black uppercase tracking-tight text-slate-950 print:text-lg">
            Benefeastas Nig Enterprise
          </h2>
          <p className="text-xs text-slate-700 font-medium">Akwa Ibom State</p>
          <p className="text-xs text-slate-700 font-medium">07032739252</p>
          <div className="pt-0.5">
            <span className="inline-block px-2 py-0.5 text-xs font-black uppercase tracking-wider text-slate-950 border border-slate-950 rounded print:text-sm">
              {order.isHostelDelivery
                ? 'DELIVERY ORDER RECEIPT'
                : order.isPhoneReservation
                ? 'PHONE RESERVATION RECEIPT'
                : order.isWalkInSale
                ? 'WALK-IN ORDER RECEIPT'
                : 'STUDENT ORDER RECEIPT'}
            </span>
          </div>
        </div>

        {/* Dashed Separator */}
        <div className="border-b-2 border-dashed border-slate-400 my-2.5"></div>

        {/* 2. Order Metadata & Customer Info */}
        <div className="space-y-1.5 text-xs text-slate-900 font-medium">
          <div className="flex justify-between items-center font-black text-slate-950 text-sm print:text-base">
            <span>{displayOrderId}</span>
            <span className="bg-slate-100 print:bg-transparent px-2 py-0.5 rounded border border-slate-300 print:border-slate-800">
              Code: #{pickupCode}
            </span>
          </div>
          <p className="text-slate-700">{formattedDate}, {formattedTime}</p>
          
          {/* Customer Name */}
          <div className="pt-0.5">
            <p className="text-slate-950 font-black text-sm print:text-base">
              Customer: <span className="underline">{order.studentName || order.customerName || (order.isWalkInSale ? 'Walk-in Customer' : 'Student')}</span>
            </p>
          </div>

          {/* Customer Phone if provided */}
          {(order.studentPhone || order.phone) && (
            <p className="text-slate-900 font-black text-xs print:text-sm">
              📞 Phone: <span>{order.studentPhone || order.phone}</span>
            </p>
          )}

          {/* Destination */}
          {order.isHostelDelivery ? (
            <div className="p-1.5 bg-slate-100 print:bg-transparent rounded border border-slate-300 print:border-slate-950">
              <p className="text-slate-950 font-black text-xs sm:text-sm print:text-sm">
                🚚 DELIVER TO: <span className="uppercase underline">{order.hostelAddress}</span>
              </p>
            </div>
          ) : order.isPhoneReservation ? (
            <div className="p-1.5 bg-amber-50 print:bg-transparent rounded border border-amber-300 print:border-slate-950">
              <p className="text-slate-950 font-black text-xs sm:text-sm print:text-sm">
                📍 CALL-AHEAD MEAL RESERVATION (PHYSICAL PICKUP)
              </p>
              {order.scheduledTime && (
                <p className="text-slate-800 font-bold text-[11px] print:text-xs">
                  ⏰ Expected Pickup: {order.scheduledTime}
                </p>
              )}
            </div>
          ) : (
            <p className="text-slate-700 font-bold">
              📍 Service: Cafeteria Counter Handover
            </p>
          )}
        </div>

        {/* Dashed Separator */}
        <div className="border-b-2 border-dashed border-slate-400 my-2.5"></div>

        {/* 3. Items List - High Visibility & Large Font for Kitchen Preparation */}
        <div className="space-y-2.5 print:space-y-3 print-kitchen-items">
          <div className="text-[11px] font-black uppercase tracking-wider text-slate-600 print:text-xs">
            Kitchen Preparation Ticket:
          </div>

          {order.items && order.items.map((item, idx) => {
            const cleanName = (item.dishName || 'Meal').replace(/^\[(Counter Walk-in|Plate #\d+)\]\s*/i, '');
            const itemTotal = Number(item.price || 0) * Number(item.scoops || 1);
            return (
              <div key={idx} className="pb-1.5 border-b border-dotted border-slate-300 last:border-none print:pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5 flex-1 min-w-0">
                    <span className="font-black text-sm print:text-lg text-slate-950 bg-slate-100 print:bg-transparent px-1.5 py-0.2 rounded shrink-0">
                      {item.scoops}x
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="font-black text-xs sm:text-sm print:text-base text-slate-950 uppercase leading-snug break-words block">
                        {cleanName}
                      </span>
                      <span className="text-[11px] print:text-xs text-slate-600 font-bold block">
                        {item.unitType || 'portion'}{item.scoops > 1 ? 's' : ''} @ ₦{Number(item.price || 0).toLocaleString()} each
                      </span>
                    </div>
                  </div>
                  <span className="font-black text-xs sm:text-sm print:text-sm text-slate-950 shrink-0">
                    ₦{itemTotal.toLocaleString()}.00
                  </span>
                </div>
              </div>
            );
          })}

          {/* Special Meal / Kitchen Instructions (Only printed when provided) */}
          {order.mealInstructions && String(order.mealInstructions).trim() && (
            <div className="mt-2 p-2 bg-amber-50 print:bg-transparent rounded border-2 border-slate-900 print:border-black">
              <p className="text-[11px] print:text-xs font-black uppercase tracking-wider text-slate-950">
                ⚠️ MEAL INSTRUCTION (FOR KITCHEN):
              </p>
              <p className="text-xs sm:text-sm print:text-base font-black text-slate-950 uppercase leading-snug mt-0.5 break-words">
                {String(order.mealInstructions).trim()}
              </p>
            </div>
          )}

          {/* Takeout Packaging breakdown */}
          {order.includeTakeoutPack && (
            <div className="flex justify-between font-bold text-slate-900 pt-1 text-xs print:text-sm border-t border-dotted border-slate-300">
              <span>
                🍱 Takeout Plates {Array.isArray(order.platesBreakdown) && order.platesBreakdown.length > 0
                  ? `(${order.platesBreakdown.map(p => `${p.count}x ₦${p.price}`).join(' + ')})`
                  : order.plateSizeName && order.plateSizeName.includes('x ')
                  ? `(${order.plateSizeName})`
                  : order.plateCount
                  ? `(${order.plateCount}x ${order.plateSizeName || 'Plate'})`
                  : (order.plateSizeName ? `(${order.plateSizeName})` : '')}
              </span>
              <span className="font-black">₦{(Number(order.takeoutFee) || 300).toLocaleString()}.00</span>
            </div>
          )}

          {/* Delivery fee breakdown */}
          {order.isHostelDelivery && (
            <div className="flex justify-between font-bold text-slate-900 pt-0.5 text-xs print:text-sm">
              <span>🚚 Delivery Service Fee</span>
              <span className="font-black">₦{deliveryFeeNum.toLocaleString()}.00</span>
            </div>
          )}
        </div>

        {/* Dashed Separator */}
        <div className="border-b-2 border-dashed border-slate-400 my-2.5"></div>

        {/* 4. Financial Totals */}
        <div className="space-y-1 text-xs text-slate-900 font-medium print:text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-bold">₦{Number(order.totalPrice || 0).toLocaleString()}.00</span>
          </div>
          <div className="flex justify-between text-base font-black text-slate-950 pt-1 border-t border-slate-300 print:text-lg">
            <span>TOTAL PAID</span>
            <span className="font-black">₦{Number(order.totalPrice || 0).toLocaleString()}.00</span>
          </div>
          <div className="flex justify-between text-slate-700 pt-0.5 font-bold">
            <span>Payment Method</span>
            <span className="uppercase font-black">{order.paymentMethod || 'cash'}</span>
          </div>
          <div className="flex justify-between text-xs text-slate-600 pt-0.5 font-bold">
            <span>Verification</span>
            <span className="uppercase font-black text-emerald-800">{isPaymentVerified ? '✓ Verified' : 'Pending'}</span>
          </div>
        </div>

        {/* Dashed Separator */}
        <div className="border-b border-dashed border-slate-400 my-2.5"></div>

        {/* 5. Barcode (Reference Style) */}
        <div className="text-center py-1 space-y-1">
          <div className="flex items-center justify-center gap-0.5 h-8 px-2 overflow-hidden">
            {[2,1,3,1,2,4,1,2,1,3,2,1,4,1,2,3,1,2,1,4,2,1,3,1,2,4,1,2,3,1,2,1,3,2,1,4,1,2,3,1,2].map((w, i) => (
              <div 
                key={i} 
                className={`h-full bg-slate-900 ${
                  w === 1 ? 'w-[1px]' : w === 2 ? 'w-[2px]' : w === 3 ? 'w-[3px]' : 'w-[4px]'
                }`} 
              />
            ))}
          </div>
          <p className="text-xs font-mono font-bold tracking-widest text-slate-900">
            {displayOrderId}
          </p>
        </div>

        {/* 6. Footer Note */}
        <div className="text-center text-xs text-slate-700 pt-1 space-y-0.5 font-medium">
          <p>Thank you for your purchase</p>
          <p className="text-xs text-slate-500 font-mono">Katalyst Offline • B'feastas</p>
        </div>

        {/* 7. Action Controls (Print, Copy, Close - Hidden in Print) */}
        <div className="mt-5 pt-3 border-t border-slate-200 flex items-center gap-2 print:hidden">
          <button
            onClick={handlePrint}
            className="flex-1 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Receipt</span>
          </button>

          <button
            onClick={handleCopy}
            className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1 transition-colors"
            title="Copy Receipt Summary"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-600" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            onClick={handleClose}
            className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs transition-colors"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
}