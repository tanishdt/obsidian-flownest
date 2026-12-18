'use strict';

const SVG = 'http://www.w3.org/2000/svg';
const clone = chart => JSON.parse(JSON.stringify(chart));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
const num = (v, fallback) => Number.isFinite(v) ? v : fallback;
const point = (x, y) => ({x,y});
let nextID = 0;
function makeId(prefix, scope) {
  let id;
  do { id = prefix + '-' + Date.now().toString(36) + '-' + (++nextID).toString(36); }
  while (scope.some(item => item.id === id));
  return id;
}

function mountFlowchart(host, chart, {save, editable = true, frameEditable = editable} = {}) {
  const d = host.ownerDocument;
  let state = clone(chart), committed = clone(state), destroyed = false, saving = false, failed = false;
  let selection = null, connect = false, pan = false, drag = null, draftPath, selectedLinkFrom = null;
  let scale = 1, offset = point(24,24), needsFit = true;
  const history = [], future = [];
  const html = (tag, cls, parent, text) => {
    const el = d.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    if (parent) parent.append(el);
    return el;
  };
  const svg = (tag, parent, attrs = {}) => {
    const el = d.createElementNS(SVG,tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,String(v));
    if (parent) parent.append(el);
    return el;
  };
  const root = html('div','vfc-editor',host);
  root.tabIndex = -1;
  root.setAttribute('role','region');
  root.setAttribute('aria-label','Flowchart editor');
  const bar = html('div','vfc-toolbar',root);
  const barTools = html('div','vfc-tools',bar);
  const barView = html('div','vfc-view-tools',bar);
  const viewport = html('div','vfc-viewport',root);
  viewport.tabIndex = 0;
  viewport.setAttribute('role','group');
  viewport.setAttribute('aria-label','Flowchart diagram');
  const world = html('div','vfc-world',viewport);
  const edgesLayer = svg('svg',world,{class:'vfc-svg',width:1,height:1});
  const nodesLayer = html('div','vfc-nodes',world);
  const empty = html('div','vfc-empty',viewport);
  const emptyTitle = html('strong','',empty,'Start with a box');
  const emptyText = html('span','',empty,'Add a box, then connect it to another.');
  if (!editable) { emptyTitle.textContent='Empty flowchart'; emptyText.hidden=true; }
  const inspector = html('div','vfc-inspector',root);
  inspector.setAttribute('aria-label','Selected item options');
  const footer = html('div','vfc-footer',root);
  const guidance = html('span','vfc-guidance',footer);
  let frameDrag=null, frameWidthField, frameHeightField;
  const status = html('span','vfc-status',footer);
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  let linkButton, undoButton, redoButton, deleteButton;
  const button = (parent, label, run, title = label) => {
    const b = html('button','vfc-button',parent,label);
    b.type='button'; b.title=title;
    b.addEventListener('click', run);
    return b;
  };
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const current = (type,id) => (type === 'node' ? state.nodes : state.edges).find(item => item.id === id);
  const uniqueEdge = (a,b) => a !== b && !!current('node',a) && !!current('node',b) &&
    !state.edges.some(e=>e.from===a && e.to===b);
  const label = node => String(node.text || '').trim() || 'Untitled box';
  const retryButton = button(footer,'Retry save',()=>void persist());
  retryButton.hidden = true;
  function notice(message, error=false) {
    status.textContent=message;
    status.classList.toggle('vfc-error',error);
  }

  async function persist() {
    if (destroyed || saving || !(editable||frameEditable) || typeof save !== 'function') return;
    failed=false; retryButton.hidden=true;
    if (same(state,committed)) { notice('Saved'); return; }
    saving=true;
    try {
      while (!same(state,committed)) {
        const pending=clone(state);
        if (!destroyed) notice('Saving…');
        await save(pending);
        committed=pending;
      }
      if (!destroyed) notice('Saved');
    } catch (error) {
      if (!destroyed) {
        failed=true; retryButton.hidden=false;
        notice('Not saved. '+(error?.message || 'Try again.'),true);
      }
    } finally { saving=false; }
  }

  function change(update, keepInspector = false, frameOnly = false) {
    if (!(frameOnly?frameEditable:editable) || destroyed) return false;
    const prev=clone(state);
    update(state);
    if (same(prev,state)) return false;
    history.push(prev);
    if (history.length>80) history.shift();
    future.length=0;
    refresh(keepInspector);
    if (!failed) void persist();
    return true;
  }
  function revert(forward) {
    if (!editable || destroyed) return;
    const from=forward?future:history, to=forward?history:future;
    if (!from.length) return;
    to.push(clone(state)); state=from.pop();
    selectedLinkFrom=null;
    refresh();
    if (!failed) void persist();
  }
  function removeSelection() {
    if (!editable || !selection) return;
    const {type,id}=selection;
    selection=null; selectedLinkFrom=null;
    change(s=>{
      if (type==='node') {
        s.nodes=s.nodes.filter(n=>n.id!==id);
        s.edges=s.edges.filter(e=>e.from!==id && e.to!==id);
      } else s.edges=s.edges.filter(e=>e.id!==id);
    });
    viewport.focus();
  }
  function addBox() {
    if (!editable) return;
    const w=164,h=72;
    const x=Math.round((viewport.clientWidth/2-offset.x)/scale-w/2), y=Math.round((viewport.clientHeight/2-offset.y)/scale-h/2);
    const n={id:makeId('box',state.nodes),text:'New box',x:clamp(x,-9000,9000),y:clamp(y,-9000,9000),w,h};
    let steps=0;
    while (steps++<50 && state.nodes.some(p=>Math.abs(p.x-n.x)<12 && Math.abs(p.y-n.y)<12)) { n.x+=24;n.y+=24; }
    selection={type:'node',id:n.id};
    change(s=>s.nodes.push(n));
    focusInspector();
  }
  function addArrow(a,b) {
    if (!uniqueEdge(a,b)) {
      notice(a===b?'Choose another box.':'Those boxes are already connected.');
      return false;
    }
    const edge={id:makeId('arrow',state.edges),from:a,to:b};
    selectedLinkFrom=null;connect=false;selection={type:'edge',id:edge.id};
    return change(s=>s.edges.push(edge));
  }
  function choose(type,id) {
    if (!current(type,id)) return;
    if (editable && connect && type==='node') {
      if (selectedLinkFrom && selectedLinkFrom!==id) { addArrow(selectedLinkFrom,id); return; }
      selectedLinkFrom=id;
    } else if (type!=='node') selectedLinkFrom=null;
    selection={type,id};
    renderSelection(); renderInspector(); updateTools();
  }

  if (editable) {
    const addButton=button(barTools,'+ Box',addBox,'Add a text box');
    addButton.setAttribute('aria-label','Add box');
    linkButton=button(barTools,'Connect',()=>{
      connect=!connect;pan=false;
      selectedLinkFrom=connect && selection?.type==='node'?selection.id:null;
      renderSelection();updateTools();
    },'Connect two boxes: choose the source, then the target');
    linkButton.setAttribute('aria-pressed','false');
    undoButton=button(barTools,'Undo',()=>revert(false));
    redoButton=button(barTools,'Redo',()=>revert(true));
    deleteButton=button(barTools,'Delete item',removeSelection,'Delete the selected box or arrow');
    deleteButton.setAttribute('aria-label','Delete selected item');
  }
  function numberField(parent,name,min,max,apply) {
    const lab=html('label','vfc-field',parent);html('span','',lab,name);
    const el=html('input','vfc-control vfc-number',lab);
    el.type='number';el.min=String(min);el.max=String(max);el.step='1';el.setAttribute('aria-label',name);
    el.addEventListener('change',()=>{
      if (!Number.isFinite(el.valueAsNumber)) {if(frameWidthField===el||frameHeightField===el) syncFrame();else renderInspector();return;}
      const value=clamp(Math.round(el.valueAsNumber),min,max);
      el.value=String(value);apply(value);
    });
    el.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();el.blur();}});
    return el;
  }
  function frameStyle(w,h) {
    root.style.setProperty('--vfc-frame-width',Number.isFinite(w)?w+'px':'100%');
    if (Number.isFinite(h)) viewport.style.setProperty('--vfc-frame-height',h+'px');
    else viewport.style.removeProperty('--vfc-frame-height');
  }
  function syncFrame() {
    if (frameDrag) return;
    frameStyle(state.width,state.height);
    if (frameWidthField !== d.activeElement && frameWidthField) frameWidthField.value=String(state.width??(root.offsetWidth||240));
    if (frameHeightField !== d.activeElement && frameHeightField) frameHeightField.value=String(state.height??(viewport.offsetHeight||230));
  }
  if (frameEditable) {
    const settings=html('div','vfc-frame-settings');
    root.insertBefore(settings,viewport);
    settings.setAttribute('role','group');settings.setAttribute('aria-label','Resize FlowNest frame');
    html('strong','vfc-frame-heading',settings,'Resize frame');
    frameWidthField=numberField(settings,'Frame width',240,1600,v=>change(s=>{s.width=v;},false,true));
    frameHeightField=numberField(settings,'Frame height',180,900,v=>change(s=>{s.height=v;},false,true));
    frameWidthField.title='Width in pixels. The Canvas card or note sets the maximum visible width.';
    frameHeightField.title='Height in pixels. Does not change diagram zoom.';
    const grips=[
      ['width','Resize flowchart width','Drag the right edge to resize width only'],
      ['height','Resize flowchart height','Drag the bottom edge to resize height only'],
      ['both','Resize flowchart frame','Drag the corner to resize width and height']
    ];
    for(const [axis,label,tip] of grips){
      const grip=button(viewport,'',()=>{},tip);
      grip.classList.add('vfc-frame-grip','vfc-frame-'+axis);
      grip.setAttribute('aria-label',label);
      grip.addEventListener('keydown',event=>{
        const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
        const delta=directions[event.key];
        if (!delta) return;
        event.preventDefault();event.stopPropagation();const step=event.shiftKey?25:5;
        change(s=>{
          if(delta[0]&&axis!=='height')s.width=clamp((s.width??root.offsetWidth)+delta[0]*step,240,1600);
          if(delta[1]&&axis!=='width')s.height=clamp((s.height??viewport.offsetHeight)+delta[1]*step,180,900);
        },false,true);
      });
      grip.addEventListener('pointerdown',event=>{
        if (event.button!==0 || frameDrag || destroyed) return;
        event.preventDefault();event.stopPropagation();
        const rect=root.getBoundingClientRect();
        const zoomX=rect.width/(root.offsetWidth||rect.width)||1;
        const zoomY=rect.height/(root.offsetHeight||rect.height)||1;
        frameDrag={grip,pointer:event.pointerId,x:event.clientX,y:event.clientY,w:root.offsetWidth,h:viewport.offsetHeight,zoomX,zoomY};
        grip.setPointerCapture?.(event.pointerId);
      });
      grip.addEventListener('pointermove',event=>{
        if (frameDrag?.grip!==grip || frameDrag.pointer!==event.pointerId) return;
        const dx=axis==='height'?0:(event.clientX-frameDrag.x)/frameDrag.zoomX;
        const dy=axis==='width'?0:(event.clientY-frameDrag.y)/frameDrag.zoomY;
        if (!frameDrag.preview && Math.hypot(dx,dy)<4) return;
        frameDrag.preview={
          ...(axis==='height'?{}:{width:clamp(Math.round(frameDrag.w+dx),240,1600)}),
          ...(axis==='width'?{}:{height:clamp(Math.round(frameDrag.h+dy),180,900)})
        };
        frameStyle(frameDrag.preview.width??state.width,frameDrag.preview.height??state.height);
      });
      const frameEnd=(event,cancel=false)=>{
        if (frameDrag?.grip!==grip || frameDrag.pointer!==event.pointerId) return;
        const preview=frameDrag.preview;frameDrag=null;
        if (grip.hasPointerCapture?.(event.pointerId)) grip.releasePointerCapture(event.pointerId);
        if (cancel || !preview || !change(s=>Object.assign(s,preview),false,true)) syncFrame();
      };
      grip.addEventListener('pointerup',event=>frameEnd(event));
      grip.addEventListener('pointercancel',event=>frameEnd(event,true));
      grip.addEventListener('lostpointercapture',event=>frameEnd(event,true));
    }
  }
  const panButton=button(barView,'Pan',()=>{pan=!pan;connect=false;selectedLinkFrom=null;renderSelection();updateTools();});
  panButton.setAttribute('aria-pressed','false');
  const minus=button(barView,'−',()=>zoomAt(scale/1.2),'Zoom out');
  minus.setAttribute('aria-label','Zoom out');
  const zoomIndicator=html('span','vfc-zoom-label',barView,'100%');
  const plus=button(barView,'+',()=>zoomAt(scale*1.2),'Zoom in');
  plus.setAttribute('aria-label','Zoom in');
  button(barView,'Fit',fit,'Fit all boxes in view');
  function viewTransform() {
    world.style.transform=`translate(${offset.x}px, ${offset.y}px) scale(${scale})`;
    viewport.style.backgroundSize=`${20*scale}px ${20*scale}px`;
    viewport.style.backgroundPosition=`${offset.x}px ${offset.y}px`;
    zoomIndicator.textContent=Math.round(scale*100)+'%';
  }
  function zoomAt(next, x=viewport.clientWidth/2,y=viewport.clientHeight/2) {
    const z=clamp(next,0.18,2.5);
    offset=point(x-(x-offset.x)/scale*z,y-(y-offset.y)/scale*z);
    scale=z;viewTransform();
  }
  function fit() {
    const ww=viewport.clientWidth,hh=viewport.clientHeight;
    if (!ww || !hh) return;
    needsFit=false;
    if (!state.nodes.length) { scale=1;offset=point(24,24);viewTransform();return; }
    const left=Math.min(...state.nodes.map(n=>n.x)),right=Math.max(...state.nodes.map(n=>n.x+n.w));
    const top=Math.min(...state.nodes.map(n=>n.y)),bottom=Math.max(...state.nodes.map(n=>n.y+n.h));
    scale=clamp(Math.min((ww-66)/Math.max(right-left,1),(hh-54)/Math.max(bottom-top,1)),0.18,1.5);
    offset=point((ww-(right-left)*scale)/2-left*scale,(hh-(bottom-top)*scale)/2-top*scale);
    viewTransform();
  }
  function updateTools() {
    if (editable) {
      undoButton.disabled=!history.length;redoButton.disabled=!future.length;
      deleteButton.disabled=!selection;
      linkButton.disabled=state.nodes.length<2;
      linkButton.setAttribute('aria-pressed',String(connect));
    }
    panButton.setAttribute('aria-pressed',String(pan));
    viewport.classList.toggle('vfc-pan',pan);
    viewport.classList.toggle('vfc-connecting',connect);
    guidance.textContent=connect ? (selectedLinkFrom?'Choose a box to end the arrow.':'Choose the box where the arrow starts.')
      : pan?'Drag the background to pan.'
      : editable?'Drag boxes to move. Drag a dot or use Connect to add an arrow.':'';
    guidance.hidden=!guidance.textContent;
  }

  function boxLocation(el,n) {
    el.style.left=n.x+'px';el.style.top=n.y+'px';el.style.width=n.w+'px';el.style.height=n.h+'px';
  }
  const width = (value, fallback) => clamp(num(value,fallback),1,8);
  function arc(a,b) {
    const ax=a.x+a.w/2, ay=a.y+a.h/2, bx=b.x+b.w/2, by=b.y+b.h/2;
    if (Math.abs(bx-ax)>=Math.abs(by-ay)*0.83) {
      const direction=bx>=ax?1:-1;
      const l=direction===1?a.x+a.w:a.x,r=direction===1?b.x:b.x+b.w;
      const bend=Math.max(27,Math.abs(r-l)*0.46);
      return {d:`M ${l} ${ay} C ${l+direction*bend} ${ay}, ${r-direction*bend} ${by}, ${r} ${by}`,
        to:point(r,by),last:point(r-direction*bend,by),mid:point((l+r)/2,(ay+by)/2)};
    }
    const direction=by>=ay?1:-1;
    const t=direction===1?a.y+a.h:a.y, btm=direction===1?b.y:b.y+b.h;
    const bend=Math.max(26,Math.abs(btm-t)*0.46);
    return {d:`M ${ax} ${t} C ${ax} ${t+direction*bend}, ${bx} ${btm-direction*bend}, ${bx} ${btm}`,
      to:point(bx,btm),last:point(bx,btm-direction*bend),mid:point((ax+bx)/2,(t+btm)/2)};
  }
  const arrowHead = ({to,last},w) => {
    const delta=Math.atan2(to.y-last.y,to.x-last.x), side=6+w, depth=10+w;
    const backX=to.x-depth*Math.cos(delta),backY=to.y-depth*Math.sin(delta);
    const x=-Math.sin(delta)*side/2, y=Math.cos(delta)*side/2;
    return `${to.x},${to.y} ${backX+x},${backY+y} ${backX-x},${backY-y}`;
  };
  function renderEdges() {
    const activeEdge=edgesLayer.contains(d.activeElement)?d.activeElement.getAttribute('data-edge'):null;
    edgesLayer.replaceChildren();
    for (const e of state.edges) {
      const renderNode = id => drag?.id === id && drag.preview ? {...current('node',id),...drag.preview} : current('node',id);
      const a=renderNode(e.from),b=renderNode(e.to);
      if (!a || !b) continue;
      const path=arc(a,b), w=width(e.width,2);
      const g=svg('g',edgesLayer,{class:'vfc-edge','data-edge':e.id,tabindex:0,role:'button',
        'aria-label':(e.label?e.label+': ':'')+label(a)+' to '+label(b)});
      if (hex(e.color)) g.style.setProperty('--vfc-edge-color',e.color);
      svg('path',g,{class:'vfc-edge-hit',d:path.d,'stroke-width':Math.max(16,w+12)});
      const line=svg('path',g,{class:'vfc-edge-line',d:path.d,'stroke-width':w});
      if (['dashed','dotted'].includes(e.style)) line.setAttribute('stroke-dasharray',e.style==='dashed'?'9 6':'1.5 5');
      svg('polygon',g,{class:'vfc-arrow-head',points:arrowHead(path,w)});
      if (e.label) {
        const offset=e.fontSize===undefined?7:Math.max(7,e.fontSize*0.35);
        const text=svg('text',g,{class:'vfc-edge-label',x:path.mid.x,y:path.mid.y-offset,'text-anchor':'middle'});
        if(e.fontSize!==undefined)text.style.fontSize=e.fontSize+'px';
        text.textContent=e.label;
      }
      g.addEventListener('click',event=>{event.stopPropagation();choose('edge',e.id);});
      g.addEventListener('keydown',event=>{
        if (event.key==='Enter'||event.key===' ') {event.preventDefault();choose('edge',e.id);if(editable)focusInspector();}
      });
      if (activeEdge===e.id) g.focus({preventScroll:true});
    }
    draftPath=svg('path',edgesLayer,{class:'vfc-draft-edge',visibility:'hidden'});
  }
  const nodeElements=new Map();
  function renderNodes() {
    const activeNode=d.activeElement?.getAttribute('data-node');
    nodesLayer.replaceChildren();nodeElements.clear();
    state.nodes.forEach(n=>{
      const box=html('div','vfc-box',nodesLayer);
      box.setAttribute('data-node-id',n.id);boxLocation(box,n);
      if (['rectangle','rounded','pill','ellipse','diamond'].includes(n.shape)) box.dataset.shape=n.shape;
      if (hex(n.fill)) box.style.setProperty('--vfc-box-fill',n.fill);
      if (hex(n.stroke)) box.style.setProperty('--vfc-box-stroke',n.stroke);
      if (hex(n.textColor)) box.style.setProperty('--vfc-box-text',n.textColor);
      if (n.strokeWidth!==undefined) box.style.setProperty('--vfc-box-width',width(n.strokeWidth,2)+'px');
      if (['solid','dashed','dotted'].includes(n.strokeStyle)) box.style.setProperty('--vfc-box-border',n.strokeStyle);
      const face=button(box,label(n),()=>{
        if (suppressClick) return;
        choose('node',n.id);
      },editable?'Select; double-click to edit text':'Select box');
      face.classList.add('vfc-face');face.setAttribute('data-node',n.id);
      if(n.fontSize!==undefined)face.style.fontSize=n.fontSize+'px';
      face.addEventListener('dblclick',()=>{
        if (editable && !connect && !pan) {choose('node',n.id);focusInspector();}
      });
      face.addEventListener('keydown',event=>{
        if (!editable || pan || connect) return;
        if (event.key==='Enter' && !event.shiftKey) {
          event.preventDefault();choose('node',n.id);focusInspector();return;
        }
        const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
        const delta=directions[event.key];
        if (delta && event.altKey) {
          event.preventDefault(); const step=event.shiftKey?18:3;
          change(()=>{n.x=clamp(n.x+delta[0]*step,-10000,10000);n.y=clamp(n.y+delta[1]*step,-10000,10000);});
        }
      });
      if (editable) {
        const port=button(box,'',()=>{if(suppressClick)return;connect=true;pan=false;selectedLinkFrom=n.id;choose('node',n.id);},'Start an arrow here');
        port.classList.add('vfc-port');port.setAttribute('aria-label','Start arrow from '+label(n));
        const grip=html('span','vfc-resize',box);grip.setAttribute('aria-hidden','true');
      }
      nodeElements.set(n.id,box);
      if(activeNode===n.id) face.focus({preventScroll:true});
    });
  }
  function renderSelection() {
    for (const [id,box] of nodeElements) {
      const selected=selection?.type==='node' && selection.id===id;
      box.classList.toggle('vfc-selected',selected);
      box.classList.toggle('vfc-source',selectedLinkFrom===id);
      box.querySelector('.vfc-face').setAttribute('aria-pressed',String(selected));
    }
    for (const g of edgesLayer.querySelectorAll('[data-edge]')) {
      const selected=selection?.type==='edge' && selection.id===g.getAttribute('data-edge');
      g.classList.toggle('vfc-selected',selected);g.setAttribute('aria-pressed',String(selected));
    }
  }
  function focusInspector() {
    const field=inspector.querySelector('textarea, input[type="text"]');
    field?.focus();field?.select();
  }
  function trackedField(el,key,initial,validate) {
    const target={...selection};
    el.value=initial;
    el.addEventListener('change',()=>{
      const val=validate(el.value);
      editField(target,key,val);
    });
  }
  function editField(target,key,value) {
    const item=current(target.type,target.id);
    if (!item) return;
    change(()=>{
      if (value===undefined) delete item[key];
      else item[key]=value;
    },true);
  }
  function renderInspector() {
    if (!editable || !selection || !current(selection.type,selection.id)) {inspector.hidden=true;return;}
    const active=d.activeElement;
    const fieldKey=inspector.contains(active)?active.dataset?.field:null;
    const oldStart=fieldKey && active.tagName==='TEXTAREA'?active.selectionStart:null;
    const oldEnd=fieldKey && active.tagName==='TEXTAREA'?active.selectionEnd:null;
    const target={...selection},item=current(target.type,target.id), isNode=target.type==='node';
    inspector.hidden=false;inspector.replaceChildren();
    const primary=html('div','vfc-inspector-main',inspector);
    const mainLabel=html('label','vfc-field vfc-primary',primary);
    html('span','',mainLabel,isNode?'Box text':'Arrow label');
    const input=html(isNode?'textarea':'input','vfc-text',mainLabel);
    if (isNode) {input.rows=2;input.maxLength=1000;}
    else {input.type='text';input.maxLength=160;input.placeholder='Optional';}
    input.dataset.field='text';input.setAttribute('aria-label',isNode?'Box text':'Arrow label');
    trackedField(input,isNode?'text':'label',isNode?String(item.text||''):String(item.label||''), value=>isNode?value:(value.trim()||undefined));
    input.addEventListener('keydown',event=>{
      if (event.key==='Enter' && (!isNode || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        input.blur();viewport.focus();
      }
    });
    const options=html('div','vfc-inspector-options',inspector);
    const select=(name,key,values,fallback)=>{
      const lab=html('label','vfc-field',options);html('span','',lab,name);
      const el=html('select','vfc-control',lab);el.dataset.field=key;el.setAttribute('aria-label',name);
      values.forEach(([v,l])=>{const opt=html('option','',el,l);opt.value=v;});
      trackedField(el,key,String(item[key]??fallback),v=>key==='width'||key==='strokeWidth'?Number(v):v);
    };
    const liveColor=(name,key,fallback)=>{
      const lab=html('label','vfc-field vfc-color-field',options);html('span','',lab,name);
      const el=html('input','vfc-color',lab);el.type='color';el.dataset.field=key;el.setAttribute('aria-label',name);
      trackedField(el,key,hex(item[key])||fallback,v=>hex(v)||undefined);
    };
    const fontSize=numberField(options,isNode?'Box font size':'Arrow label font size',8,72,v=>editField(target,'fontSize',v));
    fontSize.value=String(item.fontSize??(isNode?13:12));
    fontSize.dataset.field='fontSize';
    fontSize.title='Font size in pixels; does not change zoom';
    if (isNode) {
      liveColor('Fill','fill','#e5edf8');liveColor('Outline','stroke','#6584aa');liveColor('Text color','textColor','#1f3047');
      const sizeW=numberField(options,'Box width',88,580,v=>editField(target,'w',v));
      const sizeH=numberField(options,'Box height',42,400,v=>editField(target,'h',v));
      sizeW.value=String(item.w);sizeH.value=String(item.h);
      select('Outline width','strokeWidth',[[1,'1 px'],[2,'2 px'],[3,'3 px'],[4,'4 px'],[6,'6 px'],[8,'8 px']],2);
      select('Outline style','strokeStyle',[['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']],'solid');
    } else {
      liveColor('Arrow color','color','#6584aa');
      select('Arrow width','width',[[1,'1 px'],[2,'2 px'],[3,'3 px'],[4,'4 px'],[6,'6 px'],[8,'8 px']],2);
      select('Arrow style','style',[['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']],'solid');
    }
    button(options,'Reset appearance',()=>{
      const reset=isNode?['fill','stroke','textColor','strokeWidth','strokeStyle','fontSize']:['color','width','style','fontSize'];
      change(()=>reset.forEach(key=>delete item[key]));
    });
    if (fieldKey) {
      const field=Array.from(inspector.querySelectorAll('[data-field]')).find(el=>el.dataset.field===fieldKey);
      field?.focus({preventScroll:true});
      if (oldStart!==null) field?.setSelectionRange?.(oldStart,oldEnd);
    }
  }
  function refresh(keepInspector = false) {
    if (selection && !current(selection.type,selection.id)) selection=null;
    empty.hidden=!!state.nodes.length;
    syncFrame();renderNodes();renderEdges();renderSelection();if (!keepInspector) renderInspector();updateTools();
  }

  function local(e) {
    const r=viewport.getBoundingClientRect();
    return point((e.clientX-r.left-offset.x)/scale,(e.clientY-r.top-offset.y)/scale);
  }
  let suppressClick=false;
  const stop=e=>e.stopPropagation();
  // Isolate rich editor controls from Canvas card dragging and editor-level shortcuts.
  for (const type of ['pointerdown','pointermove','pointerup','pointercancel','mousedown','mouseup','touchstart','touchmove','touchend','dragstart','dblclick','click','keydown','keyup']) {
    root.addEventListener(type,stop);
  }
  viewport.addEventListener('pointerdown',e=>{
    if (destroyed || drag || e.button>1) return;
    const t=e.target, box=t.closest?.('[data-node-id]'), id=box?.getAttribute('data-node-id');
    let mode = pan || e.button===1 ? 'pan'
      : editable && id && t.closest('.vfc-port') ? 'edge'
      : editable && id && t.closest('.vfc-resize') ? 'size'
      : editable && id && !connect ? 'box' : null;
    if (mode==='box' && e.pointerType==='touch' && !t.closest('.vfc-face')) mode=null;
    if (!mode) return;
    const n=id && current('node',id);
    drag={mode,id,pointer:e.pointerId, x:e.clientX,y:e.clientY, ox:offset.x,oy:offset.y, original:n?{x:n.x,y:n.y,w:n.w,h:n.h}:null,moved:false};
    // Keep a normal click and keyboard focus available until a genuine move begins.
    if (mode!=='box') {
      e.preventDefault();
      viewport.setPointerCapture?.(e.pointerId);
    }
    if (['box','size','edge'].includes(mode) && n) {
      if (mode==='edge') {connect=true;selectedLinkFrom=n.id;}
      choose('node',n.id);
    }
    if (mode==='pan') viewport.classList.add('vfc-panning');
  });
  viewport.addEventListener('pointermove',e=>{
    if (!drag || drag.pointer!==e.pointerId) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<4) return;
    e.preventDefault();
    if (!drag.moved) { drag.moved=true;viewport.setPointerCapture?.(e.pointerId);suppressClick=true; }
    if (drag.mode==='pan') {offset=point(drag.ox+dx,drag.oy+dy);viewTransform();return;}
    const n=current('node',drag.id);
    if (!n) return;
    if (drag.mode==='edge') {
      const p=local(e), a=point(n.x+n.w,n.y+n.h/2);
      draftPath.setAttribute('d',`M ${a.x} ${a.y} L ${p.x} ${p.y}`);
      draftPath.setAttribute('visibility','visible');
      return;
    }
    const preview={...drag.original};
    if (drag.mode==='box') {
      preview.x=clamp(Math.round(drag.original.x+dx/scale),-10000,10000);
      preview.y=clamp(Math.round(drag.original.y+dy/scale),-10000,10000);
    } else {
      preview.w=clamp(Math.round(drag.original.w+dx/scale),88,580);
      preview.h=clamp(Math.round(drag.original.h+dy/scale),42,400);
    }
    drag.preview=preview;
    boxLocation(nodeElements.get(drag.id),preview);renderEdges();renderSelection();
  });
  function end(e,cancel=false) {
    if (!drag || drag.pointer!==e.pointerId) return;
    const m=drag;drag=null;
    viewport.classList.remove('vfc-panning');draftPath?.setAttribute('visibility','hidden');
    if (viewport.hasPointerCapture?.(e.pointerId)) viewport.releasePointerCapture(e.pointerId);
    if (m.moved) {
      // Suppress the synthetic click that follows release, without blocking a later genuine click.
      (d.defaultView || globalThis).setTimeout(()=>{suppressClick=false;},0);
    }
    if (m.mode==='pan') {
      if (cancel) { offset=point(m.ox,m.oy);viewTransform(); }
      return;
    }
    const n=current('node',m.id);
    if (!n) return;
    if (m.mode==='edge') {
      if (!cancel && m.moved) {
        const target=d.elementFromPoint?.(e.clientX,e.clientY)?.closest('[data-node-id]');
        if (target && viewport.contains(target)) addArrow(m.id,target.getAttribute('data-node-id'));
      }
      if (cancel) {connect=false;selectedLinkFrom=null;renderSelection();updateTools();}
      return;
    }
    if (!m.moved) return;
    if (cancel || !m.preview || !change(()=>Object.assign(n,m.preview))) refresh();
  }
  viewport.addEventListener('pointerup',e=>end(e));
  viewport.addEventListener('pointercancel',e=>end(e,true));
  viewport.addEventListener('lostpointercapture',e=>end(e,true));
  viewport.addEventListener('pointerleave',e=>{if(drag && !drag.moved)end(e,true);});
  viewport.addEventListener('click',e=>{
    if (suppressClick || e.target.closest?.('[data-node-id], [data-edge]')) return;
    if (!connect) {selection=null;renderSelection();renderInspector();updateTools();}
  });
  viewport.addEventListener('wheel',e=>{
    if (!(e.ctrlKey||e.metaKey)) return;
    e.preventDefault();e.stopPropagation();
    const b=viewport.getBoundingClientRect();
    zoomAt(scale*Math.exp(-e.deltaY*0.007),e.clientX-b.left,e.clientY-b.top);
  },{passive:false});
  root.addEventListener('keydown', e=>{
    const writing=e.target.closest?.('input, textarea, select, [contenteditable]');
    if (writing) return;
    if (e.key==='Escape') {connect=false;pan=false;selectedLinkFrom=null;selection=null;renderSelection();renderInspector();updateTools();}
    if (!editable) return;
    if (e.key==='Delete' || e.key==='Backspace') { if(selection){e.preventDefault();removeSelection();} }
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z') {e.preventDefault();revert(e.shiftKey);}
    else if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y') {e.preventDefault();revert(true);}
  });
  const observer=typeof d.defaultView?.ResizeObserver==='function'
    ? new d.defaultView.ResizeObserver(()=>{if(needsFit && viewport.clientWidth)fit(); if (!frameDrag) syncFrame();}) : null;
  observer?.observe(viewport);
  refresh();viewTransform();fit();
  return function dispose(){
    if (destroyed) return;
    destroyed=true;observer?.disconnect();root.remove();
  };
}

module.exports={mountFlowchart};
