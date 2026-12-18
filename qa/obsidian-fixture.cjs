const { chromium } = require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES ? process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES + '/playwright' : 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const chart = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-chart.json'), 'utf8'));
const fixture = () => {
  const lineStart = (raw, l) => raw.split('\n').slice(0,l).reduce((x,y)=>x+y.length+1,0);
  const note = {path:'Notes/Probability.md',name:'Probability.md',basename:'Probability',extension:'md'};
  const canvasFile = {path:'Probability.canvas',name:'Probability.canvas',basename:'Probability',extension:'canvas'};
  const paths = new Map([[note.path,note],[canvasFile.path,canvasFile]]);
  const owner = document.getElementById('outer'), card = document.getElementById('card'), host = document.getElementById('chart');
  const sibling = document.getElementById('other');
  const fence = (c) => '\x60\x60\x60visual-flowchart\n'+JSON.stringify(c)+'\n\x60\x60\x60';
  const raw = 'Notes above\n\n'+fence(window.testChart)+'\n\nNotes below';
  let noteText = raw, writes = 0, canvasSaves = 0, active=undefined, live=false;
  const notices=[];
  const node = {id:'node1',nodeEl:card,containerEl:card,contentEl:host,getData(){return {id:this.id,type:'text',text:this.text}},text:raw, setText(v){this.text=v;writes++},
    setData(data){this.text=data.text;writes++},isEditing:false};
  const other={id:'node2',nodeEl:sibling,containerEl:sibling,text:raw,setText(){throw Error('Unrelated card written');}};
  const editor={
    getValue:()=>noteText, getSelection:()=>'', getCursor:()=>({line:0,ch:0}), getLine:l=>noteText.split('\n')[l],
    lineCount:()=>noteText.split('\n').length,
    posToOffset:p=>lineStart(noteText,p.line)+p.ch,
    offsetToPos:o=>{const s=noteText.slice(0,o).split('\n');return {line:s.length-1,ch:s.at(-1).length}},
    replaceRange(v,a,b=a){const old=noteText;noteText=old.slice(0,this.posToOffset(a))+v+old.slice(this.posToOffset(b));writes++},
    setCursor(){},focus(){},replaceSelection(s){this.replaceRange(s,this.getCursor());}
  };
  const noteView={getViewType:()=> 'markdown', file:note, getMode:()=>live?'source':'preview', editor, containerEl:owner,contentEl:owner,leaf:null};
  const canvas={nodes:new Map([[node.id,node],[other.id,other]]),requestSave(){canvasSaves++},selection:new Set([node]),nodeFromEl:()=>node};
  if (window.mode==='canvas-unmapped') {
    // Common Canvas setup: wrappers are private, the DOM card has no ID and the render context is the Canvas file.
    delete node.nodeEl; delete node.containerEl; delete node.contentEl; delete canvas.nodeFromEl;
    card.removeAttribute('data-node-id');
  }
  if (window.mode==='canvas-late') {
    canvas.nodes.delete(node.id);
    setTimeout(()=>canvas.nodes.set(node.id,node),200);
  }
  if (window.mode==='canvas-file') {
    node.file=note; node.getData=()=>({id:node.id,type:'file',file:note.path});
  }
  const canvasView={getViewType:()=> 'canvas',file:canvasFile,containerEl:owner,contentEl:owner,canvas};
  const leaf={view:window.mode.startsWith('canvas')?canvasView:noteView,containerEl:owner};
  noteView.leaf=leaf;
  const app={
    vault:{getAbstractFileByPath:p=>paths.get(p),getFileByPath:p=>paths.get(p),
      async process(f,fn){if(f!==note)throw Error('Unexpected owner file');noteText=fn(noteText);writes++;},
      async read(f){if(f!==note)throw Error('Unexpected owner file');return noteText;},
      async cachedRead(f){return this.read(f);}
    },
    workspace:{getLeavesOfType:t=>t===leaf.view.getViewType()?[leaf]:[],getActiveViewOfType:()=>leaf.view,getActiveFile:()=>leaf.view.file,
      getMostRecentLeaf:()=>leaf,iterateAllLeaves:f=>f(leaf),activeLeaf:leaf,containerEl:document.body,on:()=>({})}
  };
  class Plugin {
    constructor(){this.app=app;this.commands=[];this.processors={};this.manifest={id:'visual-flowchart'};}
    addCommand(c){this.commands.push(c);return c;}
    registerMarkdownCodeBlockProcessor(lang,fn){this.processors[lang]=fn;}
    registerEvent(){} register(){ } registerDomEvent(el,t,cb,opts){el.addEventListener(t,cb,opts);}
    addRibbonIcon(){return document.createElement('button');}
  }
  class MarkdownRenderChild { constructor(el){this.containerEl=el;} addChild(child){child.onload?.();} register(fn){this.cleanup=fn;} load(){this.onload?.()} unload(){this.onunload?.();this.cleanup?.();} }
  class Modal {
    constructor(){this.contentEl=document.createElement('div');this.contentEl.id='vf-modal';}
    setTitle(s){this.contentEl.setAttribute('aria-label',s);}
    open(){document.body.append(this.contentEl);this.onOpen?.();}
    close(){this.contentEl.remove();this.onClose?.();}
  }
  class Notice { constructor(s){notices.push(String(s));} }
  window.obsidianFixture={Plugin,MarkdownRenderChild,Modal,Notice,MarkdownView: class MarkdownView {},TFile:class TFile {}};
  window.boot=async()=>{
    const p=new window.VisualFlowchart();p.onload();
    let child;
    const block=JSON.stringify(window.testChart);
    const ctx={sourcePath:window.mode.startsWith('canvas')?canvasFile.path:note.path,
      getSectionInfo:()=>({text:raw,lineStart:2,lineEnd:4}),
      addChild(c){child=c;c.onload?.();}
    };
    const render=async block=>{if(child){child.onunload?.();child=null;} host.replaceChildren(); await p.processors['visual-flowchart'](block,host,ctx);};
    window.state=()=>({noteText,writes,canvasSaves,otherText:other.text,cardText:node.text,notices});
    window.refreshSaved=()=>{const v=(window.mode.startsWith('canvas')&&window.mode!=='canvas-file'?node.text:noteText).match(/\x60\x60\x60visual-flowchart\s*\n([^\n]+)/);return render(v[1]);};
    await render(block);
  };
};

