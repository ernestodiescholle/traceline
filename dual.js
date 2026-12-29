// SPDX-License-Identifier: GPL-3.0-or-later
// No case store or file access here. Only the editor may apply changes.
(() => {
  const key = new URLSearchParams(location.search).get('channel');
  if (!/^[a-f0-9]{32}$/.test(key)) return;
  const channel = new BroadcastChannel('tl-'+key);
  const el = selector => document.querySelector(selector);
  const stage = el('section'), view = el('main'), sync = el('#sync');
  let nodes = [], edges = [], selected, linking, drag, x=0, y=0, zoom=1, ready=false;
  const send = (action, data={}) => channel.postMessage({action,...data});
  const apply = () => { stage.style.transform = `translate(${x}px,${y}px) scale(${zoom})`; };
  function fit() {
    if (!nodes.length) return;
    const left=Math.min(...nodes.map(n=>n.x)), top=Math.min(...nodes.map(n=>n.y));
    const w=Math.max(...nodes.map(n=>n.x))+245-left, h=Math.max(...nodes.map(n=>n.y))+118-top;
    zoom=Math.max(.02,Math.min(1.2,(view.clientWidth-48)/w,(view.clientHeight-48)/h));
    x=(view.clientWidth-w*zoom)/2-left*zoom;
    y=(view.clientHeight-h*zoom)/2-top*zoom;
    apply();
  }
  function draw() {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    stage.replaceChildren(svg);
    const lookup=new Map(nodes.map(n=>[n.id,n]));
    for (const edge of edges) {
      const a=lookup.get(edge.sourceId), b=lookup.get(edge.targetId);
      if (!a || !b) continue;
      const line=document.createElementNS(svg.namespaceURI,'line');
      for (const [k,v] of Object.entries({x1:a.x+122,y1:a.y+59,x2:b.x+122,y2:b.y+59,stroke:'#7392b1','stroke-width':2})) line.setAttribute(k,v);
      const text=document.createElementNS(svg.namespaceURI,'text');
      text.setAttribute('x',(a.x+b.x)/2+122); text.setAttribute('y',(a.y+b.y)/2+55);
      text.setAttribute('text-anchor','middle'); text.setAttribute('fill','#304966');
      const dx=b.x-a.x,dy=b.y-a.y;
      const arrow=Math.abs(dx)>Math.abs(dy) ? (dx>0?'→':'←') : (dy>0?'↓':'↑');
      text.textContent=arrow+' '+(edge.label || '');
      svg.append(line,text);
    }
    for (const n of nodes) {
      const card=document.createElement('article');
      card.style.left=n.x+'px'; card.style.top=n.y+'px';
      card.classList.toggle('active',n.id===selected);
      card.tabIndex=0;
      const type=document.createElement('small'), title=document.createElement('b');
      type.textContent=n.kind; title.textContent=n.title;
      card.append(type,title);
      card.onpointerdown=e=>begin(e,n);
      card.onkeydown=e=>{if(e.key==='Enter') choose(n);};
      stage.append(card);
    }
    el('#details').disabled=!lookup.get(selected)?.editable;
    el('#link').disabled=!lookup.has(selected);
    el('#link').classList.toggle('active',!!linking);
    el('footer').textContent=linking?'Zielkarte auswählen · Abbrechen mit Esc':'Karten ziehen · Mausrad zum Zoomen · Details und Belege öffnen sich im Berichtsfenster';
  }
  function choose(n) {
    selected=n.id;
    if (linking && n.editable && linking!==selected) send('connect',{from:linking,id:selected});
    else if (sync.checked && n.editable) send('select',{id:selected});
    linking=null; draw();
  }
  function begin(e,n) {
    if (e.button!==0) return;
    e.stopPropagation();
    view.setPointerCapture(e.pointerId);
    drag={n,x:e.clientX,y:e.clientY,left:n?n.x:x,top:n?n.y:y};
  }
  view.onpointerdown=e=>begin(e,null);
  view.onpointermove=e=>{
    if(!drag) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.moved && Math.hypot(dx,dy)<4) return;
    drag.moved=true;
    if(drag.n) {
      drag.n.x=drag.left+dx/zoom; drag.n.y=drag.top+dy/zoom;
      draw();
    } else {x=drag.left+dx;y=drag.top+dy;apply();}
  };
  view.onpointerup=()=>{
    if(!drag) return;
    const {n,moved}=drag; drag=null;
    if(n && moved) send('move',{id:n.id,x:n.x,y:n.y});
    else if(n) choose(n);
    send('ready');
  };
  view.onpointercancel=()=>{drag=null;send('ready');};
  view.onwheel=e=>{
    e.preventDefault();
    const rect=view.getBoundingClientRect(), a=e.clientX-rect.left,b=e.clientY-rect.top;
    const z=Math.min(3,Math.max(.02,zoom*Math.exp(-e.deltaY*.002)));
    x=a-(a-x)*z/zoom;y=b-(b-y)*z/zoom;zoom=z;apply();
  };
  el('#fit').onclick=fit;
  el('#details').onclick=()=>send('details',{id:selected});
  el('#link').onclick=()=>{linking=linking?null:selected;draw();};
  document.onkeydown=e=>{if(e.key==='Escape'){linking=null;draw();}};
  el('#add').onclick=()=>send('add',{type:el('select').value,x:(view.clientWidth/2-x)/zoom-122,y:(view.clientHeight/2-y)/zoom-59});
  channel.onmessage=({data})=>{
    if(data.close){window.onpagehide=null;stage.replaceChildren();channel.close();window.close();return;}
    if(drag) return;
    if(data.nodes){
      nodes=data.nodes; edges=data.edges;
      if(!ready){
        for(const [id,label] of data.types) el('select').add(new Option(label,id));
        ready=true;fit();
      }
    }
    if(sync.checked && data.selected && data.selected!==selected){
      selected=data.selected;
      const n=nodes.find(item=>item.id===selected);
      if(n && (x+n.x*zoom<0 || y+n.y*zoom<0 || x+(n.x+245)*zoom>view.clientWidth || y+(n.y+118)*zoom>view.clientHeight)){
        x=view.clientWidth/2-(n.x+122)*zoom;y=view.clientHeight/2-(n.y+59)*zoom;apply();
      }
    }
    draw();
  };
  window.onpagehide=()=>{ window.onpagehide=null; send('closed'); };
  send('ready');
})();
