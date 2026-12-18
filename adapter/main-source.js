'use strict';
const { Plugin, MarkdownRenderChild, Notice } = require('obsidian');
const { mountFlowchart } = require('../ui/editor.js');

const LANG = 'visual-flowchart';
const MAX_BLOCK = 256000, MAX_MARKDOWN = 8000000;
const ID = /^[a-zA-Z0-9_-]{1,120}$/;
const STYLE = /^[a-zA-Z][a-zA-Z0-9_-]{0,35}$/;
const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{1,30}|(?:rgba?|hsla?)\([0-9.%+\- ,/]+\))$/i;
const DISPLAY_ERROR = 'This flowchart changed, moved, or has a duplicate ID. Reopen the rendered block before saving.';
const RO = 'Open the original note or Canvas text card to edit this flowchart.';
const own = Object.prototype.hasOwnProperty;
const normalized = s => s.replace(/\r\n?/g, '\n').trim();
const contains = (a,b) => !!(a && b && (a === b || a.contains?.(b)));
function object(o, keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || ![Object.prototype, null].includes(Object.getPrototypeOf(o))) throw Error('Invalid flowchart object.');
  if (Object.keys(o).some(k => !keys.includes(k))) throw Error('Unsupported flowchart field.');
}
function str(x, sz) {
  if (typeof x !== 'string' || x.length > sz) throw Error('Invalid flowchart text.');
  return x;
}
function id(x) {
  if (typeof x !== 'string' || !ID.test(x)) throw Error('Invalid flowchart ID.');
  return x;
}
function metric(x, min, max) {
  if (!Number.isFinite(x) || x < min || x > max) throw Error('Invalid flowchart dimensions.');
  return x;
}
function opt(out, value, fields) {
  for (const [name,type] of Object.entries(fields)) if (own.call(value,name) && value[name] !== undefined) {
    const v = value[name];
    if (type === 'text') out[name] = str(v,4096);
    else if (type === 'number') out[name] = metric(v,0,100);
    else if (type === 'font-size') out[name] = metric(v,8,72);
    else if (typeof v !== 'string' || !(type === 'color' ? COLOR : STYLE).test(v)) throw Error('Invalid flowchart style.');
    else out[name] = v;
  }
  return out;
}
function checkChart(c) {
  object(c,['v','id','nodes','edges','width','height']);
  if (c.v !== 1 || !Array.isArray(c.nodes) || !Array.isArray(c.edges) || c.nodes.length > 500 || c.edges.length > 1000) throw Error('Unsupported flowchart data or size.');
  const chartId=id(c.id), nodesSeen=new Set(), edgesSeen=new Set();
  const nopt={shape:'style',fill:'color',stroke:'color',strokeWidth:'number',strokeStyle:'style',textColor:'color',fontSize:'font-size'};
  const eopt={label:'text',color:'color',width:'number',style:'style',fontSize:'font-size'};
  const nodes=c.nodes.map(n=>{
    object(n,['id','text','x','y','w','h',...Object.keys(nopt)]);
    const k=id(n.id);
    if(nodesSeen.has(k))throw Error('Duplicate flowchart box ID.');
    nodesSeen.add(k);
    return opt({id:k,text:str(n.text,4096),x:metric(n.x,-1000000,1000000),y:metric(n.y,-1000000,1000000),w:metric(n.w,1,100000),h:metric(n.h,1,100000)},n,nopt);
  });
  const edges=c.edges.map(e=>{
    object(e,['id','from','to',...Object.keys(eopt)]);
    const k=id(e.id), from=id(e.from), to=id(e.to);
    if(edgesSeen.has(k)||!nodesSeen.has(from)||!nodesSeen.has(to))throw Error('Invalid flowchart connection.');
    edgesSeen.add(k);
    return opt({id:k,from,to},e,eopt);
  });
  const chart={v:1,id:chartId,nodes,edges};
  if (own.call(c,'width')) chart.width=metric(c.width,240,1600);
  if (own.call(c,'height')) chart.height=metric(c.height,180,900);
  return chart;
}
function parseChart(s) {
  if(typeof s !== 'string'||s.length>MAX_BLOCK)throw Error('Flowchart is too large.');
  return checkChart(JSON.parse(s));
}
function bodyOf(c) {
  const s = JSON.stringify(checkChart(c)).replace(/[\u2028\u2029]/g,k=>'\\u'+k.charCodeAt(0).toString(16));
  if(s.length>MAX_BLOCK)throw Error('Flowchart is too large.');
  return s;
}
function newId(doc) {
  const crypto=doc?.defaultView?.crypto || globalThis.crypto;
  if(crypto?.randomUUID)return 'vf-'+crypto.randomUUID();
  if(crypto?.getRandomValues)return 'vf-'+Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16)).join('-');
  throw Error('Could not generate a flowchart ID.');
}
const wrap = (source,nl) => '```'+LANG+nl+source+nl+'```';
function blocks(raw) {
  if(typeof raw !== 'string'||raw.length>MAX_MARKDOWN) throw Error('This note or card is too large to edit safely.');
  const out=[]; let open=null; const lines=/([^\r\n]*)(\r\n|\n|\r|$)/g; let m;
  while((m=lines.exec(raw)) && m[0]){
    const text=m[1], eol=m[2], at=m.index;
    if(open){
      const close=/^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text);
      if(close && close[1][0]===open.fence[0]&&close[1].length>=open.fence.length){
        if(open.language===LANG){
          const source=raw.slice(open.start,at), edge=source.match(/(?:\r\n|\n|\r)$/)?.[0]||'';
          let chartId;
          if(source.length<=MAX_BLOCK+20){try {chartId=JSON.parse(source).id;}catch{}}
          out.push({...open,closing:at,end:at+text.length+eol.length,source,id:chartId,from:open.start,to:at-edge.length,lastEol:edge});
        } else out.push({...open,closing:at,end:at+text.length+eol.length});
        open=null;
      }
      continue;
    }
    const start=/^( {0,3})(`{3,}|~{3,})[ \t]*(.*?)\s*$/.exec(text);
    if(start && !(start[2][0]==='`' && start[3].includes('`')))open={begin:at,start:at+text.length+eol.length,fence:start[2],language:start[3],indent:start[1]};
  }
  if(open)out.push({...open,closing:raw.length,end:raw.length,unterminated:true});
  return out;
}
function patch(raw, chartId, prior, next, action='save') {
  const matches=blocks(raw).filter(x=>x.language===LANG&&x.id===chartId);
  if(matches.length!==1||normalized(matches[0].source)!==normalized(prior))throw Error(DISPLAY_ERROR);
  const b=matches[0];
  if(action==='duplicate'||action==='delete'){
    const nl=b.lastEol||raw.match(/\r\n|\n|\r/)?.[0]||'\n';
    const from=action==='delete'?b.begin:b.end,to=b.end;
    const text=action==='delete'?'':(raw.slice(b.end-nl.length,b.end)===nl?nl:nl+nl)+wrap(next,nl)+nl+(raw.slice(b.end,b.end+nl.length)===nl?'':nl);
    return {from,to,text,apply:()=>raw.slice(0,from)+text+raw.slice(to)};
  }
  const trailing=raw.slice(b.from,b.to).match(/[ \t\r\n]*$/)?.[0]||'';
  const text=b.indent+next+trailing;
  return {from:b.from,to:b.to,text, apply:()=>raw.slice(0,b.from)+text+raw.slice(b.to)};
}
function plausibleEditor(e) { return e && typeof e.getValue==='function' && typeof e.replaceRange==='function' && typeof e.offsetToPos==='function'; }
function editorChange(e,p) {
  if(p.from===p.to && !p.text) return;
  e.replaceRange(p.text,e.offsetToPos(p.from),e.offsetToPos(p.to),LANG);
}
function cmTarget(root, focus) {
  if(!root)return null;
  const els = root.matches?.('.cm-editor') ? [root] : Array.from(root.querySelectorAll?.('.cm-editor')||[]);
  const candidates=els.map(el=>{const content=el.querySelector('.cm-content');return content?.cmTile?.root?.view||el.cmTile?.root?.view||content?.cmView?.view||el.cmView?.view;}).filter(v=>v?.state?.doc&&typeof v.dispatch==='function'&&contains(root,v.dom)&&(!focus||contains(v.contentDOM||v.dom,focus)));
  if(candidates.length!==1)return null;
  const v=candidates[0];
  return {
    get:()=>v.state.doc.toString(),
    update:(p)=>{
      v.dispatch({changes:{from:p.from,to:p.to,insert:p.text},...(p.selection==null?{}:{selection:{anchor:p.selection}}),userEvent:'input'});
    }, cursor:()=>v.state.selection.main.head, hasSelection:()=>!v.state.selection.main.empty
  };
}
function asTarget(editor) {
  return {
    get:()=>editor.getValue(),
    update:(p)=>{editorChange(editor,p); if(p.selection!=null)editor.setCursor?.(editor.offsetToPos(p.selection));},
    cursor:()=>editor.posToOffset(editor.getCursor()),
    hasSelection:()=>typeof editor.somethingSelected==='function' ? editor.somethingSelected():Boolean(editor.getSelection?.())
  };
}
const leaves = (app,type) => (app.workspace?.getLeavesOfType?.(type)||[]).map(leaf=>leaf.view).filter(Boolean);
const mdMode = v => (v.getMode?.()===undefined || v.getMode()==='source') && plausibleEditor(v.editor);
const cardElement = host => host?.closest?.('.canvas-node') || host?.closest?.('.canvas-node-container');
function readNode(node) {
  try { return node?.getData?.(); } catch { return null; }
}
function matchingBlock(raw, match) {
  if(typeof raw!=='string' || !match) return false;
  try { patch(raw,match.id,match.source,match.source); return true; }
  catch { return false; }
}
function canvasCard(app, element, match, path) {
  const card=cardElement(element);
  if(!card)return null;
  const views=leaves(app,'canvas').filter(v=>[v.containerEl,v.contentEl,v.canvas?.wrapperEl,v.canvas?.canvasEl].some(r=>contains(r,card)));
  if(views.length!==1)return null;
  const view=views[0],canvas=view.canvas;
  if(!canvas?.nodes?.values)return null;
  const nodes=[...new Set(canvas.nodes.values())];
  const roots=n=>[n.nodeEl,n.containerEl,n.contentEl,n.wrapperEl,n.content?.containerEl];
  const exact=nodes.filter(n=>roots(n).includes(card));
  const local=exact.length?exact:nodes.filter(n=>roots(n).some(el=>contains(card,el)&&contains(el,element)));
  const domId=card.getAttribute?.('data-node-id')||card.getAttribute?.('data-id');
  const byId=domId?nodes.filter(n=>String(n.id??readNode(n)?.id)===domId):[];
  if(local.length>1 || byId.length>1 || local.length===1&&byId.length===1&&local[0]!==byId[0])return null;
  let node=local[0]||byId[0];
  if(!node && !domId && typeof canvas.nodeFromEl==='function'){
    let hit;try{hit=canvas.nodeFromEl(element)||canvas.nodeFromEl(card);}catch{}
    if(nodes.includes(hit) && (!match || matchingBlock(readNode(hit)?.text??hit.text,match) || (readNode(hit)?.type||hit.type)==='file'))node=hit;
  }
  if(!node){
    // Some Canvas renders provide neither a DOM node ID nor an identical node wrapper.
    // Only a direct text card, in this specific Canvas view, can use the exact-fence fallback.
    const embedded=element?.closest?.('.internal-embed,.markdown-embed');
    if(!match || domId || contains(card,embedded) || (path && /\.md$/i.test(path)))return null;
    const candidates=nodes.filter(n=>{
      const data=readNode(n);
      if ((data?.type||n.type)!=='text' || n.file || data?.file) return false;
      const bound=roots(n).map(cardElement).filter(Boolean);
      if(bound.some(c=>c!==card))return false;
      return matchingBlock(typeof data?.text==='string'?data.text:n.text,match);
    });
    if(candidates.length!==1)return null;
    node=candidates[0];
  }
  const data=readNode(node), tagType=node.type, dataType=data?.type;
  if(tagType&&dataType&&tagType!==dataType)return null;
  const ref=typeof node.file==='string'?node.file:node.file?.path, dataRef=data?.file;
  if(ref&&dataRef&&ref!==dataRef)return null;
  return {view,canvas,card,node,data,type:dataType||tagType,filePath:ref||dataRef};
}
function canvasOwner(app,element,path,match,found=canvasCard(app,element,match,path)) {
  if(!found)return null;
  const {view,canvas,card,node,data,type,filePath}=found;
  if(path && /\.canvas$/i.test(path) && view.file?.path && path!==view.file.path)return null;
  if(filePath||type&&type!=='text'||typeof canvas.requestSave!=='function'||canvas.readonly===true)return null;
  if(typeof node.text==='string' && typeof node.setText==='function')return {kind:'canvas',view,canvas,card,node,storage:'text'};
  if(data?.type==='text' && typeof data.text==='string' && typeof node.setData==='function')return {kind:'canvas',view,canvas,card,node,storage:'data'};
  return null;
}
function singleCardEmbed(host,card,selector) {
  const embed=host.closest?.(selector);
  return embed && contains(card,embed) && !contains(card,embed.parentElement?.closest?.(selector)) ? embed : null;
}
function locate(app,host,path,match) {
  const selector='.internal-embed,.markdown-embed';
  const embed=host.closest?.(selector);
  const getFile=p=>p&&(app.vault?.getAbstractFileByPath?.(p)||app.vault?.getFileByPath?.(p));
  const file=getFile(path), card=cardElement(host);
  if(card) {
    const found=canvasCard(app,host,match,path);
    if(!found)return null;
    const {view,canvas,node,type,filePath}=found;
    const nativeEmbed=singleCardEmbed(host,card,selector);
    if(filePath && (!type||type==='file')){
      if((embed&&!nativeEmbed)||(file?.extension==='md'&&file.path!==filePath))return null;
      if(path&&path!==filePath&&path!==view.file?.path)return null;
      const original=getFile(filePath);
      if(original?.extension!=='md')return null;
      return {kind:'markdown',view,canvas,card,node,file:original,path:original.path};
    }
    if(nativeEmbed && type==='text'){
      const rawRef=nativeEmbed.getAttribute?.('src')||nativeEmbed.getAttribute?.('data-href');
      const link=rawRef?.split('#')[0];
      const linked=link && app.metadataCache?.getFirstLinkpathDest?.(link,view.file?.path||'');
      if(link){
        if(linked?.extension!=='md' || (file?.extension==='md' && file.path!==linked.path))return null;
        return {kind:'markdown',view,canvas,card,node,file:linked,path:linked.path};
      }
      // Rendering scaffolding sometimes looks like an embed but has no link.
      // Do not treat it as owned unless the visibly enclosing text card holds this exact fence.
      if(!matchingBlock(typeof found.data?.text==='string'?found.data.text:node.text,match))return null;
    }
    if((embed&&!nativeEmbed) || file?.extension==='md')return null;
    return canvasOwner(app,host,path,match,found);
  }
  if(embed || file?.extension!=='md')return null;
  const views=leaves(app,'markdown').filter(v=>v.file===file||v.file?.path===path);
  const same=views.filter(v=>contains(v.containerEl,host)||contains(v.contentEl,host));
  return same.length===1?{kind:'markdown',view:same[0],file,path}:null;
}
function sameOwner(a,b) {
  return a&&b&&a.kind===b.kind&&a.view===b.view&&(a.kind==='canvas'?a.node===b.node&&a.card===b.card&&a.storage===b.storage:a.file===b.file&&a.path===b.path&&a.node===b.node&&a.card===b.card);
}
function insert(target,doc) {
  if(!target||target.hasSelection())throw Error('Place the cursor where you want the flowchart without selecting text.');
  const raw=target.get(), cursor=target.cursor();
  if(!Number.isInteger(cursor)||cursor<0||cursor>raw.length)throw Error('Place the cursor in the Markdown source first.');
  if(blocks(raw).some(x=>x.begin<=cursor && (cursor<x.end||x.unterminated)))throw Error('Place the cursor outside existing code blocks first.');
  const rest=raw.slice(cursor), end=rest.search(/[\r\n]/), at=end<0?raw.length:cursor+end;
  const nl=raw.match(/\r\n|\n|\r/)?.[0]||'\n';
  const lead=raw.slice(0,at).trim()?nl+nl:'';
  const preservedAfter=raw.slice(at);
  const tail=preservedAfter.startsWith(nl+nl)?'':nl+(preservedAfter.startsWith(nl)?'':nl);
  const text=lead+wrap(bodyOf({v:1,id:newId(doc),nodes:[],edges:[]}),nl)+tail;
  target.update({from:at,to:at,text,selection:at+text.length});
}
class FlowchartChild extends MarkdownRenderChild {
  constructor(host, render){super(host);this.render=render;this.dead=false;}
  onload(){
    const w=this.containerEl.ownerDocument?.defaultView;
    let attempts=0;
    const init=()=>{
      if(this.dead)return;
      if(this.containerEl.isConnected===false && w?.requestAnimationFrame && attempts++<4){this.frame=w.requestAnimationFrame(init);return;}
      this.dispose=this.render(this);
    };
    init();
  }
  onunload(){
    this.dead=true;
    if(this.frame!=null)this.containerEl.ownerDocument?.defaultView?.cancelAnimationFrame?.(this.frame);
    const it=this.dispose;
    if(typeof it==='function')it();
    else it?.destroy?.();
  }
}
class VisualFlowchartPlugin extends Plugin {
  onload() {
    this.docs=new Set();
    this.editingCharts=new WeakMap();
    this.registerMarkdownCodeBlockProcessor(LANG,(source,host,ctx)=>{
      ctx.addChild(new FlowchartChild(host,child=>this.mount(source,host,ctx,child)));
    });
    this.addCommand({id:'insert-flowchart',name:'Insert flowchart',checkCallback:checking=>{
      const target=this.insertTarget();
      if(!target)return false;
      if(!checking){
        try{insert(target.editor,target.doc);}
        catch(e){new Notice(e.message);}
      }
      return true;
    }});
    const ws=this.app.workspace;
    this.watchDoc(ws.containerEl?.ownerDocument);
    for(const v of [...leaves(this.app,'canvas'),...leaves(this.app,'markdown')])this.watchDoc(v.containerEl?.ownerDocument);
    if(ws.on){
      this.registerEvent(ws.on('window-open',(_workspaceWindow,win)=>this.watchDoc(win?.document||_workspaceWindow?.win?.document)));
      this.registerEvent(ws.on('active-leaf-change',leaf=>this.watchDoc(leaf?.view?.containerEl?.ownerDocument)));
    }
  }
  watchDoc(doc) {
    if(!doc||this.docs.has(doc))return;
    this.docs.add(doc);
    this.registerDomEvent(doc,'focusin',e=>{
      const own=canvasOwner(this.app,e.target);
      if(own&&cmTarget(own.card,e.target)){this.lastCanvasFocus={owner:own,element:e.target,doc};return;}
      // Command palette may temporarily steal focus. Never retain ownership after focusing an unrelated editable.
      if(!e.target?.closest?.('.prompt,.modal-container'))this.lastCanvasFocus=null;
    },true);
  }
  insertTarget(){
    const ws=this.app.workspace,view=(ws.activeLeaf||ws.getMostRecentLeaf?.())?.view;
    if(!view)return null;
    const doc=view.containerEl?.ownerDocument;
    const focus=doc?.activeElement;
    if(leaves(this.app,'markdown').includes(view)&&mdMode(view)&&view.file?.extension==='md'){
      if(focus?.closest?.('.canvas-node,.canvas-node-container,.internal-embed,.markdown-embed'))return null;
      // Reading/Source controls do not retarget an unrelated active editor.
      return {editor:asTarget(view.editor),doc};
    }
    if(!leaves(this.app,'canvas').includes(view))return null;
    let owner=canvasOwner(this.app,focus), focusElement=focus;
    if(!owner && (focus===doc?.body || focus?.closest?.('.prompt,.modal-container'))){
      const prior=this.lastCanvasFocus;
      if(prior?.doc===doc && prior.element.isConnected!==false){
        owner=canvasOwner(this.app,prior.element);
        if(!sameOwner(prior.owner,owner))return null;
        focusElement=prior.element;
      }
    }
    if(!owner||owner.view!==view || owner.node.isEditing===false)return null;
    const editor=cmTarget(owner.card,focusElement);
    return editor?{editor,doc}:null;
  }
  mount(source,host,ctx,child) {
    let chart;
    const root=host.ownerDocument.createElement('div');root.className='visual-flowchart-host';host.appendChild(root);
    try{chart=parseChart(source);}catch(e){root.textContent='FlowNest: '+e.message;return ()=>root.remove();}
    const app=this.app, path=ctx.sourcePath || '';
    const currentOwner=(prior)=>locate(app,host,path,{id:chart.id,source:prior});
    let owner=currentOwner(source);
    let expected=source, latest=chart, tail=Promise.resolve(), mounted;
    let editable=!!owner;
    const doc=host.ownerDocument;
    const setFor=()=>{
      const editKey=owner?.node||owner?.view;
      if(!editKey)return null;
      let set=this.editingCharts.get(editKey);
      if(!set){set=new Set();this.editingCharts.set(editKey,set);}
      return set;
    };
    let inEdit=editable && setFor().has(chart.id);

    // Canvas handlers should not drag the parent card on a chart control interaction.
    const stop=e=>e.stopPropagation();
    const eventNames=['pointerdown','mousedown','dblclick','click','touchstart'];
    for(const name of eventNames)root.addEventListener(name,stop);
    const write=(next,action='save')=>{
      if(!editable||child.dead)return Promise.reject(Error(RO));
      const immediate=tail.then(async()=>{
        if(child.dead||!sameOwner(owner,currentOwner(expected)))throw Error(RO);
        const change=raw=>patch(raw,chart.id,expected,next,action);
        if(owner.kind==='canvas'){
          const target=cmTarget(owner.card,null);
          if(target || owner.node.isEditing===true){
            if(!target)throw Error('Exit the Canvas card source editor before saving changes.');
            const current=target.get(),p=change(current);
            if(current!==p.apply())target.update(p);
          } else {
            const data=owner.storage==='data'?owner.node.getData():null;
            const current=data?data.text:owner.node.text,p=change(current);
            if(current!==p.apply()){
              if(data)owner.node.setData({...data,text:p.apply()});
              else owner.node.setText(p.apply());
              await owner.canvas.requestSave();
            }
          }
        } else {
          const candidates=leaves(app,'markdown').filter(v=>v.file?.path===owner.path&&mdMode(v));
          const local=candidates.includes(owner.view)?owner.view:null;
          if(candidates.length>1)throw Error('This note is open in several editors. Close the other source editors before saving.');
          if(local||candidates.length===1){
            const e=(local||candidates[0]).editor,raw=e.getValue(),p=change(raw);
            if(raw!==p.apply())editorChange(e,p);
          } else {
            if(typeof app.vault.process!=='function')throw Error(RO);
            await app.vault.process(owner.file,raw=>{
              if(child.dead||!sameOwner(owner,currentOwner(expected))||leaves(app,'markdown').some(v=>v.file?.path===owner.path&&mdMode(v)))throw Error(RO);
              return change(raw).apply();
            });
          }
        }
        if(action==='save'){expected=next;latest=parseChart(next);}
        else if(action==='delete')setFor().delete(chart.id);
        return true;
      });
      tail=immediate.catch(()=>{});
      return immediate;
    };
    const save=(data)=>{
      try{
        if(!inEdit){
          const {width,height,...graph}=checkChart(data);
          const {width:oldWidth,height:oldHeight,...oldGraph}=latest;
          if(JSON.stringify(graph)!==JSON.stringify(oldGraph))throw Error('Choose Edit before changing boxes or arrows.');
        }
        if(data?.id!==chart.id)throw Error(DISPLAY_ERROR);
        return write(bodyOf(data));
      }catch(e){return Promise.reject(e);}
    };
    const freshCopy=()=>{
      const newChart={...latest,id:newId(doc)};
      return bodyOf(newChart);
    };
    const toolbar=doc.createElement('div');toolbar.className='visual-flowchart-actions';
    toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Flowchart actions');
    const body=doc.createElement('div');body.className='visual-flowchart-content';
    root.appendChild(toolbar);root.appendChild(body);
    const action=(label,onPress,disabled=false)=>{
      const b=doc.createElement('button');
      b.type='button';b.textContent=label;b.disabled=disabled;
      b.addEventListener('click',()=>{
        if(b.disabled)return;
        Promise.resolve().then(onPress).catch(e=>new Notice(e.message));
      });
      toolbar.appendChild(b);
      return b;
    };
    const disposeMounted=()=>{
      if(typeof mounted==='function')mounted();
      else mounted?.destroy?.();
      mounted=null;
    };
    const render=()=>{
      disposeMounted();body.textContent='';
      try{mounted=mountFlowchart(body,latest,{save,frameEditable:editable,editable:inEdit});}
      catch(e){body.textContent='FlowNest: '+e.message;}
    };
    let duplicate, remove;
    const edit=action(inEdit?'Done':'Edit',async()=>{
      await tail;
      if(child.dead)return;
      let resolved=currentOwner(expected);
      if(!owner && !resolved && cardElement(host) && doc.defaultView?.setTimeout){
        for(let attempt=0;attempt<10 && !resolved && !child.dead;attempt++){
          await new Promise(resolve=>doc.defaultView.setTimeout(resolve,75));
          resolved=currentOwner(expected);
        }
      }
      if(child.dead)return;
      if(!owner && resolved){
        owner=resolved; editable=true;
        duplicate.hidden=false; remove.hidden=false;
      }
      if(!sameOwner(owner,resolved)){
        const original=path&&app.vault?.getAbstractFileByPath?.(path);
        if(!owner && original?.extension==='md' && typeof app.workspace?.getLeaf==='function'){
          await app.workspace.getLeaf('tab').openFile(original);
          return;
        }
        throw Error('FlowNest cannot verify which Canvas card owns this diagram. Make sure the chart ID is unique in this Canvas and reopen the card.');
      }
      inEdit=!inEdit;
      if(inEdit)setFor().add(chart.id);else setFor().delete(chart.id);
      edit.textContent=inEdit?'Done':'Edit';render();
    });
    edit.classList.add('vfc-edit-action');
    action('Copy',async()=>{
      await tail;
      if(!doc.defaultView?.navigator?.clipboard?.writeText)throw Error('Clipboard access is not available in this window.');
      await doc.defaultView.navigator.clipboard.writeText(wrap(freshCopy(),'\n'));
      new Notice('Flowchart copied. Paste into any Markdown note or Canvas text card.');
    });
    duplicate=action('Duplicate',async()=>{
      await tail;await write(freshCopy(),'duplicate');new Notice('Flowchart duplicated.');
    });
    remove=action('Delete',async()=>{
      if(!doc.defaultView?.confirm?.('Delete this flowchart? This removes only this flowchart block.'))return;
      await write('','delete');new Notice('Flowchart deleted.');
    });
    duplicate.hidden=remove.hidden=!editable;
    // Canvas may attach its rendered card before registering the node in the model.
    let ownerTimer, ownerRetries=0;
    const reveal=()=>{
      if(child.dead||editable)return;
      const resolved=currentOwner(expected);
      if(resolved){
        owner=resolved; editable=true; duplicate.hidden=remove.hidden=false;
        inEdit=setFor().has(chart.id);edit.textContent=inEdit?'Done':'Edit';render();
      } else if(++ownerRetries<12) ownerTimer=doc.defaultView?.setTimeout?.(reveal,100);
    };
    render();
    if(!editable)ownerTimer=doc.defaultView?.setTimeout?.(reveal,50);
    return ()=>{
      if(ownerTimer!=null)doc.defaultView?.clearTimeout?.(ownerTimer);
      for(const name of eventNames)root.removeEventListener(name,stop);
      disposeMounted();root.remove();
    };
  }
}
module.exports=VisualFlowchartPlugin;
