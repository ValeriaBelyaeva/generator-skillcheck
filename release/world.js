const names = ['Судно', 'Северный вход', 'Мачта', 'Антенна', 'Восточная кромка', 'Спуск', 'Арка', 'Лаборатория', 'Причал станции', 'Восточный проход', 'Нижний спуск', 'Котлован', 'Перемычка', 'Насосная', 'Шлюз', 'Западный склон', 'Хранилище', 'Тоннель', 'Центральный отсек', 'Восточный склон', 'Южная кромка', 'Архив', 'Южный тоннель', 'Отвал', 'Южный выход'];
const nodes = names.map((name, id) => ({ id, name, x: 2 + (id % 5) * 4, y: 2 + Math.floor(id / 5) * 3, z: 0.6 + Math.sin(id * 1.7) * 0.4 }));
export {nodes};
export const edges=[];
export const spine=['0-5','5-6','5-10','10-11','11-12','10-15','15-20','20-21','21-22','17-22','12-17'];
for(const n of nodes){
  for(const to of [n.id%5<4 ? n.id+1 : -1,n.id<20 ? n.id+5 : -1]){
    if(to>=0)edges.push({a:n.id,b:to,key:n.id+'-'+to});
  }
}

// The hunter cannot cross the dock. Every other node must remain reachable without it.
function connected(){
  const seen=new Set([5]);
  for(const id of seen)for(const e of edges){
    if(e.blocked || !e.a)continue;
    if(e.a===id)seen.add(e.b);
    if(e.b===id)seen.add(e.a);
  }
  return seen.size===nodes.length-1;
}
export function chart(sector){
  const {number,random}=sector;
  for(const e of edges){e.blocked=false;e.flow=0;e.current=false;}
  const options=edges.filter(e=>!spine.includes(e.key) && e.key!=='6-7' && e.a);
  let barriers=number===0?0:Math.min(10,4+Math.floor(number/2));
  while(barriers && options.length){
    const [edge]=options.splice(random(options.length),1);
    edge.blocked=true;
    if(connected())barriers--;
    else edge.blocked=false;
  }
  const channels=edges.filter(e=>!e.blocked && e.a && e.key!=='5-6' && e.key!=='6-7');
  const flows=number===0?0:Math.min(9,3+number);
  for(let i=0;i<flows*(sector.tide?2:1);i++){
    const [edge]=channels.splice(random(channels.length),1);
    edge.flow=i<flows?1:2;
    edge.current=edge.flow===1;
  }
  if(sector.training)edges.find(e=>e.key==='6-11').current=true;
  const zones=[null,[12,17,13,18,19],[15,22,16,20,21]];
  const items=sector.targets.map((id,i)=>{
    const {x,y}=nodes[id];
    const step=i===2 || (number>=6 && i===1)?2:1;
    const depth=number===0?4:3+random(4);
    const shift=()=>random(2)?step:-step;
    const hint=number===0?[9,6,4]:[x+shift(),y+shift(),depth+(i?shift():0)];
    return {id:'r'+(i+1),name:'Регистратор 0'+(i+1),node:id,depth,required:true,hint,zone:zones[i]};
  });
  if(!sector.training){
    items.push({id:'s1',name:'Образец кристалла',node:sector.sample?11:6,required:false});
    items.push({id:'s2',name:'Глубинный образец',node:sector.targets.includes(19)?23:19,required:false});
  }
  return items;
}
