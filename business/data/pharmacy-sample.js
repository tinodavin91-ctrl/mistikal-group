(function () {
  const now = new Date();
  const todayAt = (hours, minutes) => {
    const date = new Date(now);
    date.setHours(hours, minutes, 0, 0);
    return date.toISOString();
  };
  const daysAgoAt = (days, hours, minutes) => {
    const date = new Date(now);
    date.setDate(date.getDate() - days);
    date.setHours(hours, minutes, 0, 0);
    return date.toISOString();
  };

  window.MistikalPharmacySample = {
    orders: [
      {
        id: 'R#20261211-001', type: 'retail', status: 'pending', patient_name: 'Adwoa Boateng',
        phone: '+233 20 000 1001', total: 90.28, created_at: todayAt(9, 18), payment: 'Mobile money · pending',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-para', name: 'Paracetamol 500mg', quantity: 2, unit_price: 18.00 },
          { id: 'rx-vitc', name: 'Vitamin C 1000mg', quantity: 1, unit_price: 42.50 }
        ]
      },
      {
        id: 'P#20261211-002', type: 'prescription', status: 'pending', patient_name: 'Kwame Owusu',
        phone: '+233 24 000 1002', total: 142.60, created_at: todayAt(9, 42), payment: 'Pay at collection',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-amox', name: 'Amoxicillin 500mg', quantity: 2, unit_price: 38.00 },
          { id: 'rx-cet', name: 'Cetirizine 10mg', quantity: 1, unit_price: 48.00 }
        ]
      },
      {
        id: 'W#20261211-003', type: 'wholesale', status: 'processing', patient_name: 'Sample Care Clinic',
        phone: '+233 30 000 1003', total: 1564.00, created_at: todayAt(10, 5), payment: 'Invoice · pending',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: 'Sample bulk replenishment.', items: [
          { id: 'rx-glove', name: 'Examination gloves (box)', quantity: 20, unit_price: 34.00 },
          { id: 'rx-sani', name: 'Hand sanitiser 500ml', quantity: 20, unit_price: 34.00 }
        ]
      },
      {
        id: 'R#20261211-004', type: 'retail', status: 'ready', patient_name: 'Efua Asante',
        phone: '+233 50 000 1004', total: 82.80, created_at: todayAt(10, 30), payment: 'Mobile money · paid',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-cough', name: 'Cough mixture 100ml', quantity: 1, unit_price: 72.00 }
        ]
      },
      {
        id: 'W#20261211-005', type: 'wholesale', status: 'completed', patient_name: 'Sample Health Centre',
        phone: '+233 27 000 1005', total: 2415.00, created_at: todayAt(8, 15), payment: 'Bank transfer · paid',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-para', name: 'Paracetamol 500mg (pack)', quantity: 100, unit_price: 21.00 }
        ]
      },
      {
        id: 'R#20261210-006', type: 'retail', status: 'completed', patient_name: 'Nana Yeboah',
        phone: '+233 26 000 1006', total: 63.83, created_at: daysAgoAt(1, 15, 24), payment: 'Cash · paid',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-vitc', name: 'Vitamin C 1000mg', quantity: 1, unit_price: 42.50 },
          { id: 'rx-band', name: 'Adhesive bandages', quantity: 1, unit_price: 13.00 }
        ]
      },
      {
        id: 'P#20261209-007', type: 'prescription', status: 'cancelled', patient_name: 'Abena Kusi',
        phone: '+233 55 000 1007', total: 108.10, created_at: daysAgoAt(2, 12, 12), payment: 'Not paid',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: 'Cancelled in sample preview.', items: [
          { id: 'rx-ibu', name: 'Ibuprofen 200mg', quantity: 2, unit_price: 47.00 }
        ]
      },
      {
        id: 'W#20261208-008', type: 'wholesale', status: 'completed', patient_name: 'Sample Community Pharmacy',
        phone: '+233 32 000 1008', total: 977.50, created_at: daysAgoAt(3, 11, 5), payment: 'Bank transfer · paid',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-sani', name: 'Hand sanitiser 500ml', quantity: 25, unit_price: 34.00 }
        ]
      },
      {
        id: 'R#20261208-009', type: 'retail', status: 'dispatched', patient_name: 'Yaw Frimpong',
        phone: '+233 23 000 1009', total: 125.35, created_at: daysAgoAt(3, 8, 50), payment: 'Mobile money · paid',
        branch: 'MISTIKAL Pharmacy - Kumasi Branch', note: '', items: [
          { id: 'rx-amox', name: 'Amoxicillin 500mg', quantity: 1, unit_price: 58.00 },
          { id: 'rx-cet', name: 'Cetirizine 10mg', quantity: 1, unit_price: 51.00 }
        ]
      }
    ],
    inventory: [
      { id: 'INV-001', name: 'Paracetamol 500mg (pack)', sku: 'MED-PAR-500', retail_price: 22.00, wholesale_price: 18.00, moq: 24, stock: 180, low_stock_at: 40 },
      { id: 'INV-002', name: 'Amoxicillin 500mg (pack)', sku: 'MED-AMX-500', retail_price: 58.00, wholesale_price: 46.00, moq: 12, stock: 24, low_stock_at: 30 },
      { id: 'INV-003', name: 'Vitamin C 1000mg (bottle)', sku: 'SUP-VTC-1G', retail_price: 42.50, wholesale_price: 35.00, moq: 10, stock: 74, low_stock_at: 20 },
      { id: 'INV-004', name: 'Hand sanitiser 500ml', sku: 'SUP-HSN-500', retail_price: 39.00, wholesale_price: 34.00, moq: 20, stock: 16, low_stock_at: 25 },
      { id: 'INV-005', name: 'Examination gloves (box)', sku: 'SUP-GLV-100', retail_price: 42.00, wholesale_price: 34.00, moq: 10, stock: 63, low_stock_at: 20 },
      { id: 'INV-006', name: 'Adhesive bandages (pack)', sku: 'SUP-BND-020', retail_price: 13.00, wholesale_price: 9.50, moq: 12, stock: 110, low_stock_at: 30 }
    ]
  };
})();
