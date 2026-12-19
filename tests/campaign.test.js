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

const port = fs.readFileSync(require.resolve('../release/port.js'), 'utf8');
function campaign(best) {
  const localStorage = {getItem: () => JSON.stringify({best}), setItem() {}};
  return vm.runInNewContext(source + '\n' + port + '\n({nextMission, finish, count: missions.length})', {localStorage});
}

test('Следующая экспедиция пропускает пройденные карты и возвращается к пропущенным', () => {
  const {nextMission, count} = campaign({1: 8, 2: 12});
  assert.equal(nextMission(1), 3);
  assert.equal(nextMission(count - 1), 0);
  assert.equal(nextMission(count), count);
});

test('После последней победы игра предлагает открытое море', () => {
  const {nextMission, finish, count} = campaign({});
  for(let number=0;number<count;number++) finish({number}, 10, 0);
  assert.equal(nextMission(2), count);
});

test('Сообщение о рекорде появляется только при улучшении и сохраняет награды', () => {
  const {finish} = campaign({});
  const sector = {number: 3};
  assert.equal(finish(sector, 20, 0), '');
  assert.match(finish(sector, 15, 1), /20 → 15.*Батарея/);
  assert.equal(finish(sector, 15, 0), '');
  assert.equal(finish(sector, 18, 0), '');
  assert.match(finish(sector, 14, 0), /15 → 14/);
});
