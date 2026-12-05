const test = require('node:test');
const assert = require('node:assert');
const { isWatching, parseAssertions } = require('../src/main/video');

const PMSET = `Assertion status system-wide:
   PreventUserIdleDisplaySleep    1
Listed by owning process:
   pid 349(Google Chrome): [0x00027a2a000199c5] 00:01:12 PreventUserIdleDisplaySleep named: "Video Wake Lock"
	Created for PID: 10423.
   pid 112(coreaudiod): [0x0000aa0d000188b2] 00:00:05 PreventUserIdleSystemSleep named: "com.apple.audio.context.preventuseridlesleep"
   pid 901(caffeinate): [0x0000aa0d000188b3] 01:00:00 PreventUserIdleDisplaySleep named: "caffeinate command-line tool"
`;

test('reads pmset assertions', () => {
  const list = parseAssertions(PMSET);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], { pid: 349, proc: 'Google Chrome', type: 'PreventUserIdleDisplaySleep', label: 'Video Wake Lock' });
});

test('video players and video sites count right away', () => {
  assert.equal(isWatching({ app: 'QuickTime Player', title: 'lecture.mov' }), true);
  assert.equal(isWatching({ app: 'Google Chrome', title: 'Lofi Girl - YouTube' }), true);
  assert.equal(isWatching({ app: 'Safari', title: 'Stranger Things | Netflix' }), true);
});

test('a video site counts by its address, even paused', () => {
  assert.equal(isWatching({ app: 'Google Chrome', title: '', url: 'https://www.netflix.com/watch/81234567' }), true);
  assert.equal(isWatching({ app: 'Safari', title: '', url: 'https://canvas.northeastern.edu/courses/1' }), false);
});

test('a playing video in the front browser counts, wherever it is', () => {
  const list = parseAssertions(PMSET);
  assert.equal(isWatching({ app: 'Google Chrome', title: 'Lecture 12 - Panopto' }, list), true);
});

test('full-screen work and keep-awake tools do not', () => {
  const list = parseAssertions(PMSET);
  assert.equal(isWatching({ app: 'Claude', title: 'Claude' }, list), false);
  assert.equal(isWatching({ app: 'Google Chrome', title: 'Lab 7 - Canvas' }, []), false);
  assert.equal(isWatching({ app: 'Notion', title: 'Notes' }, parseAssertions('   pid 901(caffeinate): [0x1] 01:00:00 PreventUserIdleDisplaySleep named: "caffeinate command-line tool"')), false);
});
