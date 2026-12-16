'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
test('the release build registers its Markdown renderer and inserts an isolated block',()=>{
  class Plugin {
    registerMarkdownCodeBlockProcessor(lang,render){this.lang=lang;this.render=render}
    addCommand(cmd){this.cmd=cmd}
    registerDomEvent(){}
    registerEvent(){}
  }
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'main.js'),'utf8'),{
    module, crypto:webcrypto, require(name){
      assert.equal(name,'obsidian');
      return {Plugin,MarkdownRenderChild:class {},Notice:class {constructor(msg){throw Error(msg)}}};
    }
  });
  const plugin=new module.exports();
  const doc={defaultView:{crypto:webcrypto},activeElement:null};
  let value='Keep this note.';
  const editor={
    getValue:()=>value, getCursor:()=>({line:0,ch:value.length}), offsetToPos:o=>({line:0,ch:o}),
    posToOffset:()=>value.length, getSelection:()=>'',setCursor(){},
    replaceRange(newText,start,end){value=value.slice(0,start.ch)+newText+value.slice(end.ch)}
  };
  const view={file:{path:'safe.md',extension:'md'}, editor, getMode:()=> 'source',containerEl:{ownerDocument:doc}};
  plugin.app={workspace:{getLeavesOfType:t=>t==='markdown'?[{view}]:[],activeLeaf:{view}}};
  plugin.onload();
  assert.equal(plugin.lang,'visual-flowchart');
  assert.equal(plugin.cmd.name,'Insert flowchart');
  assert.equal(plugin.cmd.checkCallback(false),true);
  assert.match(value,/^Keep this note\.\n\n```visual-flowchart\n\{"v":1,"id":"vf-[^"]+","nodes":\[\],"edges":\[\]\}\n```/);
});
