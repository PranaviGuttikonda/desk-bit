const test = require('node:test');
const assert = require('node:assert');
const { advice, parseHours, hourAt, Weather } = require('../src/main/weather');
const { parseBattery, nextBatteryEvent } = require('../src/main/battery');

test('weather advice says what to bring', () => {
  assert.deepEqual(advice({ temp: 33, rain: 80, code: 73 }), { text: "It's 33° and snowy. Grab a warm jacket and boots!", tips: true });
  assert.deepEqual(advice({ temp: 18, rain: 0, code: 0 }), { text: "It's 18° and clear. Grab your warmest layers!", tips: true });
  assert.deepEqual(advice({ temp: 55, rain: 70, code: 3 }), { text: "It's 55° and cloudy, 70% chance of rain. Grab an umbrella!", tips: true });
  assert.deepEqual(advice({ temp: 64, rain: 10, code: 1 }), { text: "It's 64° and partly cloudy.", tips: false });
  assert.deepEqual(advice({ temp: 4, rain: 90, code: 63 }, 'celsius'), { text: "It's 4° and rainy. Grab a warm jacket and an umbrella!", tips: true });
});

test('reads the hourly forecast and finds the nearest hour', () => {
  const hours = parseHours({ hourly: { time: ['2026-12-04T09:00', '2026-12-04T10:00'], temperature_2m: [30.4, 32.6], precipitation_probability: [10, 60], weather_code: [3, 71] } });
  assert.equal(hours.length, 2);
  assert.equal(hours[1].temp, 33);
  assert.equal(hourAt(hours, new Date(2026, 11, 4, 10, 20).getTime()).code, 71);
  assert.equal(hourAt(hours, new Date(2026, 11, 4, 15, 0).getTime()), null);
});

test('a city is looked up once, then the forecast is fetched', async () => {
  const data = {};
  const store = { get: (k) => data[k], set: (k, v) => { data[k] = v; } };
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    if (url.includes('geocoding')) return { ok: true, json: async () => ({ results: [{ name: 'Boston', admin1: 'Massachusetts', latitude: 42.36, longitude: -71.06 }] }) };
    return { ok: true, json: async () => ({ hourly: { time: ['2026-12-04T10:00'], temperature_2m: [33], precipitation_probability: [80], weather_code: [73] } }) };
  };
  const w = new Weather(store, 'fahrenheit', fetch);
  await w.setCity('boston');
  assert.deepEqual(data.weatherPlace, { name: 'Boston', region: 'Massachusetts', lat: 42.36, lon: -71.06 });
  assert.match(urls[1], /latitude=42\.36&longitude=-71\.06.*temperature_unit=fahrenheit/);
  assert.equal(w.adviceAt(new Date(2026, 11, 4, 10, 0).getTime()).tips, true);
});

test('reads pmset battery output', () => {
  assert.deepEqual(parseBattery("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=4653155)\t15%; discharging; 0:45 remaining present: true"), { percent: 15, plugged: false });
  assert.deepEqual(parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=4653155)\t80%; charging; 1:02 remaining present: true"), { percent: 80, plugged: true });
  assert.equal(parseBattery("Now drawing from 'AC Power'"), null);
});

test('speaks up once at 15%, once at 5%, and says thanks when plugged in', () => {
  let said = { low: false, critical: false };
  const step = (percent, plugged = false) => {
    const r = nextBatteryEvent(said, { percent, plugged });
    said = r.said;
    return r.event;
  };
  assert.equal(step(30), null);
  assert.equal(step(15), 'low');
  assert.equal(step(12), null);
  assert.equal(step(5), 'critical');
  assert.equal(step(4), null);
  assert.equal(step(4, true), 'thanks');
  assert.equal(step(40, true), null);
  assert.equal(step(14), 'low');
});

test('weather questions are answered from the forecast', () => {
  const { quickAnswer } = require('../src/main/assistant');
  const { summarize } = require('../src/main/weather');
  const hours = [
    { time: 1, temp: 31, rain: 20, code: 3 },
    { time: 2, temp: 35, rain: 80, code: 73 },
    { time: 3, temp: 33, rain: 60, code: 73 },
  ];
  const weather = { place: { name: 'Boston' }, unit: 'fahrenheit', now: { temp: 33, rain: 80, code: 73 }, today: summarize(hours), tomorrow: summarize([{ time: 4, temp: 40, rain: 10, code: 1 }]) };
  assert.equal(quickAnswer("What's the weather?", { weather }), "Right now in Boston it's 33° and snowy. Grab a warm jacket and boots! Today: high 35°, low 31°, up to 80% chance of snow.");
  assert.equal(quickAnswer('Will it snow today?', { weather }), 'Yes, snow is in the forecast today in Boston. Boots and a warm jacket!');
  assert.equal(quickAnswer('Do I need an umbrella tomorrow?', { weather }), 'No rain expected tomorrow (10% chance at most).');
  assert.equal(quickAnswer('Weather tomorrow?', { weather }), 'Tomorrow in Boston: mostly partly cloudy, high 40°, low 40°.');
  assert.match(quickAnswer("What's the weather?", { weather: { place: null } }), /Add your city in Settings/);
  assert.equal(quickAnswer('Remind me to take an umbrella at 8', { weather }), null);
});
