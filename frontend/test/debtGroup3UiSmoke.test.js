import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../src/components/ui');
const present=['Button.jsx','Input.jsx','controlStyles.js'].every(name=>fs.existsSync(path.join(base,name)));
async function compiledComponent(name){
  const { transformWithOxc } = await import('vite');
  const input=path.join(base,name+'.jsx');
  const result=await transformWithOxc(fs.readFileSync(input,'utf8'),input,{lang:'jsx',jsx:{runtime:'automatic'}});
  const code=result.code.replace(/(['"])\.\/controlStyles\1/g,"'../src/components/ui/controlStyles.js'");
  const temp=path.join(path.dirname(fileURLToPath(import.meta.url)),`_debt3_ui_${name}_${process.pid}_${Date.now()}.mjs`);
  fs.writeFileSync(temp,code);
  try { return (await import(pathToFileURL(temp).href)).default; }
  finally { fs.unlinkSync(temp); }
}

test('DEBT-11/10: Button SSR preserves semantic label, type, disabled and style', { skip: !present }, async()=>{
  const Button=await compiledComponent('Button');
  const React=(await import('react')).default;
  const { renderToStaticMarkup }=await import('react-dom/server');
  const html=renderToStaticMarkup(React.createElement(Button,{preset:'scenarios',tone:'primary',disabled:true,children:'Lưu'}));
  assert.match(html,/<button/);
  assert.match(html,/type="button"/);
  assert.match(html,/disabled=""/);
  assert.match(html,/bg-brand/);
  assert.match(html,/>Lưu<\/button>/);
});
test('DEBT-11/10: Input SSR carries label and dark-mode class', { skip: !present }, async()=>{
  const Input=await compiledComponent('Input');
  const React=(await import('react')).default;
  const { renderToStaticMarkup }=await import('react-dom/server');
  const html=renderToStaticMarkup(React.createElement(Input,{preset:'testing','aria-label':'Tên API',placeholder:'Tên API'}));
  assert.match(html,/<input/);
  assert.match(html,/aria-label="Tên API"/);
  assert.match(html,/border-line/);
  assert.match(html,/placeholder="Tên API"/);
});