(async() => {
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    for (const [mode,width] of [['note',390],['canvas',320],['canvas-unmapped',720],['canvas-late',560],['canvas-file',660]]) {
      const p=await b.newPage({viewport:{width,height:930}});
      const errors=[];p.on('pageerror',e=>errors.push(e.message));
      await p.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#e8edf4;color:#172941;font:15px system-ui,sans-serif} main{max-width:820px;margin:auto;padding:12px} article{border:1px solid #b9c8dc;background:white;padding:12px;border-radius:12px} .caption{font-size:15px;font-weight:650;display:block;padding:0 0 8px;color:#3b5272} #other{display:none}</style><main id="outer"><article id="card"><span class="caption">FlowNest · Markdown note</span><div id="chart"></div></article><article id="other"></article></main>');
      await p.evaluate(({mode,chart})=>{
        window.mode=mode;window.testChart=chart;
        if(mode.startsWith('canvas')){document.querySelector('.caption').textContent='FlowNest · Canvas text card';document.getElementById('outer').className='canvas-wrapper';document.getElementById('card').className=document.getElementById('other').className='canvas-node';document.getElementById('card').dataset.nodeId='node1';}
      },{mode,chart});
      await p.addStyleTag({content:css});
      await p.evaluate(fixture);
      await p.addScriptTag({content:`{const module={exports:{}};const require=name=>{if(name==='obsidian')return window.obsidianFixture;throw Error(name);};${source};window.VisualFlowchart=module.exports.default??module.exports;}`});
      await p.evaluate(()=>window.boot());
      await p.getByRole('button',{name:/^edit( flowchart)?$/i}).click({timeout:6000});
      const editor=p.getByRole('region',{name:'Flowchart editor'});
      await editor.getByRole('button',{name:'Add box',exact:true}).click();
      const boxtext=editor.getByRole('textbox',{name:'Box text'});
      await boxtext.fill('Notes can be visual');
      await boxtext.press('Control+Enter');
      await p.waitForFunction(m=>window.state()[m.startsWith('canvas')&&m!=='canvas-file'?'cardText':'noteText'].includes('Notes can be visual'),mode);
      if(mode==='canvas-unmapped' || mode==='note'){
        const face=editor.getByRole('button',{name:'Notes can be visual',exact:true});
        const other=editor.getByRole('button',{name:'Probability distribution',exact:true});
        const defaultBox=await other.evaluate(el=>getComputedStyle(el).fontSize);
        const zoom=await editor.locator('.vfc-zoom-label').textContent();
        await face.click();
        const font=editor.getByLabel('Box font size',{exact:true});
        await font.fill('26');await font.press('Enter');
        assert.equal(await face.evaluate(el=>getComputedStyle(el).fontSize),'26px');
        assert.equal(await other.evaluate(el=>getComputedStyle(el).fontSize),defaultBox);
        const arrow=editor.getByRole('button',{name:/Countable:.*Discrete/i});
        // The narrow note can position a label behind another box. Select via the arrow's keyboard entry point.
        await arrow.focus();await arrow.press('Enter');
        const labelFont=editor.getByLabel('Arrow label font size',{exact:true});
        await labelFont.fill('21');await labelFont.press('Enter');
        assert.equal(await arrow.locator('.vfc-edge-label').evaluate(el=>getComputedStyle(el).fontSize),'21px');
        assert.equal(await editor.locator('.vfc-zoom-label').textContent(),zoom);
        await p.waitForFunction(m=>{const s=window.state()[m==='note'?'noteText':'cardText'];return /"fontSize":26/.test(s)&&/"fontSize":21/.test(s);},mode);
        await p.evaluate(()=>window.refreshSaved());
        assert.equal(await face.evaluate(el=>getComputedStyle(el).fontSize),'26px');
        assert.equal(await arrow.locator('.vfc-edge-label').evaluate(el=>getComputedStyle(el).fontSize),'21px');
        await arrow.focus();await arrow.press('Enter');
        await editor.getByRole('button',{name:'Reset appearance'}).click();
        await p.waitForFunction(m=>{const s=window.state()[m==='note'?'noteText':'cardText'];return /"fontSize":26/.test(s)&&!/"fontSize":21/.test(s);},mode);
        assert.equal(await arrow.locator('.vfc-edge-label').evaluate(el=>getComputedStyle(el).fontSize),'12px');
      }
      const fw=editor.getByLabel('Frame width',{exact:true});
      await fw.fill('620'); await fw.press('Enter');
      const fh=editor.getByLabel('Frame height',{exact:true});
      await fh.fill('378'); await fh.press('Enter');
      await p.waitForFunction(m=>{const s=window.state()[m.startsWith('canvas')&&m!=='canvas-file'?'cardText':'noteText']; return /"width":620/.test(s)&&/"height":378/.test(s);},mode);
      if(mode==='canvas-unmapped'){
        const saved=()=>p.evaluate(()=>JSON.parse(window.state().cardText.split('```')[1].replace('visual-flowchart','')));
        async function drag(label,dx,dy) {
          const g=editor.getByRole('button',{name:label,exact:true});
          await g.scrollIntoViewIfNeeded();const r=await g.boundingBox();
          await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
          await p.mouse.down();await p.mouse.move(r.x+r.width/2+dx,r.y+r.height/2+dy,{steps:6});await p.mouse.up();
        }
        const before=await saved();
        await drag('Resize flowchart width',-65,33);
        await p.waitForFunction(()=>/"width":555/.test(window.state().cardText));
        let frame=await saved(); assert.equal(frame.height,before.height);
        await drag('Resize flowchart height',20,-60);
        await p.waitForFunction(()=>/"height":318/.test(window.state().cardText));
        frame=await saved(); assert.equal(frame.width,555);
        await drag('Resize flowchart frame',35,50);
        await p.waitForFunction(()=>/"width":590/.test(window.state().cardText)&&/"height":368/.test(window.state().cardText));
        frame=await saved();
        assert.deepEqual(frame.nodes,before.nodes);assert.deepEqual(frame.edges,before.edges);
        await p.getByRole('button',{name:'Done',exact:true}).click();
        assert(await fw.isVisible());assert(await fh.isVisible());
      }
      const bef=await p.evaluate(()=>window.state());
      assert.equal(bef.otherText.includes('Notes can be visual'),false);
      assert((mode.startsWith('canvas')&&mode!=='canvas-file'?bef.cardText:bef.noteText).startsWith('Notes above'));
      assert((mode.startsWith('canvas')&&mode!=='canvas-file'?bef.cardText:bef.noteText).endsWith('Notes below'));
      await p.evaluate(()=>window.refreshSaved());
      assert(await p.getByRole('button',{name:'Notes can be visual',exact:true}).isVisible());
      assert.deepEqual(errors,[]); assert.deepEqual(bef.notices,[]);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Document has horizontal overflow');
      console.log(`${mode} ${width}px: rendered, edited, saved to exact owner, and reloaded`);
      await p.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
