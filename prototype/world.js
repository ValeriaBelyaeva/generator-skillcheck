const names = ['Судно', 'Северный вход', 'Мачта', 'Антенна', 'Восточная кромка', 'Спуск', 'Арка', 'Лаборатория', 'Причал станции', 'Восточный проход', 'Нижний спуск', 'Котлован', 'Перемычка', 'Насосная', 'Шлюз', 'Западный склон', 'Хранилище', 'Тоннель', 'Центральный отсек', 'Восточный склон', 'Южная кромка', 'Архив', 'Южный тоннель', 'Отвал', 'Южный выход'];
const nodes = names.map((name, id) => ({ id, name, x: 2 + (id % 5) * 4, y: 2 + Math.floor(id / 5) * 3, z: 0.6 + Math.sin(id * 1.7) * 0.4 }));
const blocked = new Set(['1-2', '3-8', '8-9', '11-16', '13-14', '16-17', '18-23']);
const edges = [];
for (const n of nodes) {
  for (const to of [n.id % 5 < 4 ? n.id + 1 : -1, n.id < 20 ? n.id + 5 : -1]) {
    if (to < 0) continue;
    const key = `${n.id}-${to}`;
    edges.push({ a: n.id, b: to, key, blocked: blocked.has(key), current: ['2-7', '7-8', '12-13', '17-18', '21-22'].includes(key) });
  }
}
const items = [
  { id: 'r1', name: 'Регистратор 01', node: 7, depth: 4, required: true, hint: [9, 6, 4] },
  { id: 'r2', name: 'Регистратор 02', node: 18, depth: 5, required: true, hint: [13, 12, 4], zone: [12, 17, 13, 18, 19] },
  { id: 'r3', name: 'Регистратор 03', node: 21, depth: 3, required: true, hint: [8, 12, 5], zone: [15, 22, 16, 20, 21] },
  { id: 's1', name: 'Образец кристалла', node: 6, required: false },
  { id: 's2', name: 'Глубинный образец', node: 19, required: false }
];
const capacity = 190;

export { nodes, edges, items, capacity };
