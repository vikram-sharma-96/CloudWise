export const rates = {
  hoursPerDay: 24,
  daysPerMonth: 30,
  utilization: 0.7,
  minimum: 1,
  scaleUpDelay: 1,
  vms: [
    { name: 'Small', vcpu: 2, ram: 4, capacity: 100, hourly: 4 },
    { name: 'Medium', vcpu: 4, ram: 8, capacity: 200, hourly: 8 },
    { name: 'Large', vcpu: 8, ram: 16, capacity: 400, hourly: 16 }
  ],
  reservedDiscount: 0.4,
  paas: { capacity: 150, hourly: 6, scaleUpStep: 1 },
  saasPerUser: 150,
  server: { capacity: 400, upfront: 240000, amortizationMonths: 36, upkeep: 3000 },
  storage: 2,
  transfer: 5
};

export const templates = {
  'College ERP': [8,6,5,5,6,12,24,66,125,230,306,280,208,185,222,196,142,94,62,48,34,24,16,10],
  'Food delivery': [30,24,16,12,10,18,30,45,66,82,110,192,320,440,335,210,133,168,275,460,565,410,230,96]
};
