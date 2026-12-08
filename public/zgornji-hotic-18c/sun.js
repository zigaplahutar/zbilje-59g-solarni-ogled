// NOAA General Solar Position Calculations. All inputs are local civil time in Slovenia.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
const DEG = Math.PI / 180;

export function sloveniaUtcOffset(date) {
  const atNoon = new Date(`${date}T12:00:00Z`);
  const part = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Ljubljana', timeZoneName: 'shortOffset'
  }).formatToParts(atNoon).find(p => p.type === 'timeZoneName').value;
  const match = part.match(/GMT([+-])(\d+)(?::(\d+))?/);
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) + Number(match[3] || 0) / 60) : 0;
}

export function solarPosition(date, minutes, latitude, longitude, convergence = 0) {
  const day = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(day.getTime())) throw new Error('Neveljaven datum.');
  const year = day.getUTCFullYear();
  const dayOfYear = Math.floor((day - Date.UTC(year, 0, 1)) / 86400000) + 1;
  const days = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1 ? 366 : 365;
  const gamma = 2 * Math.PI / days * (dayOfYear - 1 + (minutes / 60 - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const dec = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const utcOffset = sloveniaUtcOffset(date);
  const hourAngle = ((minutes + eq + 4 * longitude - 60 * utcOffset) / 4 - 180) * DEG;
  const lat = latitude * DEG;
  const east = -Math.cos(dec) * Math.sin(hourAngle);
  const north = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(hourAngle);
  const up = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  const azimuth = (Math.atan2(east, north) / DEG + 360) % 360;
  const azimuthGrid = (azimuth - convergence) * DEG;
  const horizontal = Math.sqrt(Math.max(0, 1 - up * up));
  return {
    altitude: Math.asin(Math.max(-1, Math.min(1, up))) / DEG,
    azimuth,
    vector: [Math.sin(azimuthGrid) * horizontal, Math.cos(azimuthGrid) * horizontal, up],
    utcOffset,
    timeLabel: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.floor(minutes % 60)).padStart(2, '0')} ${utcOffset === 2 ? 'CEST' : 'CET'}`
  };
}
