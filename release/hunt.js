import { Dijkstra } from './algorithms.js?route=3';

export const shelters = new Set([5, 8, 11, 13, 17, 22]);

export class Hunter {
  constructor(nodes, edges, sector) {
    this.asleep=sector.training;
    this.nodes = nodes.map(node => node.id).filter(id => id !== 0);
    this.links = edges.filter(e => !e.blocked && e.a !== 0).flatMap(({a,b}) => [
      {from:a, to:b, cost:1}, {from:b, to:a, cost:1}
    ]);
    this.patrol = [7, 6, 11, 21, 22, 18, 13, 8];
    this.index = sector.random(this.patrol.length);
    this.position = [18,21,13,22][sector.random(4)];
    this.lure = null;
    this.echo = null;
    this.stun = 0;
    this.strikes = 0;
    this.plan();
  }

  plan() {
    if (this.position === this.patrol[this.index]) this.index = (this.index+1) % this.patrol.length;
    const goal = this.lure?.id ?? this.echo?.id ?? this.patrol[this.index];
    const search = new Dijkstra(this.nodes, this.links, this.position, goal);
    while (!search.done) search.step();
    this.next = this.stun ? this.position : search.path()[1] ?? this.position;
  }

  risk(id, beacon = false) {
    if (this.asleep || !id || this.stun || shelters.has(id)) return 0;
    if (id === this.position) return 48;
    if (beacon && !this.lure && this.adjacent(id)) return 40;
    if (id === this.next) return 40;
    return this.links.some(edge => edge.from === this.position && edge.to === id) ? 8 : 0;
  }

  adjacent(id) {
    return this.position === id || this.links.some(edge=>edge.from===this.position && edge.to===id);
  }

  act(position, {noise, bait, evade, crossed = []}) {
    if(this.asleep)return false;
    const hidden = shelters.has(position) && noise === undefined;
    const dodge = evade && hidden && !this.stun && !this.lure && this.adjacent(position);
    if (bait !== undefined) {
      this.lure = {id:bait, turns:3};
      this.echo = null;
    }
    if (hidden) this.echo = null;
    if (noise !== undefined && !this.lure) this.echo = {id:noise, turns:4};
    this.plan();
    this.previous = this.position;
    this.movedAt = performance.now();
    const resting = this.stun > 0;
    if (resting) this.stun--;
    const contact = !resting && !hidden && (position === this.position || crossed.includes(this.position));
    if (!contact) this.position = this.next;
    const hit = !resting && !hidden && (contact || position === this.position);
    if (this.lure && --this.lure.turns === 0) this.lure = null;
    if (this.echo && (--this.echo.turns === 0 || this.position === this.echo.id)) this.echo = null;
    if (dodge) {
      this.stun = 2;
      this.echo = null;
    } else if (hit) {
      this.strikes++;
      this.stun = 2;
      this.echo = null;
    }
    this.plan();
    return hit;
  }
}
