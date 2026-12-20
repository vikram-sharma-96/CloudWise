import { rates } from './rates.js';

export const rules = [
  'Choose IaaS if the workload needs OS-level control.',
  'Otherwise choose SaaS only when an existing SaaS product fits the workflow and SaaS costs no more than PaaS.',
  'Choose PaaS for other workloads without an OS-level control requirement.',
  'Choose private deployment if data must stay on campus and public processing is disabled.',
  'Choose hybrid deployment if data must stay on campus and a separate stateless tier can run in the public cloud.',
  'Otherwise choose community deployment if a shared institution-governed cloud is required, or public deployment if it is optional.'
];

export class InputError extends Error {}

export function validate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Send a workload object.');
  const { users, traffic, storageGb, dataOutGb, osControl, campusOnly, name = 'Untitled scenario',
    saasFit = false, publicTier = false, sharedGovernance = false } = input;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
    throw new InputError('Enter a scenario name of 1–80 characters.');
  }
  if (!Number.isInteger(users) || users < 1 || users > 1000000) throw new InputError('Users must be an integer from 1 to 1,000,000.');
  const bounded = value => Number.isFinite(value) && value >= 0 && value <= 1000000;
  if (!bounded(storageGb) || !bounded(dataOutGb)) throw new InputError('Storage and data out must be between 0 and 1,000,000 GB.');
  if (!Array.isArray(traffic) || traffic.length !== rates.hoursPerDay || !traffic.every(bounded)) {
    throw new InputError('Enter exactly 24 traffic values between 0 and 1,000,000 requests per second.');
  }
  if (![osControl, campusOnly, saasFit, publicTier, sharedGovernance].every(value => typeof value === 'boolean')) {
    throw new InputError('Workload options must be true or false.');
  }
  return { name: name.trim(), users, traffic, storageGb, dataOutGb, osControl, campusOnly, saasFit, publicTier, sharedGovernance };
}

const sum = values => values.reduce((total, value) => total + value, 0);
const money = amount => Math.round((amount + Number.EPSILON) * 100) / 100;
const monthlyHours = rates.hoursPerDay * rates.daysPerMonth;

function simulate(traffic, option) {
  const needed = traffic.map(rps => Math.max(rates.minimum, Math.ceil(rps / (option.capacity * rates.utilization))));
  const peak = Math.max(...needed);
  const actual = [];
  const targetMissHours = [];
  const breachHours = [];
  for (let hour = 0; hour < needed.length; hour++) {
    const previous = actual[hour - 1] ?? rates.minimum;
    const eligible = hour >= rates.scaleUpDelay ? needed[hour - rates.scaleUpDelay] : rates.minimum;
    const available = needed[hour] <= previous
      ? needed[hour]
      : Math.max(previous, Math.min(needed[hour], eligible, previous + (option.scaleUpStep ?? Infinity)));
    actual.push(available);
    if (available < needed[hour]) targetMissHours.push(hour);
    if (traffic[hour] > available * option.capacity) breachHours.push(hour);
  }
  const elasticCompute = sum(actual) * rates.daysPerMonth * option.hourly;
  const fixedCompute = peak * monthlyHours * option.hourly;
  return {
    needed, actual, peak, targetMissHours, breachHours, elasticCompute, fixedCompute,
    wastePercent: money(100 * (1 - sum(needed) / (peak * rates.hoursPerDay))),
    savings: money(fixedCompute - elasticCompute),
    demandMatchedSavings: money(fixedCompute - sum(needed) * rates.daysPerMonth * option.hourly)
  };
}

function mixedPlan(simulations) {
  return simulations.map(({ option, model }) => {
    const reservedHourly = option.hourly * (1 - rates.reservedDiscount);
    const candidates = [...new Set([0, ...model.needed])];
    return candidates.map(base => ({
      size: option.name,
      reservedInstances: base,
      peakOnDemandInstances: model.peak - base,
      compute: money(base * reservedHourly * monthlyHours +
        sum(model.needed.map(count => Math.max(0, count - base))) * option.hourly * rates.daysPerMonth)
    })).sort((a, b) => a.compute - b.compute)[0];
  }).sort((a, b) => a.compute - b.compute)[0];
}

export function estimate(input) {
  const workload = validate(input);
  const { users, traffic, storageGb, dataOutGb, osControl, campusOnly, saasFit, publicTier, sharedGovernance } = workload;
  const storage = money(storageGb * rates.storage);
  const transfer = money(dataOutGb * rates.transfer);
  const row = (id, name, detail, compute) => ({
    id, name, detail, compute: money(compute), storage, transfer, total: money(money(compute) + storage + transfer)
  });
  const vms = rates.vms.map(option => ({ option, model: simulate(traffic, option) }));
  const cheapest = price => vms.map(({ option, model }) => ({ option, model, compute: price(option, model) }))
    .sort((a, b) => a.compute - b.compute)[0];
  const onDemand = cheapest((_option, model) => model.elasticCompute);
  const reserved = cheapest((option, model) => model.peak * option.hourly * (1 - rates.reservedDiscount) * monthlyHours);
  const paas = simulate(traffic, rates.paas);
  const servers = Math.max(rates.minimum, Math.ceil(Math.max(...traffic) / (rates.server.capacity * rates.utilization)));
  const costs = [
    row('on-demand', 'On-demand IaaS', `${onDemand.option.name} VM · metered hourly`, onDemand.compute),
    row('reserved', 'Reserved IaaS', `${reserved.model.peak} × ${reserved.option.name} VM · full month`, reserved.compute),
    row('paas', 'PaaS', 'Managed application instances', paas.elasticCompute),
    row('saas', 'SaaS', `${users.toLocaleString('en-IN')} subscriptions`, users * rates.saasPerUser),
    row('on-prem', 'On-premise', `${servers} campus server${servers === 1 ? '' : 's'} · ${rates.server.amortizationMonths}-month amortization`, servers * (rates.server.upfront / rates.server.amortizationMonths + rates.server.upkeep))
  ];
  const [service, serviceReason] = osControl
    ? ['IaaS', 'Your workload needs OS-level control.']
    : saasFit && costs[3].total <= costs[2].total
      ? ['SaaS', 'A finished product fits your workflow and costs no more than PaaS.']
      : ['PaaS', 'A managed platform can run your workload without OS-level administration.'];
  const [deployment, deploymentReason] = campusOnly
    ? publicTier
      ? ['Hybrid', 'Keep data on campus and run the separate stateless tier in the public cloud.']
      : ['Private', 'Your data must stay on campus.']
    : sharedGovernance
      ? ['Community', 'Your workload requires infrastructure governed by participating institutions.']
      : ['Public', 'You have no campus residency or shared governance requirements.'];
  const upfront = servers * rates.server.upfront;
  const running = servers * rates.server.upkeep + storage + transfer;
  const cloud = service === 'SaaS' ? costs[3] : service === 'PaaS' ? costs[2] :
    costs[0].total <= costs[1].total ? costs[0] : costs[1];
  const monthlyGapCents = Math.round((cloud.total - running) * 100);
  const breakEven = monthlyGapCents > 0 ? Math.floor(upfront * 100 / monthlyGapCents) + 1 : null;
  const mixed = mixedPlan(vms);
  return {
    workload, recommendation: { service, deployment, serviceReason, deploymentReason },
    costs, simulations: { iaas: { ...onDemand.model, size: onDemand.option.name }, paas },
    mixed: { ...mixed, storage, transfer, total: money(mixed.compute + storage + transfer) },
    breakEven: { cloud: cloud.name, cloudMonthly: cloud.total, upfront, running, month: breakEven }
  };
}
