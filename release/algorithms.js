'use strict';

class HookeJeeves {
  constructor(point, step = 2) {
    this.base = [...point];
    this.point = [...point];
    this.stepSize = step;
    this.value = null;
    this.best = [...point];
    this.bestValue = -Infinity;
    this.axis = 0;
    this.sign = 1;
    this.reverse = false;
    this.phase = 'base';
    this.done = false;
  }
  next(sign = this.sign) {
    if (this.done) return null;
    if (this.phase === 'base' || this.phase === 'pattern') return [...this.point];
    const p = [...this.point];
    p[this.axis] += sign * this.stepSize;
    return p;
  }
  label() {
    if (this.done) return 'Поиск завершён';
    if (this.phase === 'base') return 'Измерение в базовой точке';
    if (this.phase === 'pattern') return 'Движение по образцу';
    return `Проба по ${['X', 'Y', 'глубине'][this.axis]}${this.sign > 0 ? ' +' : ' −'}`;
  }
  observe(value, sign = this.sign) {
    const sampled = this.next(sign);
    if (value > this.bestValue) {
      this.bestValue = value;
      this.best = [...sampled];
    }
    let accepted = false;
    if (this.phase === 'base') {
      this.value = value;
      this.baseValue = value;
      this.phase = 'explore';
      return { accepted: true, reason: 'Базовый сигнал измерен. Сравним соседние точки.' };
    }
    if (this.phase === 'pattern') {
      this.inPattern = true;
      this.value = value;
      this.phase = 'explore';
      this.axis = 0;
      this.sign = 1;
      return { accepted: false, reason: 'Проверяем окрестность точки движения по образцу.' };
    }
    if (value > this.value + 0.00001) {
      this.point = sampled;
      this.value = value;
      accepted = true;
    } else if (!this.reverse) {
      this.reverse = true;
      this.sign = -sign;
      return { accepted, reason: 'Сигнал не вырос. Проверим противоположную сторону.' };
    }
    this.reverse = false;
    this.axis += 1;
    this.sign = 1;
    if (this.axis < 3) return { accepted, reason: accepted ? 'Сигнал вырос. Сместили точку и проверяем следующую ось.' : 'Улучшения нет. Переходим к следующей оси.' };
    this.axis = 0;
    if (this.value > this.baseValue + 0.00001) {
      this.inPattern = false;
      const previous = [...this.base];
      this.base = [...this.point];
      this.baseValue = this.value;
      this.point = this.base.map((v, i) => v + v - previous[i]);
      this.phase = 'pattern';
      return { accepted, reason: 'Проход дал улучшение. Повторим найденное смещение.' };
    }
    this.point = [...this.base];
    this.value = this.baseValue;
    if (this.phase === 'explore' && this.inPattern) {
      this.inPattern = false;
      return { accepted, reason: 'Движение по образцу не помогло. Вернулись к успешной базе.' };
    }
    this.stepSize /= 2;
    if (this.stepSize < 0.5) this.done = true;
    this.phase = 'explore';
    return { accepted, reason: this.done ? 'Местоположение уточнено.' : `Улучшений нет. Уменьшили шаг до ${this.stepSize}.` };
  }
}

class Dijkstra {
  constructor(nodes, edges, source, target) {
    this.nodes = nodes;
    this.edges = edges;
    this.source = source;
    this.target = target;
    this.distance = new Map(nodes.map(n => [n, Infinity]));
    this.distance.set(source, 0);
    this.previous = new Map();
    this.settled = new Set();
    this.done = false;
    this.found = false;
    this.current = null;
  }
  frontier() {
    return [...this.distance].filter(([id, d]) => !this.settled.has(id) && Number.isFinite(d)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  }
  neighbours(id) {
    return this.edges.filter(e => e.from === id && !this.settled.has(e.to));
  }
  isNearest(id) {
    const first = this.frontier()[0];
    return !!first && !this.settled.has(id) && Math.abs(this.distance.get(id) - first[1]) < 1e-8;
  }
  step(id = this.frontier()[0]?.[0]) {
    if (id === undefined) {
      this.done = true;
      return { reason: 'Известные проходы закончились. Нужна разведка.' };
    }
    const cost = this.distance.get(id);
    this.current = id;
    this.settled.add(id);
    const changes = [];
    for (const edge of this.neighbours(id)) {
      const distance = cost + edge.cost;
      if (distance < this.distance.get(edge.to)) {
        this.distance.set(edge.to, distance);
        this.previous.set(edge.to, id);
        changes.push({ to: edge.to, distance, cost: edge.cost });
      }
    }
    if (id === this.target) { this.done = true; this.found = true; }
    return { id, cost, changes };
  }
  path() {
    if (!this.found) return [];
    const path = [this.target];
    while (path[0] !== this.source) path.unshift(this.previous.get(path[0]));
    return path;
  }
}
