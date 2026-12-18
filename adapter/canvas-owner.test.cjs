'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'main-source.js'),'utf8');
const moduleStub={exports:{}};
vm.runInNewContext(source+'\nmodule.exports={locate,patch};',{
  module:moduleStub,require:()=>({Plugin:class{},MarkdownRenderChild:class{}})
});
const {locate,patch}=moduleStub.exports;
function fixture() {
  const note={extension:'md',path:'Notes/Study.md'}, other={extension:'md',path:'Other.md'};
  const canvasFile={extension:'canvas',path:'Main.canvas'};
  const dom=(parent,cls='',attrs={})=>{
    const el={parentElement:parent, cls, getAttribute:k=>attrs[k]??null,
      closest(selector){for(let p=this;p;p=p.parentElement)if(selector.split(',').some(s=>s==='.'+p.cls))return p;return null;},
      contains(b){for(let p=b;p;p=p.parentElement)if(p===this)return true;return false;}};
    return el;
  };
  const viewRoot=dom(null), card=dom(viewRoot,'canvas-node',{'data-id':'market'});
  const wrapper=dom(card,'markdown-embed',{src:'Notes/Study'});
  const host=dom(card), embeddedHost=dom(wrapper), nested=dom(dom(wrapper,'internal-embed'));
  const shouldNotWrite=()=>{throw Error('unexpected write during ownership inspection')};
  const node={id:'market',getData:()=>({type:'text',id:'market',text:'text'}),setData:shouldNotWrite};
  const canvas={nodes:new Map([[node.id,node]]),requestSave:shouldNotWrite};
  const view={file:canvasFile,contentEl:viewRoot,canvas};
  const app={workspace:{getLeavesOfType:t=>t==='canvas'?[{view}]:[]},
    vault:{getAbstractFileByPath:p=>[note,other,canvasFile].find(f=>f.path===p)},
    metadataCache:{getFirstLinkpathDest:ref=>ref==='Notes/Study'?note:null}};
  return {app,canvasFile,note,other,view,node,host,embeddedHost,nested};
}
test('direct Canvas text card backed by getData resolves without private text fields',()=>{
  const f=fixture();const o=locate(f.app,f.host,'');
  assert.equal(o.kind,'canvas');assert.equal(o.storage,'data');assert.equal(o.node,f.node);
});
test('a native file card resolves the exact original even if Canvas was the reported source',()=>{
  const f=fixture();f.node.getData=()=>({type:'file',file:f.note.path});
  assert.equal(locate(f.app,f.embeddedHost,f.canvasFile.path).file,f.note);
  assert.equal(locate(f.app,f.embeddedHost,f.other.path),null);
  assert.equal(locate(f.app,f.nested,f.note.path),null);
});
test('an explicitly linked note in a Canvas text-card can edit only the linked file',()=>{
  const f=fixture();
  assert.equal(locate(f.app,f.embeddedHost,f.note.path).file,f.note);
  assert.equal(locate(f.app,f.embeddedHost,f.other.path),null);
  assert.equal(locate(f.app,f.embeddedHost,'').file,f.note);
});
test('duplicate or stale blocks cannot be resized or edited',()=>{
  const block='{"v":1,"id":"same","nodes":[],"edges":[]}';
  const fence='\x60\x60\x60visual-flowchart\n'+block+'\n\x60\x60\x60';
  assert.throws(()=>patch(fence+'\n'+fence,'same',block,block),/duplicate ID/);
  assert.throws(()=>patch(fence,'same',block.replace('[]','[1]'),block),/duplicate ID/);
});

test('Canvas fallback identifies the exact text fence when the card DOM has no usable node ID',()=>{
  const f=fixture(), body='{"v":1,"id":"target","nodes":[],"edges":[]}';
  const block='\x60\x60\x60visual-flowchart\n'+body+'\n\x60\x60\x60';
  f.host.parentElement.getAttribute=()=>null;
  f.node.getData=()=>({type:'text',id:f.node.id,text:block});
  const match={id:'target',source:body};
  assert.equal(locate(f.app,f.host,f.canvasFile.path,match).node,f.node);
  const foreign={id:'foreign',setData(){},getData:()=>({type:'text',id:'foreign',text:block})};
  f.view.canvas.nodes.set('foreign',foreign);
  assert.equal(locate(f.app,f.host,f.canvasFile.path,match),null);
  f.view.canvas.nodes.delete('foreign');
  assert.equal(locate(f.app,f.host,'Different.canvas',match),null);
  assert.equal(locate(f.app,f.host,f.canvasFile.path,{...match,source:body.replace('[]','[1]')}),null);
  assert.equal(locate(f.app,f.embeddedHost,f.canvasFile.path,match),null);
  f.host.parentElement.getAttribute=k=>k==='data-node-id'?'different':null;
  assert.equal(locate(f.app,f.host,f.canvasFile.path,match),null);
});

test('unlinked Canvas render scaffolding does not block an exactly verified text card',()=>{
  const f=fixture(), body='{"v":1,"id":"target","nodes":[],"edges":[]}';
  f.embeddedHost.parentElement.getAttribute=()=>null;
  f.node.getData=()=>({type:'text',id:f.node.id,text:'\x60\x60\x60visual-flowchart\n'+body+'\n\x60\x60\x60'});
  assert.equal(locate(f.app,f.embeddedHost,f.canvasFile.path,{id:'target',source:body}).node,f.node);
  assert.equal(locate(f.app,f.embeddedHost,f.note.path,{id:'target',source:body}),null);
});

test('native Canvas hit test can resolve the model even before wrapper fields are assigned',()=>{
  const f=fixture();
  f.host.parentElement.getAttribute=()=>null;
  f.view.canvas.nodeFromEl=el=>el===f.host?f.node:undefined;
  assert.equal(locate(f.app,f.host,'').node,f.node);
  f.view.canvas.nodeFromEl=()=>({getData:()=>f.node.getData(),setData(){}});
  assert.equal(locate(f.app,f.host,''),null);
});
