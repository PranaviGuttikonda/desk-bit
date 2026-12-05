#!/usr/bin/env node
// Stand-in for the Swift helper in tests: same JSON-lines protocol, canned answers.
const readline = require('readline');

const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const unavailable = process.env.FAKE_AI_UNAVAILABLE;

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const req = JSON.parse(line);
  if (req.type === 'status') {
    out(unavailable ? { id: req.id, type: 'status', available: false, reason: unavailable } : { id: req.id, type: 'status', available: true });
    return;
  }
  if (req.type === 'listen') {
    out({ type: 'listening' });
    const words = ["What's", "What's due", "What's due this week?"];
    words.forEach((w, i) => setTimeout(() => { out({ type: 'level', value: 0.6 }); out({ type: 'heard', text: w, final: false }); }, 300 * (i + 1)));
    setTimeout(() => out({ type: 'heard', text: words[2], final: true }), 300 * (words.length + 2));
    return;
  }
  if (req.type !== 'ask') return;
  if (/remind/i.test(req.text)) {
    out({ id: req.id, type: 'action', action: 'addReminder', text: 'Submit Lab 7', at: Date.now() + 3600e3 });
    out({ id: req.id, type: 'done', text: 'Done! I will remind you in an hour.' });
    return;
  }
  const first = (req.context.split('\n').find((l) => l.startsWith('- ')) || 'nothing').slice(2);
  const answer = `Next up: ${first}.`;
  out({ id: req.id, type: 'chunk', text: answer.slice(0, 8) });
  out({ id: req.id, type: 'chunk', text: answer });
  out({ id: req.id, type: 'done', text: answer });
});
