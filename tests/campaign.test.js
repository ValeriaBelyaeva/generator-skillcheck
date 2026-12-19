const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../release/campaign.js'), 'utf8');
function load(value) {
  const localStorage = {getItem: () => value};
  const json = vm.runInNewContext(source + '\nJSON.stringify(readLog())', {localStorage});
  return JSON.parse(json);
}

test('Меню получает пустой журнал при отсутствии или повреждении сохранения', () => {
  for (const value of [null, '{', 'null', '{}', '[]']) {
    assert.deepEqual(load(value), {best: {}, samples: 0, gear: 0, dives: 0});
  }
});

test('Исправный журнал загружается целиком', () => {
  const log = {best: {0: 12, 11: 48}, samples: 3, gear: 3, dives: 5};
  assert.deepEqual(load(JSON.stringify(log)), log);
});

test('Повреждённые рекорды и закрытый модуль сбрасываются отдельно', () => {
  const log = {best: {0: 12, 1: -3, 2: '5', 99: 10}, samples: 1, gear: 2, dives: -1};
  assert.deepEqual(load(JSON.stringify(log)), {best: {0: 12}, samples: 1, gear: 0, dives: 0});
});
