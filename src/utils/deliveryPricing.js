/**
 * Centralized Campus Delivery Pricing Calculator for B'feastas
 *
 * Hostels:
 * - Thomas Abraham Hall & Clock Hall:
 *     1 plate  = ₦400
 *     2 plates = ₦700
 *     3 plates = ₦1,000
 *     >3 plates = ₦1,000 + (plates - 3) * ₦250
 * - Maria/Mariam Abraham Hall & Psalm One Hall:
 *     1 plate  = ₦300
 *     2 plates = ₦500
 *     3 plates = ₦750
 *     >3 plates = ₦750 + (plates - 3) * ₦250
 *
 * Faculty Buildings:
 * - MASS Faculty & ENGINEERING Faculty: ₦700 (₦600 for 2+ plates)
 * - Other Faculties & Campus Houses: ₦500 (₦400 for 2+ plates)
 */

export const FACULTY_LOCATIONS = [
  'MASS Faculty',
  'ENGINEERING Faculty',
  'CHOKMAH house',
  'COMPASS Faculty',
  'LAW faculty',
  'RAPHA(CURA house) Faculty'
];

export const HOSTEL_LOCATIONS = [
  'Clock Hall',
  'Thomas Abraham Hall',
  'Psalm One Hall',
  'Maria Abraham Hall'
];

export function isHostelLocation(address = '') {
  const loc = String(address || '').toLowerCase();
  return (
    loc.includes('thomas abraham') ||
    loc.includes('clock hall') ||
    loc.includes('maria abraham') ||
    loc.includes('mariam abraham') ||
    loc.includes('psalm one')
  );
}

export function isTierAHostel(address = '') {
  const loc = String(address || '').toLowerCase();
  return loc.includes('thomas abraham') || loc.includes('clock hall');
}

export function isTierBHostel(address = '') {
  const loc = String(address || '').toLowerCase();
  return loc.includes('maria abraham') || loc.includes('mariam abraham') || loc.includes('psalm one');
}

export function calculateDeliveryFee(address = '', plateCount = 1) {
  const loc = String(address || '').toLowerCase();
  const plates = Math.max(1, Math.floor(Number(plateCount) || 1));

  // Thomas Abraham Hall & Clock Hall
  if (isTierAHostel(loc)) {
    if (plates === 1) return 400;
    if (plates === 2) return 700;
    if (plates === 3) return 1000;
    return 1000 + (plates - 3) * 250;
  }

  // Maria/Mariam Abraham Hall & Psalm One Hall
  if (isTierBHostel(loc)) {
    if (plates === 1) return 300;
    if (plates === 2) return 500;
    if (plates === 3) return 750;
    return 750 + (plates - 3) * 250;
  }

  // Faculty Buildings
  const isSpecialFaculty = loc.includes('mass') || loc.includes('engineering');
  const baseFee = isSpecialFaculty ? 700 : 500;
  const discount = plates >= 2 ? 100 : 0;
  return Math.max(0, baseFee - discount);
}
