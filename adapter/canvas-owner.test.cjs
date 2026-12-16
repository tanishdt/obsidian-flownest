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
  assert.equal(locate(f.app,f.embeddedHost,''),null);
});
test('duplicate or stale blocks cannot be resized or edited',()=>{
  const block='{"v":1,"id":"same","nodes":[],"edges":[]}';
  const fence='\x60\x60\x60visual-flowchart\n'+block+'\n\x60\x60\x60';
  assert.throws(()=>patch(fence+'\n'+fence,'same',block,block),/duplicate ID/);
  assert.throws(()=>patch(fence,'same',block.replace('[]','[1]'),block),/duplicate ID/);
});
