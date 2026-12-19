'use strict';

const missions = [
  {name:'Первый спуск', intro:'Найди регистратор и доставь его на судно. В бухте нет хищника.', targets:[7], power:90, training:true},
  {name:'След на воде', intro:'У хищника плохое зрение. Следи за красной стрелкой и прячься в бирюзовых квадратах.', targets:[7,18], power:160, period:4},
  {name:'Два рейса', intro:'Три регистратора, два места. Реши, за каким грузом вернёшься во втором рейсе.', targets:[7,18,21], power:190},
  {name:'Проба грунта', intro:'Доставь ещё и образец. Зелёный треугольник займёт место, зато вернёт 24 единицы заряда и приманку.', targets:[8,13,16], power:175, sample:true},
  {name:'Прилив', intro:'Каждые четыре хода течение меняет русло. Ждать в укрытии бывает дешевле, чем плыть против потока.', targets:[2,19,21], power:205, tide:4},
  {name:'Тяжёлый груз', intro:'Герметичный контейнер занимает весь трюм. За каждым регистратором придётся вернуться.', targets:[3,17,20], power:220, hold:1},
  {name:'Слепая зона', intro:'Нет запасных приманок. Вымани хищника буем судна или сначала привези образец.', targets:[8,18,20], power:185, bait:0, period:2},
  {name:'Боковой снос', intro:'Течение меняется каждые три хода. Возьми пробу и проверь, куда выгоднее свернуть на обратном пути.', targets:[3,18,21], power:200, tide:3, sample:true},
  {name:'Тонкая обшивка', intro:'Хватит двух ударов, чтобы потерять аппарат. Ремкомплекта нет. Планируй погрузку из укрытия.', targets:[7,19,16], power:195, hull:80, repairs:0},
  {name:'Гул в тоннеле', intro:'Маяк срабатывает каждые два хода. Для дальних рейсов ищи цепочки укрытий или включай форсаж.', targets:[8,19,21], power:210, tide:4, period:2},
  {name:'Глубокая шахта', intro:'Тесный трюм и переменное течение. Чтобы сэкономить заряд, снимай показания на ходу.', targets:[3,18,16], power:220, hold:1, tide:3, bait:1},
  {name:'Чёрный ящик', intro:'Подними все три регистратора и образец до ухода судна. Через 55 ходов экспедиция закончится.', targets:[2,19,20], power:210, period:2, tide:3, sample:true, limit:55}
];

const gear = [
  {name:'Штатное оснащение', cost:0},
  {name:'Батарея   +25 заряда',cost:1},
  {name:'Двойной буй   +2 приманки',cost:2},
  {name:'Глушитель   +1 ход до сигнала',cost:3}
];

function expedition(number, seed) {
  let value=seed;
  const random=n=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0;
    return Math.floor(value/4294967296*n);
  };
  const pick=list=>list[random(list.length)];
  const mission=missions[number] ?? {
    name:'Открытое море', intro:'Новые проходы, цели и патруль при каждом выходе в море.',
    targets:[pick([2,3,7,8]),pick([13,17,18,19]),pick([16,20,21,22])],
    power:205, tide:pick([3,4,5]), period:pick([2,3]), sample:!!random(2)
  };
  return {hold:2, period:3, repairs:1, bait:2, hull:100, ...mission, number, seed, random};
}

const key='abyss-v1';
function readLog() {
  const progress={best:{}, samples:0, gear:0, dives:0};
  let saved;
  try { saved=JSON.parse(localStorage.getItem(key)); }
  catch { return progress; }
  if(!saved || typeof saved!=='object' || Array.isArray(saved))return progress;

  for(const field of ['samples','dives']) {
    if(Number.isSafeInteger(saved[field]) && saved[field]>=0)progress[field]=saved[field];
  }
  if(Number.isInteger(saved.gear) && gear[saved.gear]?.cost<=progress.samples) {
    progress.gear=saved.gear;
  }
  for(let i=0;i<missions.length;i++) {
    const turns=saved.best?.[i];
    if(Number.isSafeInteger(turns) && turns>0)progress.best[i]=turns;
  }
  return progress;
}
function writeLog(log) {
  try { localStorage.setItem(key,JSON.stringify(log)); }
  catch { document.getElementById('storage-note').hidden=false; }
}
