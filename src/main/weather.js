const { EventEmitter } = require('events');

const HOUR = 60 * 60 * 1000;
const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';

/**
 * Weather for one city, from Open-Meteo (free, no account or key).
 *
 * Given: the store, the temperature unit ('fahrenheit' or 'celsius') and fetch.
 * Approach: turn the city name into coordinates once, then download the
 * hourly forecast for today and tomorrow every hour. Emits 'change'.
 */
class Weather extends EventEmitter {
  constructor(store, unit, fetchImpl = globalThis.fetch) {
    super();
    this.store = store;
    this.unit = unit;
    this.fetch = fetchImpl;
    this.hours = [];
    this.error = null;
  }

  start() {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), HOUR);
  }

  stop() {
    clearInterval(this.timer);
  }

  snapshot() {
    const place = this.store.get('weatherPlace') || null;
    const t = Date.now();
    const now = hourAt(this.hours, t);
    const midnight = new Date(t);
    midnight.setHours(24, 0, 0, 0);
    const today = summarize(this.hours.filter((h) => h.time >= t - HOUR && h.time < midnight.getTime()));
    const tomorrow = summarize(this.hours.filter((h) => h.time >= midnight.getTime() && h.time < midnight.getTime() + 24 * HOUR));
    return { place, now, today, tomorrow, unit: this.unit, error: this.error };
  }

  /** Given: a city as the user typed it. Approach: take Open-Meteo's best match. */
  async setCity(name) {
    const query = String(name || '').trim();
    if (!query) {
      this.store.set('weatherPlace', null);
      this.hours = [];
      this.error = null;
      this.emit('change');
      return;
    }
    try {
      const res = await this.fetch(`${GEOCODE}?count=1&language=en&format=json&name=${encodeURIComponent(query)}`);
      const data = await res.json();
      const hit = data.results?.[0];
      if (!hit) throw new Error(`Couldn't find "${query}"`);
      this.store.set('weatherPlace', { name: hit.name, region: hit.admin1 || hit.country || '', lat: hit.latitude, lon: hit.longitude });
      this.error = null;
      await this.refresh();
    } catch (err) {
      this.error = err.message;
      this.emit('change');
    }
  }

  async refresh() {
    const place = this.store.get('weatherPlace');
    if (!place) return;
    try {
      const url = `${FORECAST}?latitude=${place.lat}&longitude=${place.lon}`
        + `&hourly=temperature_2m,precipitation_probability,weather_code&temperature_unit=${this.unit}&timezone=auto&forecast_days=2`;
      const res = await this.fetch(url);
      if (!res.ok) throw new Error(`Weather service said ${res.status}`);
      this.hours = parseHours(await res.json());
      this.error = null;
    } catch (err) {
      // Keep the last forecast; it's still a good guess for a while.
      this.error = this.hours.length ? null : 'Weather is offline right now';
    }
    this.emit('change');
  }

  /** The advice line for a moment, or null without a forecast. */
  adviceAt(time) {
    const hour = hourAt(this.hours, time);
    return hour ? advice(hour, this.unit) : null;
  }
}

/**
 * Given: Open-Meteo's hourly response (times are local wall-clock strings,
 * because of timezone=auto).
 * Approach: zip the arrays into [{ time, temp, rain, code }].
 */
function parseHours(data) {
  const h = data.hourly || {};
  return (h.time || []).map((t, i) => ({
    time: new Date(t).getTime(),
    temp: Math.round(h.temperature_2m?.[i]),
    rain: h.precipitation_probability?.[i] ?? 0,
    code: h.weather_code?.[i] ?? 0,
  })).filter((x) => Number.isFinite(x.time) && Number.isFinite(x.temp));
}

/** The forecast hour closest to a moment, if it's within two hours. */
function hourAt(hours, time) {
  let best = null;
  for (const h of hours) if (!best || Math.abs(h.time - time) < Math.abs(best.time - time)) best = h;
  return best && Math.abs(best.time - time) <= 2 * HOUR ? best : null;
}

/**
 * Given: forecast hours for a stretch of time.
 * Approach: high, low, the best chance of rain, and whether any hour has
 * snow or rain; the sky is the most common one. Null when there are no hours.
 */
function summarize(hours) {
  if (!hours.length) return null;
  const temps = hours.map((h) => h.temp);
  const skies = hours.map((h) => sky(h.code));
  const common = skies.sort((a, b) => skies.filter((x) => x === b).length - skies.filter((x) => x === a).length)[0];
  return {
    high: Math.max(...temps),
    low: Math.min(...temps),
    rain: Math.max(...hours.map((h) => h.rain)),
    snow: hours.some((h) => sky(h.code) === 'snowy'),
    wet: hours.some((h) => ['drizzly', 'rainy', 'showery', 'stormy'].includes(sky(h.code))),
    sky: common,
  };
}

/** A small picture for the menu bar line. */
function skyIcon(code) {
  const word = sky(code);
  return { clear: '☀️', 'partly cloudy': '⛅', cloudy: '☁️', foggy: '🌫️', drizzly: '🌦️', rainy: '🌧️', showery: '🌦️', snowy: '❄️', stormy: '⛈️' }[word] || '☁️';
}

/** WMO weather codes, as Open-Meteo reports them, in a word. */
function sky(code) {
  if (code === 0) return 'clear';
  if (code <= 2) return 'partly cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'foggy';
  if (code >= 51 && code <= 57) return 'drizzly';
  if (code >= 61 && code <= 67) return 'rainy';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowy';
  if (code >= 80 && code <= 82) return 'showery';
  if (code >= 95) return 'stormy';
  return 'cloudy';
}

/**
 * Given: one forecast hour and the unit.
 * Approach: say the temperature and the sky, then what to bring: a jacket
 * when it's cold, layers when it's freezing, boots for snow, an umbrella for
 * rain (or a good chance of it), water when it's hot.
 * Returns { text, tips } where tips says whether there's anything to bring.
 */
function advice({ temp, rain, code }, unit = 'fahrenheit') {
  const f = unit === 'fahrenheit' ? temp : temp * 9 / 5 + 32;
  const what = sky(code);
  const wet = ['drizzly', 'rainy', 'showery', 'stormy'].includes(what) || (rain >= 50 && what !== 'snowy');
  const bring = [];
  if (f <= 25) bring.push('your warmest layers');
  else if (f <= 45) bring.push('a warm jacket');
  if (what === 'snowy') bring.push('boots');
  if (wet) bring.push('an umbrella');
  if (f >= 85) bring.push('some water');
  const list = bring.length > 1 ? `${bring.slice(0, -1).join(', ')} and ${bring[bring.length - 1]}` : bring[0];
  const chance = wet && !['drizzly', 'rainy', 'showery', 'stormy'].includes(what) ? `, ${rain}% chance of rain` : '';
  const text = `It's ${temp}° and ${what}${chance}.${list ? ` Grab ${list}!` : ''}`;
  return { text, tips: bring.length > 0 };
}

module.exports = { Weather, advice, parseHours, hourAt, sky, summarize, skyIcon };
